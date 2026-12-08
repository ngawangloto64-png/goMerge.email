import { Router } from 'express';
import { clickSignature } from '../crypto.js';
import { getDb } from '../db.js';
import { addSuppression, getMessageByToken, recordEvent, type MessageRow } from '../repo.js';
import { syncMessageStatus } from '../services/status.js';
import { HttpError } from '../errors.js';

/** Public endpoints recipients hit: open pixel, click redirect, unsubscribe. */
export const trackingRouter = Router();

const GIF_1PX = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function noStore(res: import('express').Response) {
  res.set('Cache-Control', 'no-store, max-age=0');
}

trackingRouter.get('/t/o/:file', (req, res) => {
  const token = req.params.file.replace(/\.gif$/, '');
  const m = getMessageByToken(token);
  const now = Date.now();
  if (m) {
    getDb()
      .prepare('UPDATE messages SET opened_at = COALESCE(opened_at, ?), open_count = open_count + 1 WHERE id = ?')
      .run(now, m.id);
    recordEvent(m.id, 'open', null, now);
    void syncMessageStatus(m.id);
  }
  noStore(res);
  res.type('image/gif').send(GIF_1PX);
});

trackingRouter.get('/t/c/:token', (req, res) => {
  const m = getMessageByToken(req.params.token);
  const url = typeof req.query.u === 'string' ? Buffer.from(req.query.u, 'base64url').toString('utf8') : '';
  const sig = typeof req.query.s === 'string' ? req.query.s : '';
  // Signature stops this endpoint being used as an open redirect.
  if (!m || !url || sig !== clickSignature(m.token, url) || !/^https?:\/\//i.test(url)) {
    throw new HttpError(400, 'invalid_link', 'This link is not valid.');
  }
  const now = Date.now();
  getDb().prepare('UPDATE messages SET clicked_at = COALESCE(clicked_at, ?) WHERE id = ?').run(now, m.id);
  recordEvent(m.id, 'click', url, now);
  void syncMessageStatus(m.id);
  noStore(res);
  res.redirect(302, url);
});

function unsubscribe(m: MessageRow | undefined, res: import('express').Response) {
  if (!m) throw new HttpError(404, 'not_found', 'Unsubscribe link not found.');
  const now = Date.now();
  if (m.recipient) addSuppression(m.user_id, m.recipient, 'unsubscribed', now);
  getDb().prepare('UPDATE messages SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE id = ?').run(now, m.id);
  recordEvent(m.id, 'unsubscribe', null, now);
  void syncMessageStatus(m.id);
  noStore(res);
  res
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<body style="font-family:system-ui;max-width:480px;margin:64px auto;padding:0 16px;color:#222">` +
        `<h1 style="font-size:20px">You're unsubscribed</h1>` +
        `<p>You won't receive further emails from this sender through Mail Merge.</p></body>`,
    );
}

// GET for the footer link; POST for RFC 8058 one-click (List-Unsubscribe-Post).
trackingRouter.get('/u/:token', (req, res) => unsubscribe(getMessageByToken(req.params.token), res));
trackingRouter.post('/u/:token', (req, res) => unsubscribe(getMessageByToken(req.params.token), res));
