import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { currentUser, parse } from '../http.js';
import { auditDraft } from '../services/audit.js';

export const deliverabilityRouter = Router();

const DAY = 24 * 60 * 60 * 1000;

/** Sender health over the last 30 days, measured against the BRD targets (BO5). */
deliverabilityRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const since = Date.now() - 30 * DAY;
  const row = getDb()
    .prepare(
      `SELECT SUM(CASE WHEN sent_at IS NOT NULL THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN bounced_at IS NOT NULL OR status = 'bounced' THEN 1 ELSE 0 END) AS bounced,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM messages WHERE user_id = ? AND (sent_at >= ? OR status = 'failed')`,
    )
    .get(user.id, since) as { sent: number | null; bounced: number | null; failed: number | null };
  const unsubscribes = (getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM events e JOIN messages m ON m.id = e.message_id
       WHERE m.user_id = ? AND e.type = 'unsubscribe' AND e.created_at >= ?`,
    )
    .get(user.id, since) as { n: number }).n;

  const sent = Number(row.sent ?? 0);
  const bounceRate = sent ? Number(row.bounced ?? 0) / sent : 0;
  const unsubRate = sent ? unsubscribes / sent : 0;
  const status = sent === 0 ? 'no-data' : bounceRate >= 0.05 ? 'risk' : bounceRate >= 0.02 || unsubRate >= 0.01 ? 'watch' : 'good';

  res.json({
    windowDays: 30,
    sent,
    bounced: Number(row.bounced ?? 0),
    failed: Number(row.failed ?? 0),
    unsubscribes,
    bounceRate,
    unsubRate,
    targets: { bounceRate: 0.02, complaintRate: 0.001 },
    status,
    complaints: null,
  });
});

deliverabilityRouter.post('/audit', (req, res) => {
  parse(z.object({ subject: z.string().max(998), bodyHtml: z.string().max(500_000) }), req.body);
  const { subject, bodyHtml } = req.body as { subject: string; bodyHtml: string };
  res.json(auditDraft(subject, bodyHtml));
});
