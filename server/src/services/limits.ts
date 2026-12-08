import { effectiveDailyLimit, type PlanId } from '../plans.js';
import type { UserRow } from '../repo.js';

const DAY = 24 * 60 * 60 * 1000;

/** Warm-up ramps the daily cap from 20 up to the plan limit over about two weeks (BRD FR-063). */
export const WARMUP_START_CAP = 20;
export const WARMUP_GROWTH = 1.4;

export interface WarmupState {
  enabled: boolean;
  day: number;
  cap: number | null;
  startedAt: number | null;
}

export function warmupState(startedAt: number | null, now: number): WarmupState {
  if (!startedAt) return { enabled: false, day: 0, cap: null, startedAt: null };
  const day = Math.max(1, Math.floor((now - startedAt) / DAY) + 1);
  return {
    enabled: true,
    day,
    cap: Math.round(WARMUP_START_CAP * WARMUP_GROWTH ** (day - 1)),
    startedAt,
  };
}

/** Today's real send limit: the plan limit, capped by Gmail's quota and by warm-up if it is on. */
export function effectiveSendLimit(
  user: Pick<UserRow, 'plan' | 'is_workspace' | 'warmup_started_at'>,
  now: number,
): number {
  const base = effectiveDailyLimit(user.plan as PlanId, !!user.is_workspace);
  const w = warmupState(user.warmup_started_at ?? null, now);
  return w.cap !== null ? Math.min(base, w.cap) : base;
}
