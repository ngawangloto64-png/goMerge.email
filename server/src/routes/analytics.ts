import { Router } from 'express';
import { getDb } from '../db.js';
import { currentUser } from '../http.js';

export const analyticsRouter = Router();

const DAY = 24 * 60 * 60 * 1000;

function dayKeys(days: number, now: number): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(new Date(now - i * DAY).toISOString().slice(0, 10));
  }
  return out;
}

analyticsRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const db = getDb();
  const now = Date.now();
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const since = now - days * DAY;
  const keys = dayKeys(days, now);

  const totals = db.prepare(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN sent_at IS NOT NULL THEN 1 ELSE 0 END) AS sent,
       SUM(CASE WHEN opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened,
       SUM(CASE WHEN clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked,
       SUM(CASE WHEN replied_at IS NOT NULL THEN 1 ELSE 0 END) AS replied,
       SUM(CASE WHEN bounced_at IS NOT NULL OR status = 'bounced' THEN 1 ELSE 0 END) AS bounced,
       SUM(CASE WHEN unsubscribed_at IS NOT NULL THEN 1 ELSE 0 END) AS unsubscribed
     FROM messages WHERE user_id = ? AND sent_at >= ?`,
  ).get(user.id, since) as Record<string, number | null>;

  const sentByDay = db.prepare(
    `SELECT date(sent_at / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM messages
     WHERE user_id = ? AND sent_at >= ? GROUP BY day`,
  ).all(user.id, since) as { day: string; n: number }[];

  const eventsByDay = db.prepare(
    `SELECT date(e.created_at / 1000, 'unixepoch') AS day, e.type, COUNT(*) AS n
     FROM events e JOIN messages m ON m.id = e.message_id
     WHERE m.user_id = ? AND e.created_at >= ? AND e.type IN ('open', 'click', 'reply')
     GROUP BY day, e.type`,
  ).all(user.id, since) as { day: string; type: string; n: number }[];

  const series = keys.map((day) => ({ day, sent: 0, opened: 0, clicked: 0, replied: 0 }));
  const index = new Map(series.map((s, i) => [s.day, i]));
  for (const r of sentByDay) {
    const i = index.get(r.day);
    if (i !== undefined) series[i].sent = r.n;
  }
  for (const r of eventsByDay) {
    const i = index.get(r.day);
    if (i === undefined) continue;
    if (r.type === 'open') series[i].opened = r.n;
    if (r.type === 'click') series[i].clicked = r.n;
    if (r.type === 'reply') series[i].replied = r.n;
  }

  const topLinks = db.prepare(
    `SELECT e.url, COUNT(*) AS clicks FROM events e JOIN messages m ON m.id = e.message_id
     WHERE m.user_id = ? AND e.type = 'click' AND e.created_at >= ? AND e.url IS NOT NULL
     GROUP BY e.url ORDER BY clicks DESC LIMIT 10`,
  ).all(user.id, since);

  const campaigns = db.prepare(
    `SELECT c.id, c.name, c.status, c.created_at,
       COUNT(m.id) AS total,
       SUM(CASE WHEN m.sent_at IS NOT NULL THEN 1 ELSE 0 END) AS sent,
       SUM(CASE WHEN m.opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened,
       SUM(CASE WHEN m.clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked,
       SUM(CASE WHEN m.replied_at IS NOT NULL THEN 1 ELSE 0 END) AS replied
     FROM campaigns c LEFT JOIN messages m ON m.campaign_id = c.id
     WHERE c.user_id = ? AND c.created_at >= ?
     GROUP BY c.id ORDER BY c.created_at DESC LIMIT 25`,
  ).all(user.id, since);

  const sent = Number(totals.sent ?? 0);
  const rate = (n: unknown) => (sent ? Number(n ?? 0) / sent : 0);
  res.json({
    days,
    totals: { ...totals, sent },
    rates: {
      open: rate(totals.opened),
      click: rate(totals.clicked),
      reply: rate(totals.replied),
      bounce: rate(totals.bounced),
    },
    series,
    topLinks,
    campaigns,
  });
});
