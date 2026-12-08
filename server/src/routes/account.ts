import { Router } from 'express';
import { z } from 'zod';
import { getConfig } from '../config.js';
import { getDb } from '../db.js';
import { HttpError } from '../errors.js';
import { currentUser, parse } from '../http.js';
import { countSentSince, type UserRow } from '../repo.js';
import { isPlanId, PLANS, type PlanId } from '../plans.js';
import { utcMidnight } from '../services/sender.js';
import { effectiveSendLimit, warmupState } from '../services/limits.js';

export const accountRouter = Router();

const DAY = 24 * 60 * 60 * 1000;

function summarize(user: UserRow, now: number) {
  const plan = PLANS[user.plan];
  const warmup = warmupState(user.warmup_started_at ?? null, now);
  return {
    warmup,
    id: user.id,
    email: user.email,
    name: user.name,
    isWorkspace: !!user.is_workspace,
    plan: user.plan,
    planLabel: plan.label,
    planEndsAt: user.plan_ends_at,
    cancelAtPeriodEnd: !!user.cancel_at_period_end,
    preferences: {
      delaySeconds: user.default_delay_seconds,
      randomDelay: !!user.default_random_delay,
    },
    limits: {
      dailyLimit: effectiveSendLimit(user, now),
      sentToday: countSentSince(user.id, utcMidnight(now)),
      maxTemplates: Number.isFinite(plan.maxTemplates) ? plan.maxTemplates : null,
      maxContactLists: Number.isFinite(plan.maxContactLists) ? plan.maxContactLists : null,
      scheduling: plan.scheduling,
      clickTracking: plan.clickTracking,
      brandingRemovable: plan.brandingRemovable,
      jitterDelay: plan.jitterDelay,
      historyDays: plan.historyDays,
      followUps: plan.followUps,
      apiAccess: plan.apiAccess,
    },
  };
}

accountRouter.get('/me', (req, res) => {
  const user = currentUser(req);
  res.json(summarize(user, Date.now()));
});

const preferencesInput = z.object({
  delaySeconds: z.number().int().min(30).max(3600),
  randomDelay: z.boolean(),
});

/** Default sending speed for new campaigns. Random delay needs a paid plan. */
accountRouter.patch('/me/preferences', (req, res) => {
  const user = currentUser(req);
  const input = parse(preferencesInput, req.body);
  if (input.randomDelay && !PLANS[user.plan].jitterDelay) {
    throw new HttpError(403, 'plan_required', 'Random delay needs the Personal plan or higher.', { feature: 'jitter' });
  }
  getDb()
    .prepare('UPDATE users SET default_delay_seconds = ?, default_random_delay = ? WHERE id = ?')
    .run(input.delaySeconds, input.randomDelay ? 1 : 0, user.id);
  res.json({ delaySeconds: input.delaySeconds, randomDelay: input.randomDelay });
});

accountRouter.get('/plans', (_req, res) => {
  res.json(PLANS);
});

/**
 * Billing. No payment provider is chosen yet (BRD open question 2). In `dev` mode the plan switches
 * directly; otherwise checkout is refused until a provider is wired in.
 */
accountRouter.post('/billing/checkout', (req, res) => {
  const user = currentUser(req);
  const { plan } = parse(z.object({ plan: z.string() }), req.body);
  if (!isPlanId(plan)) throw new HttpError(400, 'invalid_plan');
  if (getConfig().billingMode !== 'dev') {
    throw new HttpError(501, 'billing_not_configured', 'Payments are not connected yet.');
  }
  const now = Date.now();
  // Dev billing: switching to Free takes effect immediately, paid plans run for 30 days.
  const endsAt = plan === 'free' ? null : now + 30 * DAY;
  getDb()
    .prepare('UPDATE users SET plan = ?, plan_ends_at = ?, cancel_at_period_end = 0 WHERE id = ?')
    .run(plan as PlanId, endsAt, user.id);
  res.json(summarize({ ...user, plan: plan as PlanId, plan_ends_at: endsAt, cancel_at_period_end: 0 }, now));
});

/** Cancellation keeps access until the paid period ends (BRD FR-004). */
accountRouter.post('/billing/cancel', (req, res) => {
  const user = currentUser(req);
  if (user.plan === 'free') throw new HttpError(400, 'no_paid_plan');
  const endsAt = user.plan_ends_at ?? Date.now() + 30 * DAY;
  getDb()
    .prepare('UPDATE users SET cancel_at_period_end = 1, plan_ends_at = ? WHERE id = ?')
    .run(endsAt, user.id);
  res.json({ ok: true, planEndsAt: endsAt });
});

accountRouter.post('/billing/resume', (req, res) => {
  const user = currentUser(req);
  getDb().prepare('UPDATE users SET cancel_at_period_end = 0 WHERE id = ?').run(user.id);
  res.json({ ok: true });
});

accountRouter.get('/suppressions', (req, res) => {
  const user = currentUser(req);
  const rows = getDb()
    .prepare('SELECT email, reason, created_at FROM suppressions WHERE user_id = ? ORDER BY created_at DESC LIMIT 500')
    .all(user.id);
  res.json({ items: rows });
});

/** Right to erasure (GDPR): removes the user and everything they stored with us. */
accountRouter.delete('/me', (req, res) => {
  const user = currentUser(req);
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM events WHERE message_id IN (SELECT id FROM messages WHERE user_id = ?)').run(user.id);
    db.prepare('DELETE FROM messages WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM campaigns WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM templates WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM suppressions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.clearCookie('gm_session', { path: '/' });
  res.json({ ok: true });
});
