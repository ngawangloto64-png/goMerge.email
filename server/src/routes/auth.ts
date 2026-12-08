import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { getConfig } from '../config.js';
import { encrypt, randomToken, sign, unsign } from '../crypto.js';
import { getDb } from '../db.js';
import { authUrl, oauthClient } from '../google.js';
import { getUserById, type UserRow } from '../repo.js';

export const authRouter = Router();

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

function cookieOpts(maxAge: number) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: getConfig().isProduction, maxAge, path: '/' };
}

authRouter.get('/google', (_req, res) => {
  const state = randomToken(16);
  res.cookie('gm_oauth', sign(state), cookieOpts(10 * 60 * 1000));
  res.redirect(authUrl(state));
});

authRouter.get('/google/callback', async (req, res) => {
  const { webOrigin, google } = getConfig();
  const fail = (code: string) => res.redirect(`${webOrigin}/?auth_error=${code}`);

  const stateCookie = req.cookies?.gm_oauth as string | undefined;
  const expected = stateCookie ? unsign(stateCookie) : null;
  res.clearCookie('gm_oauth', { path: '/' });
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  if (req.query.error || !code || !expected || state !== expected) return fail('oauth_state');

  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) return fail('no_identity');
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: google.clientId });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email || !payload.email_verified) return fail('unverified_email');

  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(payload.sub) as UserRow | undefined;
  // Google only returns a refresh token on consent; keep the stored one if this login omits it.
  const refreshEnc = tokens.refresh_token ? encrypt(tokens.refresh_token) : existing?.refresh_token_enc ?? null;
  if (!refreshEnc) return fail('google_reauth');

  let userId = existing?.id;
  if (existing) {
    db.prepare('UPDATE users SET email = ?, name = ?, is_workspace = ?, refresh_token_enc = ? WHERE id = ?').run(
      payload.email,
      payload.name ?? null,
      payload.hd ? 1 : 0,
      refreshEnc,
      existing.id,
    );
  } else {
    userId = randomUUID();
    db.prepare(
      `INSERT INTO users (id, google_sub, email, name, is_workspace, plan, refresh_token_enc, created_at)
       VALUES (?, ?, ?, ?, ?, 'free', ?, ?)`,
    ).run(userId, payload.sub, payload.email, payload.name ?? null, payload.hd ? 1 : 0, refreshEnc, Date.now());
  }

  // Link any team invites that were waiting for this email address.
  db.prepare("UPDATE team_members SET user_id = ?, status = 'active' WHERE user_id IS NULL AND lower(email) = lower(?)").run(
    userId as string,
    payload.email,
  );

  res.cookie('gm_session', sign(userId as string), cookieOpts(SESSION_MS));
  res.redirect(`${webOrigin}/app`);
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie('gm_session', { path: '/' });
  res.json({ ok: true });
});

export function userFromSessionCookie(raw: string | undefined): UserRow | undefined {
  const id = raw ? unsign(raw) : null;
  return id ? getUserById(id) : undefined;
}
