import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { HttpError } from '../errors.js';
import { currentUser, parse } from '../http.js';
import { getCampaign, type CampaignRow, type MessageRow } from '../repo.js';
import { PLANS, type PlanId } from '../plans.js';
import { createCampaign } from '../services/campaigns.js';
import { countsForCampaign } from '../services/status.js';

export const campaignsRouter = Router();

const DAY = 24 * 60 * 60 * 1000;

const createInput = z.object({
  name: z.string().min(1).max(120),
  sheet: z.string().min(1),
  tab: z.string().max(100).optional(),
  subject: z.string().min(1).max(998),
  bodyHtml: z.string().min(1).max(500_000),
  delaySeconds: z.number().int().min(0).max(3600),
  jitter: z.boolean().default(false),
  trackClicks: z.boolean().default(false),
  scheduledAt: z.number().int().positive().nullable().optional(),
});

campaignsRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const historyDays = PLANS[user.plan as PlanId].historyDays;
  const since = historyDays ? Date.now() - historyDays * DAY : 0;
  const rows = getDb()
    .prepare('SELECT * FROM campaigns WHERE user_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 200')
    .all(user.id, since) as unknown as CampaignRow[];
  res.json({
    items: rows.map((c) => ({ ...c, stats: countsForCampaign(c.id) })),
    historyDays,
  });
});

campaignsRouter.post('/', async (req, res) => {
  const user = currentUser(req);
  const input = parse(createInput, req.body);
  const { id, report } = await createCampaign(
    user,
    {
      name: input.name,
      sheet: input.sheet,
      tab: input.tab,
      subject: input.subject,
      bodyHtml: input.bodyHtml,
      delaySeconds: input.delaySeconds,
      jitter: input.jitter,
      trackClicks: input.trackClicks,
      scheduledAt: input.scheduledAt ?? null,
    },
    Date.now(),
  );
  res.status(201).json({ id, report });
});

campaignsRouter.get('/:id', (req, res) => {
  const user = currentUser(req);
  const campaign = getCampaign(req.params.id, user.id);
  if (!campaign) throw new HttpError(404, 'not_found');
  const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);
  const messages = getDb()
    .prepare(
      `SELECT row_number, recipient, status, skip_reason, error, sent_at, opened_at, open_count, clicked_at, replied_at, bounced_at, unsubscribed_at
       FROM messages WHERE campaign_id = ? ORDER BY row_number LIMIT ?`,
    )
    .all(campaign.id, limit) as Partial<MessageRow>[];
  res.json({ campaign, stats: countsForCampaign(campaign.id), messages });
});

function transition(id: string, userId: string, action: 'pause' | 'resume' | 'cancel') {
  const campaign = getCampaign(id, userId);
  if (!campaign) throw new HttpError(404, 'not_found');
  const db = getDb();
  const now = Date.now();
  if (action === 'cancel') {
    if (campaign.status === 'completed' || campaign.status === 'cancelled') {
      throw new HttpError(409, 'invalid_state', `Campaign is already ${campaign.status}.`);
    }
    db.exec('BEGIN');
    try {
      db.prepare("UPDATE messages SET status = 'skipped', skip_reason = 'cancelled' WHERE campaign_id = ? AND status = 'pending'").run(campaign.id);
      db.prepare("UPDATE campaigns SET status = 'cancelled', next_send_at = NULL, note = NULL, updated_at = ? WHERE id = ?").run(now, campaign.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return;
  }
  if (action === 'pause') {
    if (campaign.status !== 'running' && campaign.status !== 'scheduled') {
      throw new HttpError(409, 'invalid_state', 'Only running or scheduled campaigns can be paused.');
    }
    db.prepare("UPDATE campaigns SET status = 'paused', updated_at = ? WHERE id = ?").run(now, campaign.id);
    return;
  }
  if (campaign.status !== 'paused') throw new HttpError(409, 'invalid_state', 'Only paused campaigns can be resumed.');
  const scheduledFuture = campaign.scheduled_at && campaign.scheduled_at > now;
  db.prepare(
    'UPDATE campaigns SET status = ?, next_send_at = ?, note = NULL, updated_at = ? WHERE id = ?',
  ).run(scheduledFuture ? 'scheduled' : 'running', now, now, campaign.id);
}

for (const action of ['pause', 'resume', 'cancel'] as const) {
  campaignsRouter.post(`/:id/${action}`, (req, res) => {
    const user = currentUser(req);
    transition(req.params.id, user.id, action);
    res.json({ ok: true });
  });
}
