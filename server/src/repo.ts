import { getDb } from './db.js';
import type { PlanId } from './plans.js';

export interface UserRow {
  id: string;
  google_sub: string;
  email: string;
  name: string | null;
  is_workspace: number;
  plan: PlanId;
  plan_ends_at: number | null;
  cancel_at_period_end: number;
  default_delay_seconds: number;
  default_random_delay: number;
  warmup_started_at: number | null;
  refresh_token_enc: string | null;
  created_at: number;
}

export interface CampaignRow {
  id: string;
  user_id: string;
  name: string;
  sheet_id: string;
  sheet_tab: string;
  status_col: string;
  subject: string;
  body_html: string;
  delay_seconds: number;
  jitter: number;
  track_clicks: number;
  scheduled_at: number | null;
  status: 'scheduled' | 'running' | 'paused' | 'completed' | 'cancelled';
  next_send_at: number | null;
  note: string | null;
  created_at: number;
  updated_at: number;
}

export interface MessageRow {
  id: string;
  campaign_id: string;
  user_id: string;
  row_number: number;
  recipient: string | null;
  merge_json: string;
  token: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'bounced';
  skip_reason: string | null;
  gmail_message_id: string | null;
  gmail_thread_id: string | null;
  error: string | null;
  sent_at: number | null;
  opened_at: number | null;
  open_count: number;
  clicked_at: number | null;
  replied_at: number | null;
  bounced_at: number | null;
  unsubscribed_at: number | null;
  created_at: number;
}

export function getUserById(id: string): UserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function getCampaign(id: string, userId: string): CampaignRow | undefined {
  return getDb()
    .prepare('SELECT * FROM campaigns WHERE id = ? AND user_id = ?')
    .get(id, userId) as CampaignRow | undefined;
}

export function getMessageById(id: string): MessageRow | undefined {
  return getDb().prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow | undefined;
}

export function getMessageByToken(token: string): MessageRow | undefined {
  return getDb().prepare('SELECT * FROM messages WHERE token = ?').get(token) as MessageRow | undefined;
}

export function isSuppressed(userId: string, email: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM suppressions WHERE user_id = ? AND email = ?')
    .get(userId, email.toLowerCase());
}

export function addSuppression(userId: string, email: string, reason: string, now: number): void {
  getDb()
    .prepare(
      'INSERT OR IGNORE INTO suppressions (user_id, email, reason, created_at) VALUES (?, ?, ?, ?)',
    )
    .run(userId, email.toLowerCase(), reason, now);
}

export function recordEvent(messageId: string, type: string, url: string | null, now: number): void {
  getDb()
    .prepare('INSERT INTO events (message_id, type, url, created_at) VALUES (?, ?, ?, ?)')
    .run(messageId, type, url, now);
}

/** Messages successfully sent by this user since the given timestamp (drives the daily quota). */
export function countSentSince(userId: string, since: number): number {
  const row = getDb()
    .prepare(
      "SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND sent_at >= ? AND status IN ('sent', 'bounced')",
    )
    .get(userId, since) as { n: number };
  return row.n;
}
