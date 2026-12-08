import { getConfig } from '../config.js';
import { getDb } from '../db.js';
import { clickSignature } from '../crypto.js';
import {
  countSentSince,
  getUserById,
  isSuppressed,
  recordEvent,
  type CampaignRow,
  type MessageRow,
} from '../repo.js';
import { PLANS, type PlanId } from '../plans.js';
import { effectiveSendLimit } from './limits.js';
import { appendFooter, renderTemplate, rewriteLinks, type Row } from '../render.js';
import { buildRawEmail } from '../mime.js';
import { googleDeps } from './deps.js';
import { syncMessageStatus } from './status.js';
import { EMAIL_RE } from './campaigns.js';

export function utcMidnight(ts: number): number {
  const d = new Date(ts);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function nextUtcMidnight(ts: number): number {
  return utcMidnight(ts) + 24 * 60 * 60 * 1000;
}

/** Delay before the next send: fixed, or fixed plus up to 50% random jitter where the plan allows it. */
export function nextDelayMs(campaign: Pick<CampaignRow, 'delay_seconds' | 'jitter'>, plan: PlanId): number {
  const base = campaign.delay_seconds * 1000;
  if (!campaign.jitter || !PLANS[plan].jitterDelay) return base;
  return base + Math.floor(Math.random() * base * 0.5);
}

export type FailureKind = 'quota' | 'auth' | 'permanent';

export function classifyError(err: unknown): FailureKind {
  const e = err as { code?: number | string; status?: number; message?: string };
  const code = Number(e?.code ?? e?.status);
  const msg = String(e?.message ?? '');
  if (code === 429 || /rate limit|quota|daily limit/i.test(msg)) return 'quota';
  if (code === 401 || /invalid_grant|invalid credentials|unauthorized|token has been expired/i.test(msg)) {
    return 'auth';
  }
  return 'permanent';
}

/** Builds the exact subject and HTML for one recipient: merge, link rewriting, footer, tracking pixel. */
export function buildMessageHtml(args: {
  campaign: CampaignRow;
  message: MessageRow;
  plan: PlanId;
  row: Row;
  baseUrl: string;
}): { subject: string; html: string } {
  const { campaign, message, plan, row, baseUrl } = args;
  const subject = renderTemplate(campaign.subject, row, false).replace(/[\r\n]+/g, ' ');
  let body = renderTemplate(campaign.body_html, row, true);
  if (campaign.track_clicks && PLANS[plan].clickTracking) {
    body = rewriteLinks(body, (url) => {
      const sig = clickSignature(message.token, url);
      return `${baseUrl}/t/c/${message.token}?u=${Buffer.from(url).toString('base64url')}&s=${sig}`;
    });
  }
  const html = appendFooter(body, {
    unsubscribeUrl: `${baseUrl}/u/${message.token}`,
    openPixelUrl: `${baseUrl}/t/o/${message.token}.gif`,
    brandingFooter: !PLANS[plan].brandingRemovable,
  });
  return { subject, html };
}

function splitRecipients(row: Row, column: string): string[] {
  const key = Object.keys(row).find((k) => k.trim().toLowerCase() === column);
  if (!key) return [];
  return row[key]
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter((s) => EMAIL_RE.test(s));
}

function setNext(campaignId: string, at: number | null, note: string | null, now: number): void {
  getDb()
    .prepare('UPDATE campaigns SET next_send_at = ?, note = ?, updated_at = ? WHERE id = ?')
    .run(at, note, now, campaignId);
}

/**
 * Sends at most one message for one campaign. Each message is claimed atomically (pending -> sending)
 * before the Gmail call, so a retry can never send it twice (BRD: no duplicate sends on retry).
 */
export async function processCampaignStep(campaign: CampaignRow, now: number): Promise<void> {
  const db = getDb();
  const user = getUserById(campaign.user_id);
  if (!user) return;

  const next = db
    .prepare("SELECT * FROM messages WHERE campaign_id = ? AND status = 'pending' ORDER BY row_number LIMIT 1")
    .get(campaign.id) as MessageRow | undefined;
  if (!next) {
    db.prepare("UPDATE campaigns SET status = 'completed', next_send_at = NULL, updated_at = ? WHERE id = ?").run(
      now,
      campaign.id,
    );
    return;
  }

  const plan = user.plan as PlanId;
  const limit = effectiveSendLimit(user, now);
  if (countSentSince(user.id, utcMidnight(now)) >= limit) {
    setNext(campaign.id, nextUtcMidnight(now), `Daily limit of ${limit} reached. Sending resumes at 00:00 UTC.`, now);
    return;
  }

  // Suppression can change after a campaign is created (someone unsubscribed), so check again per send.
  const recipient = (next.recipient ?? '').toLowerCase();
  const validEmail = EMAIL_RE.test(recipient);
  if (!validEmail || isSuppressed(user.id, recipient)) {
    db.prepare("UPDATE messages SET status = 'skipped', skip_reason = ? WHERE id = ? AND status = 'pending'").run(
      validEmail ? 'suppressed' : 'invalid_email',
      next.id,
    );
    void syncMessageStatus(next.id);
    setNext(campaign.id, now, null, now);
    return;
  }

  const claim = db.prepare("UPDATE messages SET status = 'sending' WHERE id = ? AND status = 'pending'").run(next.id);
  if (claim.changes === 0) return;

  const row = JSON.parse(next.merge_json) as Row;
  const baseUrl = getConfig().publicBaseUrl;
  try {
    const { subject, html } = buildMessageHtml({ campaign, message: next, plan, row, baseUrl });
    const raw = buildRawEmail({
      to: next.recipient as string,
      cc: splitRecipients(row, 'cc'),
      bcc: splitRecipients(row, 'bcc'),
      subject,
      html,
      listUnsubscribeUrl: `${baseUrl}/u/${next.token}`,
    });
    const { gmail } = googleDeps().clientsFor(user);
    const res = await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });

    db.prepare(
      "UPDATE messages SET status = 'sent', gmail_message_id = ?, gmail_thread_id = ?, sent_at = ?, error = NULL WHERE id = ?",
    ).run(res.data.id ?? null, res.data.threadId ?? null, now, next.id);
    recordEvent(next.id, 'sent', null, now);
    void syncMessageStatus(next.id);
    setNext(campaign.id, now + nextDelayMs(campaign, plan), null, now);
  } catch (err) {
    const kind = classifyError(err);
    const message = (err as Error).message?.slice(0, 300) ?? 'unknown error';
    if (kind === 'quota') {
      // Gmail refused before sending, so the message is safe to retry later.
      db.prepare("UPDATE messages SET status = 'pending' WHERE id = ?").run(next.id);
      setNext(campaign.id, now + 60 * 60 * 1000, 'Gmail sending quota reached. Retrying in one hour.', now);
    } else if (kind === 'auth') {
      db.prepare("UPDATE messages SET status = 'pending' WHERE id = ?").run(next.id);
      db.prepare("UPDATE campaigns SET status = 'paused', note = ?, updated_at = ? WHERE id = ?").run(
        'Google access was revoked or expired. Reconnect your account, then resume.',
        now,
        campaign.id,
      );
    } else {
      // Outcome unknown after an unexpected error: fail the row rather than risk a duplicate send.
      db.prepare("UPDATE messages SET status = 'failed', error = ? WHERE id = ?").run(message, next.id);
      recordEvent(next.id, 'failed', null, now);
      setNext(campaign.id, now + nextDelayMs(campaign, plan), null, now);
    }
    console.warn(`[sender] campaign ${campaign.id} message ${next.id}: ${kind} - ${message}`);
  }
}

/** Downgrades users whose paid period ended after cancellation (BRD FR-004). */
export function expirePlans(now: number): void {
  getDb()
    .prepare(
      `UPDATE users SET plan = 'free', plan_ends_at = NULL, cancel_at_period_end = 0
       WHERE plan != 'free' AND cancel_at_period_end = 1 AND plan_ends_at IS NOT NULL AND plan_ends_at <= ?`,
    )
    .run(now);
}

/** Runs one scheduler pass: activates due campaigns, expires plans, sends one message per due campaign. */
export async function workerTick(now = Date.now()): Promise<void> {
  const db = getDb();
  expirePlans(now);
  db.prepare("UPDATE campaigns SET status = 'running', updated_at = ? WHERE status = 'scheduled' AND scheduled_at <= ?").run(
    now,
    now,
  );
  const due = db
    .prepare("SELECT * FROM campaigns WHERE status = 'running' AND next_send_at <= ? ORDER BY next_send_at LIMIT 25")
    .all(now) as unknown as CampaignRow[];
  for (const campaign of due) {
    try {
      await processCampaignStep(campaign, now);
    } catch (err) {
      console.error(`[sender] unexpected failure for campaign ${campaign.id}:`, err);
    }
  }
}

/** On startup, a message left in 'sending' may or may not have reached Gmail. Fail it; never resend it. */
export function recoverInterruptedSends(): number {
  const res = getDb()
    .prepare(
      "UPDATE messages SET status = 'failed', error = 'interrupted; not resent automatically' WHERE status = 'sending'",
    )
    .run();
  return Number(res.changes);
}
