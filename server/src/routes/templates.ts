import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { HttpError } from '../errors.js';
import { currentUser, parse } from '../http.js';
import { PLANS, type PlanId } from '../plans.js';

export const templatesRouter = Router();

const templateInput = z.object({
  name: z.string().min(1).max(120),
  subject: z.string().max(998),
  bodyHtml: z.string().max(500_000),
  shared: z.boolean().optional().default(false),
});

templatesRouter.get('/', (req, res) => {
  const user = currentUser(req);
  const db = getDb();
  const owner = db
    .prepare("SELECT owner_id AS id FROM team_members WHERE user_id = ? AND status = 'active' LIMIT 1")
    .get(user.id) as { id: string } | undefined;
  // Your own templates, plus templates your team owner shared with you (read-only for you).
  const items = db
    .prepare(
      `SELECT id, name, subject, body_html AS bodyHtml, updated_at AS updatedAt, shared, user_id AS ownerId
       FROM templates WHERE user_id = ? OR (user_id = ? AND shared = 1) ORDER BY updated_at DESC`,
    )
    .all(user.id, owner?.id ?? '')
    .map((t) => {
      const row = t as { ownerId: string };
      return { ...t, readOnly: row.ownerId !== user.id, shared: !!(t as { shared: number }).shared };
    });
  res.json({ items, limit: PLANS[user.plan].maxTemplates === Infinity ? null : PLANS[user.plan].maxTemplates });
});

templatesRouter.post('/', (req, res) => {
  const user = currentUser(req);
  const input = parse(templateInput, req.body);
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS n FROM templates WHERE user_id = ?').get(user.id) as { n: number }).n;
  const max = PLANS[user.plan as PlanId].maxTemplates;
  if (count >= max) {
    throw new HttpError(403, 'plan_limit', `The ${PLANS[user.plan].label} plan allows ${max} saved templates.`, {
      feature: 'templates',
    });
  }
  const id = randomUUID();
  const now = Date.now();
  if (input.shared && user.plan === 'free') {
    throw new HttpError(403, 'plan_required', 'Sharing templates with a team needs the Personal plan or higher.', { feature: 'shared_templates' });
  }
  db.prepare('INSERT INTO templates (id, user_id, name, subject, body_html, shared, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    id,
    user.id,
    input.name,
    input.subject,
    input.bodyHtml,
    input.shared ? 1 : 0,
    now,
    now,
  );
  res.status(201).json({ id });
});

templatesRouter.put('/:id', (req, res) => {
  const user = currentUser(req);
  const input = parse(templateInput, req.body);
  const result = getDb()
    .prepare('UPDATE templates SET name = ?, subject = ?, body_html = ?, shared = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(input.name, input.subject, input.bodyHtml, input.shared ? 1 : 0, Date.now(), req.params.id, user.id);
  if (!result.changes) throw new HttpError(404, 'not_found');
  res.json({ ok: true });
});

templatesRouter.delete('/:id', (req, res) => {
  const user = currentUser(req);
  const result = getDb().prepare('DELETE FROM templates WHERE id = ? AND user_id = ?').run(req.params.id, user.id);
  if (!result.changes) throw new HttpError(404, 'not_found');
  res.json({ ok: true });
});
