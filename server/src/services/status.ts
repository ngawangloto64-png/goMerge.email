import { getDb } from '../db.js';
import { getCampaign, getMessageById, getUserById, type MessageRow } from '../repo.js';
import { writeStatusCell } from './sheets.js';
import { googleDeps } from './deps.js';

/** Single label per row, highest-priority state wins (BRD FR-012). */
export function statusLabel(m: MessageRow): string {
  if (m.status === 'skipped') return `Skipped: ${m.skip_reason ?? 'unknown'}`;
  if (m.unsubscribed_at) return 'Unsubscribed';
  if (m.status === 'failed') return `Failed: ${m.error ?? 'unknown'}`.slice(0, 100);
  if (m.bounced_at || m.status === 'bounced') return 'Bounced';
  if (m.replied_at) return 'Replied';
  if (m.clicked_at) return 'Clicked';
  if (m.opened_at) return 'Opened';
  if (m.sent_at) return 'Sent';
  return m.status === 'sending' ? 'Sending' : 'Pending';
}

/** Writes a message's status into its row of the user's Sheet. Best effort: failures are logged, not thrown. */
export async function syncMessageStatus(messageId: string): Promise<void> {
  try {
    const m = getMessageById(messageId);
    if (!m) return;
    const campaign = getCampaign(m.campaign_id, m.user_id);
    const user = getUserById(m.user_id);
    if (!campaign || !user) return;
    const { sheets } = googleDeps().clientsFor(user);
    await writeStatusCell(
      sheets,
      campaign.sheet_id,
      campaign.sheet_tab,
      campaign.status_col,
      m.row_number,
      statusLabel(m),
    );
  } catch (err) {
    console.warn(`[status-sync] message ${messageId}:`, (err as Error).message);
  }
}

export function countsForCampaign(campaignId: string) {
  return getDb()
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'pending' OR status = 'sending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN sent_at IS NOT NULL THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened,
         SUM(CASE WHEN clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked,
         SUM(CASE WHEN replied_at IS NOT NULL THEN 1 ELSE 0 END) AS replied,
         SUM(CASE WHEN bounced_at IS NOT NULL OR status = 'bounced' THEN 1 ELSE 0 END) AS bounced,
         SUM(CASE WHEN unsubscribed_at IS NOT NULL THEN 1 ELSE 0 END) AS unsubscribed,
         SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM messages WHERE campaign_id = ?`,
    )
    .get(campaignId) as Record<string, number>;
}
