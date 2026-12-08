import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { HttpError } from '../errors.js';
import { currentUser, parse } from '../http.js';
import { EMAIL_RE } from '../services/campaigns.js';
import { PLANS, type PlanId } from '../plans.js';

export const teamRouter = Router();

/** Seats are not in the BRD. These are placeholder limits to be confirmed. */
export const SEATS: Record<PlanId, number> = { free: 0, personal: 3, professional: 10 };

interface MemberRow { id: string; email: string; status: string; user_id: string | null }

teamRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const db = getDb();
  const membership = db
    .prepare(
      `SELECT u.email FROM team_members t JOIN users u ON u.id = t.owner_id
       WHERE t.user_id = ? AND t.status = 'active' LIMIT 1`,
    )
    .get(user.id) as { email: string } | undefined;
  const members = db
    .prepare('SELECT id, email, status, user_id FROM team_members WHERE owner_id = ? ORDER BY created_at')
    .all(user.id) as unknown as MemberRow[];
  res.json({
    role: membership ? 'member' : 'owner',
    ownerEmail: membership?.email ?? null,
    seats: { used: members.length, limit: SEATS[user.plan as PlanId] },
    members: members.map((m) => ({ id: m.id, email: m.email, status: m.status })),
  });
});

teamRouter.post('/invites', (req, res) => {
  const user = currentUser(req);
  const { email } = parse(z.object({ email: z.string().max(254) }), req.body);
  const clean = email.trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
  if (clean === user.email.toLowerCase()) throw new HttpError(400, 'invalid_email', 'You are already on this team.');
  const plan = user.plan as PlanId;
  if (plan === 'free') {
    throw new HttpError(403, 'plan_required', 'Team seats need the Personal plan or higher.', { feature: 'team' });
  }
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS n FROM team_members WHERE owner_id = ?').get(user.id) as { n: number }).n;
  if (count >= SEATS[plan]) {
    throw new HttpError(403, 'plan_limit', `Your ${PLANS[plan].label} plan includes ${SEATS[plan]} team seats.`, { feature: 'seats' });
  }
  const existingUser = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(clean) as { id: string } | undefined;
  const status = existingUser ? 'active' : 'invited';
  try {
    db.prepare(
      'INSERT INTO team_members (id, owner_id, email, user_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(randomUUID(), user.id, clean, existingUser?.id ?? null, status, Date.now());
  } catch {
    throw new HttpError(409, 'already_invited', 'That person is already on your team.');
  }
  res.status(201).json({ ok: true, status });
});

teamRouter.delete('/members/:id', (req, res) => {
  const user = currentUser(req);
  const result = getDb()
    .prepare('DELETE FROM team_members WHERE id = ? AND owner_id = ?')
    .run(req.params.id, user.id);
  if (!result.changes) throw new HttpError(404, 'not_found');
  res.json({ ok: true });
});
