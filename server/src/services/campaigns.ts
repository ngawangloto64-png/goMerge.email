import { randomUUID } from 'node:crypto';
import { getDb } from '../db.js';
import { HttpError } from '../errors.js';
import { isSuppressed, type UserRow } from '../repo.js';
import { PLANS, MIN_DELAY_SECONDS, type PlanId } from '../plans.js';
import { findUnknownTags, normalizeKey } from '../render.js';
import { randomToken } from '../crypto.js';
import { googleDeps } from './deps.js';
import {
  EMAIL_HEADER,
  ensureStatusColumn,
  parseSheetId,
  readSheet,
  STATUS_HEADER,
  writeStatusCells,
} from './sheets.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CampaignInput {
  name: string;
  sheet: string;
  tab?: string;
  subject: string;
  bodyHtml: string;
  delaySeconds: number;
  jitter: boolean;
  trackClicks: boolean;
  scheduledAt?: number | null;
}

export interface ValidationReport {
  total: number;
  willSend: number;
  invalidEmail: number;
  suppressed: number;
  duplicates: number;
  missingEmailColumn: boolean;
}

/** Enforces the plan gates from the BRD before anything is written. */
export function assertPlanAllows(user: UserRow, input: CampaignInput, now: number): void {
  const plan = PLANS[user.plan as PlanId];
  if (input.delaySeconds < MIN_DELAY_SECONDS) {
    throw new HttpError(400, 'delay_too_short', `Minimum delay is ${MIN_DELAY_SECONDS} seconds.`);
  }
  if (input.jitter && !plan.jitterDelay) {
    throw new HttpError(403, 'plan_required', 'Random delays need the Personal plan or higher.', { feature: 'jitter' });
  }
  if (input.trackClicks && !plan.clickTracking) {
    throw new HttpError(403, 'plan_required', 'Click tracking needs the Personal plan or higher.', { feature: 'clicks' });
  }
  if (input.scheduledAt != null) {
    if (!plan.scheduling) {
      throw new HttpError(403, 'plan_required', 'Scheduling needs the Personal plan or higher.', { feature: 'scheduling' });
    }
    if (input.scheduledAt <= now) {
      throw new HttpError(400, 'invalid_schedule', 'Scheduled time must be in the future.');
    }
  }
  const sheetId = parseSheetId(input.sheet);
  const lists = getDb()
    .prepare('SELECT DISTINCT sheet_id FROM campaigns WHERE user_id = ? AND status != ?')
    .all(user.id, 'cancelled') as { sheet_id: string }[];
  const knownLists = new Set(lists.map((l) => l.sheet_id));
  if (!knownLists.has(sheetId) && knownLists.size >= plan.maxContactLists) {
    throw new HttpError(403, 'plan_limit', `The ${plan.label} plan allows ${plan.maxContactLists} contact list.`, {
      feature: 'contact_lists',
    });
  }
}

/**
 * Reads the sheet, validates it against the templates, and writes one message row per recipient.
 * Invalid, suppressed and duplicate addresses are recorded as skipped and never sent.
 */
export async function createCampaign(user: UserRow, input: CampaignInput, now = Date.now()): Promise<{
  id: string;
  report: ValidationReport;
}> {
  assertPlanAllows(user, input, now);
  const sheetId = parseSheetId(input.sheet);
  const tab = input.tab?.trim() || 'Sheet1';
  const { sheets } = googleDeps().clientsFor(user);

  const data = await readSheet(sheets, sheetId, tab);
  const emailHeader = data.headers.find((h) => normalizeKey(h) === EMAIL_HEADER);
  if (!emailHeader) {
    throw new HttpError(400, 'missing_email_column', 'The sheet needs a column named "Email".');
  }
  const unknown = findUnknownTags([input.subject, input.bodyHtml], data.headers);
  if (unknown.length) {
    throw new HttpError(400, 'unknown_merge_tags', `These merge tags have no matching column: ${unknown.join(', ')}`, {
      unknown,
    });
  }

  const statusCol = await ensureStatusColumn(sheets, sheetId, tab, data.headers);
  const campaignId = randomUUID();
  const db = getDb();

  const report: ValidationReport = {
    total: data.rows.length,
    willSend: 0,
    invalidEmail: 0,
    suppressed: 0,
    duplicates: 0,
    missingEmailColumn: false,
  };
  const seen = new Set<string>();
  const hasPending = { value: false };
  const skippedRows: { rowNumber: number; value: string }[] = [];

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO campaigns (id, user_id, name, sheet_id, sheet_tab, status_col, subject, body_html, delay_seconds,
         jitter, track_clicks, scheduled_at, status, next_send_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      campaignId,
      user.id,
      input.name.trim().slice(0, 120) || 'Untitled campaign',
      sheetId,
      tab,
      statusCol,
      input.subject,
      input.bodyHtml,
      input.delaySeconds,
      input.jitter ? 1 : 0,
      input.trackClicks ? 1 : 0,
      input.scheduledAt ?? null,
      input.scheduledAt ? 'scheduled' : 'running',
      input.scheduledAt ?? now,
      now,
      now,
    );

    const insert = db.prepare(
      `INSERT INTO messages (id, campaign_id, user_id, row_number, recipient, merge_json, token, status, skip_reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of data.rows) {
      const raw = (row.values[emailHeader] ?? '').trim();
      const email = raw.toLowerCase();
      let status: 'pending' | 'skipped' = 'pending';
      let reason: string | null = null;
      if (!row.raw.some((c) => String(c ?? '').trim() !== '')) continue; // blank row
      if (!EMAIL_RE.test(raw)) {
        report.invalidEmail++;
        status = 'skipped';
        reason = 'invalid_email';
      } else if (seen.has(email)) {
        report.duplicates++;
        status = 'skipped';
        reason = 'duplicate';
      } else if (isSuppressed(user.id, email)) {
        report.suppressed++;
        status = 'skipped';
        reason = 'suppressed';
      }
      seen.add(email);
      if (status === 'pending') {
        report.willSend++;
        hasPending.value = true;
      }
      if (status === 'skipped') skippedRows.push({ rowNumber: row.rowNumber, value: `Skipped: ${reason}` });
      insert.run(
        randomUUID(),
        campaignId,
        user.id,
        row.rowNumber,
        raw || null,
        JSON.stringify(row.values),
        randomToken(18),
        status,
        reason,
        now,
      );
    }

    if (!hasPending.value) {
      db.prepare("UPDATE campaigns SET status = 'completed', next_send_at = NULL WHERE id = ?").run(campaignId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Show skipped rows in the sheet straight away. Best effort: the campaign exists either way.
  try {
    await writeStatusCells(sheets, sheetId, tab, statusCol, skippedRows);
  } catch (err) {
    console.warn(`[campaign ${campaignId}] could not write skipped statuses:`, (err as Error).message);
  }

  return { id: campaignId, report };
}

/** Validation-only pass used by the campaign composer before the user commits. */
export async function previewSheet(user: UserRow, sheetInput: string, tabInput?: string) {
  const sheetId = parseSheetId(sheetInput);
  const tab = tabInput?.trim() || 'Sheet1';
  const { sheets } = googleDeps().clientsFor(user);
  const data = await readSheet(sheets, sheetId, tab);
  const emailHeader = data.headers.find((h) => normalizeKey(h) === EMAIL_HEADER);
  const hasStatus = data.headers.some((h) => normalizeKey(h) === normalizeKey(STATUS_HEADER));
  const seen = new Set<string>();
  let invalid = 0;
  let suppressed = 0;
  for (const row of data.rows) {
    const email = emailHeader ? (row.values[emailHeader] ?? '').trim() : '';
    if (!EMAIL_RE.test(email)) invalid++;
    else if (isSuppressed(user.id, email)) suppressed++;
    seen.add(email.toLowerCase());
  }
  return {
    sheetId,
    tab,
    headers: data.headers,
    rowCount: data.rows.length,
    hasEmailColumn: !!emailHeader,
    hasStatusColumn: hasStatus,
    invalidEmail: invalid,
    suppressed,
    sample: data.rows.slice(0, 3).map((r) => r.values),
  };
}
