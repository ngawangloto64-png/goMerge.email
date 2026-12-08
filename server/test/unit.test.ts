import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

process.env.SESSION_SECRET ??= 'test-session-secret';
process.env.ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
process.env.GOOGLE_CLIENT_ID ??= 'id';
process.env.GOOGLE_CLIENT_SECRET ??= 'secret';
process.env.GOOGLE_REDIRECT_URI ??= 'http://localhost/cb';

const { renderTemplate, findUnknownTags, escapeHtml, rewriteLinks } = await import('../src/render.js');
const { buildRawEmail } = await import('../src/mime.js');
const { effectiveDailyLimit } = await import('../src/plans.js');
const { encrypt, decrypt, sign, unsign } = await import('../src/crypto.js');
const { parseSheetId, columnLetter } = await import('../src/services/sheets.js');
const { classifyError, nextDelayMs } = await import('../src/services/sender.js');
const { statusLabel } = await import('../src/services/status.js');

test('merge tags are case-insensitive and HTML-escaped', () => {
  const row = { 'First name': 'Ana <script>', Company: 'Acme & Co' };
  assert.equal(renderTemplate('Hi {{first name}} at {{ Company }}', row, true), 'Hi Ana &lt;script&gt; at Acme &amp; Co');
  assert.equal(renderTemplate('Hi {{First name}}', row, false), 'Hi Ana <script>');
  assert.equal(renderTemplate('Hi {{Missing}}!', row, true), 'Hi !');
});

test('unknown merge tags are reported before sending', () => {
  const unknown = findUnknownTags(['Hi {{First name}}', '{{Nope}} {{company}}'], ['First name', 'Company']);
  assert.deepEqual(unknown, ['Nope']);
});

test('escapeHtml covers the dangerous characters', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('links are rewritten only for http(s) hrefs', () => {
  const out = rewriteLinks('<a href="https://x.test/a">a</a> <a href="mailto:a@b.c">m</a>', (u) => `T(${u})`);
  assert.equal(out, '<a href="T(https://x.test/a)">a</a> <a href="mailto:a@b.c">m</a>');
});

test('raw MIME carries bcc/cc, encoded subject and List-Unsubscribe', () => {
  const raw = buildRawEmail({
    to: 'a@example.com',
    cc: ['c@example.com'],
    bcc: ['b@example.com'],
    subject: 'Café\r\nBcc: evil@example.com',
    html: '<p>hi</p>',
    listUnsubscribeUrl: 'https://x.test/u/tok',
  });
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  assert.match(text, /^To: a@example\.com/m);
  assert.match(text, /^Cc: c@example\.com/m);
  assert.match(text, /^Bcc: b@example\.com/m);
  assert.match(text, /^Subject: =\?UTF-8\?B\?/m);
  assert.doesNotMatch(text, /^Bcc: evil@/m);
  assert.match(text, /^List-Unsubscribe: <https:\/\/x\.test\/u\/tok>/m);
});

test('daily send limit is capped by Gmail quota for consumer accounts', () => {
  assert.equal(effectiveDailyLimit('professional', false), 500);
  assert.equal(effectiveDailyLimit('professional', true), 1500);
  assert.equal(effectiveDailyLimit('personal', true), 250);
  assert.equal(effectiveDailyLimit('free', false), 50);
});

test('refresh tokens round-trip through AES-GCM and tampering is detected', () => {
  const enc = encrypt('refresh-123');
  assert.equal(decrypt(enc), 'refresh-123');
  assert.throws(() => decrypt(enc.slice(0, -2) + 'AA'));
});

test('signed cookies reject tampering', () => {
  const s = sign('user-1');
  assert.equal(unsign(s), 'user-1');
  assert.equal(unsign(s.replace('user-1', 'user-2')), null);
});

test('sheet links and bare IDs parse; column letters are correct', () => {
  const id = 'abcdefghijklmnopqrstuvwxyz0123456789';
  assert.equal(parseSheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), id);
  assert.equal(parseSheetId(id), id);
  assert.throws(() => parseSheetId('not a sheet'));
  assert.equal(columnLetter(0), 'A');
  assert.equal(columnLetter(25), 'Z');
  assert.equal(columnLetter(26), 'AA');
});

test('errors are classified so only safe failures are retried', () => {
  assert.equal(classifyError({ code: 429, message: 'Rate Limit Exceeded' }), 'quota');
  assert.equal(classifyError({ code: 401, message: 'invalid_grant' }), 'auth');
  assert.equal(classifyError({ code: 500, message: 'backend error' }), 'permanent');
});

test('jitter only applies where the plan allows it', () => {
  const base = { delay_seconds: 60, jitter: 1 };
  for (let i = 0; i < 20; i++) {
    const d = nextDelayMs(base, 'personal');
    assert.ok(d >= 60_000 && d <= 90_000);
  }
  assert.equal(nextDelayMs(base, 'free'), 60_000);
});

test('status labels follow priority: replied beats clicked beats opened', () => {
  const base = { status: 'sent', skip_reason: null, error: null, sent_at: 1, opened_at: 2, clicked_at: 3, replied_at: 4, bounced_at: null, unsubscribed_at: null } as never;
  assert.equal(statusLabel(base), 'Replied');
  assert.equal(statusLabel({ ...(base as object), replied_at: null } as never), 'Clicked');
  assert.equal(statusLabel({ ...(base as object), replied_at: null, clicked_at: null } as never), 'Opened');
  assert.equal(statusLabel({ ...(base as object), opened_at: null, clicked_at: null, replied_at: null } as never), 'Sent');
});

const { warmupState, effectiveSendLimit } = await import('../src/services/limits.js');
const { auditDraft } = await import('../src/services/audit.js');

test('warm-up ramps the cap from 20 and is capped by the plan limit', () => {
  const start = Date.UTC(2026, 10, 1);
  assert.equal(warmupState(null, start).enabled, false);
  assert.equal(warmupState(start, start).cap, 20);
  assert.equal(warmupState(start, start + 86_400_000).cap, 28);
  const limit = effectiveSendLimit({ plan: 'free', is_workspace: 0, warmup_started_at: start }, start + 30 * 86_400_000);
  assert.equal(limit, 50); // free plan limit wins once the ramp has passed it
  assert.equal(effectiveSendLimit({ plan: 'professional', is_workspace: 0, warmup_started_at: null }, start), 500);
});

test('audit flags spam phrases, shouting and very short bodies', () => {
  const bad = auditDraft('FREE MONEY NOW!!!', '<p>Click here</p>');
  const ids = Object.fromEntries(bad.checks.map((c) => [c.id, c.level]));
  assert.equal(ids['subject-caps'], 'warn');
  assert.equal(ids['subject-bang'], 'warn');
  assert.equal(ids['spam-words'], 'warn');
  assert.equal(ids['body-short'], 'fail');
  assert.ok(bad.score < 60);
  const good = auditDraft('Quick question, {{First name}}', '<p>Hi {{First name}}, I noticed your team is growing. Would a 15 minute call next week work for you? Happy to share what we have seen work for similar companies.</p>');
  assert.equal(good.checks.some((c) => c.level === 'fail'), false);
  assert.equal(good.score, 100);
});
