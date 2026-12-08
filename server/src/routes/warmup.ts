import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { currentUser, parse } from '../http.js';
import { PLANS, type PlanId } from '../plans.js';
import { WARMUP_GROWTH, WARMUP_START_CAP, warmupState } from '../services/limits.js';
import { HttpError } from '../errors.js';

export const warmupRouter = Router();

/** The ramp table the sender follows, capped at the plan's daily limit. */
function schedule(planId: PlanId) {
  const plan = PLANS[planId];
  const out = [];
  for (let day = 1; day <= 14; day++) {
    const raw = Math.round(WARMUP_START_CAP * WARMUP_GROWTH ** (day - 1));
    out.push({ day, cap: Math.min(raw, plan.dailyLimit) });
  }
  return out;
}

warmupRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const state = warmupState(user.warmup_started_at ?? null, Date.now());
  res.json({
    ...state,
    planLimit: PLANS[user.plan as PlanId].dailyLimit,
    schedule: schedule(user.plan as PlanId),
  });
});

warmupRouter.put('/', (req, res) => {
  const user = currentUser(req);
  const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
  if (enabled && user.plan === 'free') {
    throw new HttpError(403, 'plan_required', 'Warm-up needs the Professional plan.', { feature: 'warmup' });
  }
  // Turning warm-up on starts a fresh ramp; turning it off removes the cap.
  const startedAt = enabled ? Date.now() : null;
  getDb().prepare('UPDATE users SET warmup_started_at = ? WHERE id = ?').run(startedAt, user.id);
  res.json(warmupState(startedAt, Date.now()));
});
