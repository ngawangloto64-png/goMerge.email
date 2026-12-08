import { Router } from 'express';
import { getDb } from '../db.js';
import { currentUser } from '../http.js';

export const eventsRouter = Router();

interface EventRow {
  id: number;
  type: string;
  url: string | null;
  created_at: number;
  recipient: string | null;
  campaign_id: string;
  campaign_name: string;
}

/**
 * Event log for the user's messages, newest first. Used by Activity (live feed) and Events (full log).
 * Pass `before` (an event id) to page backwards.
 */
eventsRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200);
  const where = ['m.user_id = ?'];
  const params: (string | number)[] = [user.id];
  if (typeof req.query.type === 'string' && req.query.type) {
    where.push('e.type = ?');
    params.push(req.query.type);
  }
  if (typeof req.query.campaign === 'string' && req.query.campaign) {
    where.push('m.campaign_id = ?');
    params.push(req.query.campaign);
  }
  if (typeof req.query.before === 'string' && /^\d+$/.test(req.query.before)) {
    where.push('e.id < ?');
    params.push(Number(req.query.before));
  }
  const rows = getDb()
    .prepare(
      `SELECT e.id, e.type, e.url, e.created_at, m.recipient, m.campaign_id, c.name AS campaign_name
       FROM events e
       JOIN messages m ON m.id = e.message_id
       JOIN campaigns c ON c.id = m.campaign_id
       WHERE ${where.join(' AND ')}
       ORDER BY e.id DESC LIMIT ?`,
    )
    .all(...params, limit) as unknown as EventRow[];
  res.json({
    items: rows,
    nextBefore: rows.length === limit ? rows[rows.length - 1].id : null,
  });
});
