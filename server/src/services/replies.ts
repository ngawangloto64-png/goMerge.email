import { getDb } from '../db.js';
import { clientsFor } from '../google.js';
import { addSuppression, getUserById, recordEvent, type MessageRow, type UserRow } from '../repo.js';
import { syncMessageStatus } from './status.js';

const LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

function header(headers: { name?: string | null; value?: string | null }[] | undefined, name: string): string {
  return headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
}

/**
 * Checks only threads that we started (BRD FR-042): reads metadata (From, date), never bodies,
 * and never scans the general inbox. A reply is any non-self message newer than our send; a
 * mailer-daemon/postmaster message in the same thread marks the send as bounced.
 */
export async function pollRepliesForUser(user: UserRow, now: number): Promise<number> {
  if (!user.refresh_token_enc) return 0;
  const db = getDb();
  const open = db
    .prepare(
      `SELECT * FROM messages WHERE user_id = ? AND status = 'sent' AND replied_at IS NULL AND bounced_at IS NULL
         AND gmail_thread_id IS NOT NULL AND sent_at >= ?`,
    )
    .all(user.id, now - LOOKBACK_MS) as unknown as MessageRow[];
  if (!open.length) return 0;

  const byThread = new Map<string, MessageRow[]>();
  for (const m of open) {
    const list = byThread.get(m.gmail_thread_id as string) ?? [];
    list.push(m);
    byThread.set(m.gmail_thread_id as string, list);
  }

  const { gmail } = clientsFor(user);
  const self = user.email.toLowerCase();
  let changed = 0;

  for (const [threadId, messages] of [...byThread.entries()].slice(0, 50)) {
    const thread = await gmail.users.threads.get({
      userId: 'me',
      id: threadId,
      format: 'metadata',
      metadataHeaders: ['From', 'Date'],
    });
    for (const msg of thread.data.messages ?? []) {
      const from = header(msg.payload?.headers, 'From').toLowerCase();
      if (!from || from.includes(self)) continue;

      if (/mailer-daemon|postmaster/.test(from)) {
        for (const m of messages) {
          db.prepare("UPDATE messages SET status = 'bounced', bounced_at = ? WHERE id = ?").run(now, m.id);
          if (m.recipient) addSuppression(user.id, m.recipient, 'bounced', now);
          recordEvent(m.id, 'bounce', null, now);
          await syncMessageStatus(m.id);
          changed++;
        }
        break;
      }

      const received = Number(msg.internalDate ?? 0);
      for (const m of messages) {
        if (m.sent_at && received > m.sent_at) {
          db.prepare('UPDATE messages SET replied_at = ? WHERE id = ? AND replied_at IS NULL').run(now, m.id);
          recordEvent(m.id, 'reply', null, now);
          await syncMessageStatus(m.id);
          changed++;
        }
      }
    }
  }
  return changed;
}

export async function pollAllReplies(now = Date.now()): Promise<void> {
  const users = getDb()
    .prepare(
      `SELECT DISTINCT user_id FROM messages WHERE status = 'sent' AND replied_at IS NULL AND bounced_at IS NULL AND sent_at >= ?`,
    )
    .all(now - LOOKBACK_MS) as { user_id: string }[];
  for (const { user_id } of users) {
    const user = getUserById(user_id);
    if (!user) continue;
    try {
      await pollRepliesForUser(user, now);
    } catch (err) {
      console.warn(`[replies] user ${user.id}:`, (err as Error).message);
    }
  }
}
