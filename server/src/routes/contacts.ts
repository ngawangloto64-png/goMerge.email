import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { HttpError } from '../errors.js';
import { currentUser, parse } from '../http.js';
import { addSuppression } from '../repo.js';
import { EMAIL_RE } from '../services/campaigns.js';

export const contactsRouter = Router();

interface SuppressionRow { email: string; reason: string; created_at: number }

/** Every address you have emailed, with engagement and suppression status. */
contactsRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const db = getDb();
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';

  const rows = db.prepare(
    `SELECT m.recipient AS email, COUNT(*) AS messages, COUNT(DISTINCT m.campaign_id) AS campaigns,
       MAX(m.sent_at) AS lastSent,
       SUM(CASE WHEN m.opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened,
       SUM(CASE WHEN m.clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked,
       SUM(CASE WHEN m.replied_at IS NOT NULL THEN 1 ELSE 0 END) AS replied
     FROM messages m WHERE m.user_id = ? AND m.recipient IS NOT NULL AND m.sent_at IS NOT NULL
     GROUP BY m.recipient ORDER BY lastSent DESC LIMIT 1000`,
  ).all(user.id) as { email: string; messages: number; campaigns: number; lastSent: number; opened: number; clicked: number; replied: number }[];

  const suppressions = db
    .prepare('SELECT email, reason, created_at FROM suppressions WHERE user_id = ?')
    .all(user.id) as unknown as SuppressionRow[];
  const suppressed = new Map(suppressions.map((s) => [s.email, s]));

  // Suppressed addresses you never emailed (added by hand) still appear.
  const seen = new Set(rows.map((r) => r.email));
  const all = [
    ...rows.map((r) => ({ ...r, suppression: suppressed.get(r.email)?.reason ?? null })),
    ...suppressions
      .filter((s) => !seen.has(s.email))
      .map((s) => ({ email: s.email, messages: 0, campaigns: 0, lastSent: null, opened: 0, clicked: 0, replied: 0, suppression: s.reason })),
  ];

  const items = all
    .filter((c) => (q ? c.email.includes(q) : true))
    .filter((c) => (filter === 'suppressed' ? c.suppression !== null : filter === 'replied' ? c.replied > 0 : true));

  res.json({
    items,
    totals: {
      contacts: all.length,
      suppressed: suppressions.length,
      replied: all.filter((c) => c.replied > 0).length,
    },
  });
});

/** Manual suppression. Unsubscribes and bounces can't be removed, which keeps the record honest. */
contactsRouter.post('/suppressions', (req, res) => {
  const user = currentUser(req);
  const { email } = parse(z.object({ email: z.string().max(254) }), req.body);
  const clean = email.trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
  addSuppression(user.id, clean, 'manual', Date.now());
  res.status(201).json({ ok: true });
});

contactsRouter.delete('/suppressions/:email', (req, res) => {
  const user = currentUser(req);
  const email = decodeURIComponent(req.params.email).toLowerCase();
  const result = getDb()
    .prepare("DELETE FROM suppressions WHERE user_id = ? AND email = ? AND reason = 'manual'")
    .run(user.id, email);
  if (!result.changes) {
    throw new HttpError(400, 'not_removable', 'Only addresses you added by hand can be removed. Unsubscribes and bounces stay suppressed.');
  }
  res.json({ ok: true });
});
