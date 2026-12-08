import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

process.env.SESSION_SECRET = 'test-session-secret';
process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.GOOGLE_CLIENT_ID = 'id';
process.env.GOOGLE_CLIENT_SECRET = 'secret';
process.env.GOOGLE_REDIRECT_URI = 'http://localhost/cb';
process.env.PUBLIC_BASE_URL = 'https://app.test';

const { setDbForTests, getDb } = await import('../src/db.js');
const { setGoogleDeps } = await import('../src/services/deps.js');
const { createCampaign } = await import('../src/services/campaigns.js');
const { workerTick, nextUtcMidnight } = await import('../src/services/sender.js');
const { addSuppression } = await import('../src/repo.js');
type UserRow = import('../src/repo.js').UserRow;

const SHEET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const DAY = 86_400_000;

/** Fake Google: a sheet held in memory, a Gmail send log, and injectable failures. */
function fakeGoogle(headers: string[], rows: string[][]) {
  const grid: string[][] = [headers, ...rows];
  const sent: { raw: string }[] = [];
  const failures: unknown[] = [];
  const sheets = {
    spreadsheets: {
      values: {
        batchUpdate: async (args: { requestBody: { data: { range: string; values: string[][] }[] } }) => {
          for (const d of args.requestBody.data) {
            const m = d.range.match(/!([A-Z]+)(\d+)$/);
            if (!m) continue;
            const r = Number(m[2]) - 1;
            grid[r] ??= [];
            grid[r][m[1].charCodeAt(0) - 65] = d.values[0][0];
          }
          return { data: {} };
        },
        get: async () => ({ data: { values: grid } }),
        update: async (args: { range: string; requestBody: { values: string[][] } }) => {
          const m = args.range.match(/!([A-Z]+)(\d+)$/);
          if (m) {
            const col = m[1].charCodeAt(0) - 65;
            const r = Number(m[2]) - 1;
            grid[r] ??= [];
            grid[r][col] = args.requestBody.values[0][0];
          }
          return { data: {} };
        },
      },
    },
  };
  const gmail = {
    users: {
      messages: {
        send: async (args: { requestBody: { raw: string } }) => {
          const next = failures.shift();
          if (next) throw next;
          sent.push({ raw: args.requestBody.raw });
          return { data: { id: `g${sent.length}`, threadId: `t${sent.length}` } };
        },
      },
    },
  };
  return { sheets, gmail, sent, failures, grid };
}

/** Returns headers plus the decoded HTML body of a raw Gmail message. */
function decode(raw: string) {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const [head, body] = text.split('\r\n\r\n');
  return `${head}\r\n\r\n${Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8')}`;
}

function makeUser(plan: 'free' | 'personal' | 'professional' = 'free', isWorkspace = 0): UserRow {
  const db = getDb();
  const id = `u-${Math.random().toString(36).slice(2)}`;
  db.prepare(
    `INSERT INTO users (id, google_sub, email, name, is_workspace, plan, refresh_token_enc, created_at)
     VALUES (?, ?, 'owner@example.com', 'Owner', ?, ?, 'fake', ?)`,
  ).run(id, `sub-${id}`, isWorkspace, plan, Date.now());
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;
}

const input = (over: Partial<Parameters<typeof createCampaign>[1]> = {}) => ({
  name: 'Test',
  sheet: SHEET,
  tab: 'Sheet1',
  subject: 'Hi {{First name}}',
  bodyHtml: '<p>Hello {{First name}}</p><a href="https://example.com/x">link</a>',
  delaySeconds: 30,
  jitter: false,
  trackClicks: false,
  ...over,
});

beforeEach(() => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  setDbForTests(db);
});

test('sends one message per valid, unique, unsuppressed recipient and writes status back', async () => {
  const user = makeUser('free');
  const fake = fakeGoogle(['First name', 'Email'], [
    ['Ana', 'ana@example.com'],
    ['Bo', 'not-an-email'],
    ['Cy', 'cy@example.com'],
    ['Dup', 'ANA@example.com'],
    ['Sup', 'sup@example.com'],
  ]);
  addSuppression(user.id, 'sup@example.com', 'unsubscribed', Date.now());
  setGoogleDeps({ clientsFor: () => fake as never });

  const { report, id } = await createCampaign(user, input(), Date.now());
  assert.deepEqual(
    { willSend: report.willSend, invalid: report.invalidEmail, dup: report.duplicates, sup: report.suppressed },
    { willSend: 2, invalid: 1, dup: 1, sup: 1 },
  );

  const t0 = Date.now();
  for (let i = 0; i < 3; i++) await workerTick(t0 + i * 60_000);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(fake.sent.length, 2);
  const first = decode(fake.sent[0].raw);
  assert.match(first, /^To: ana@example\.com/m);
  assert.match(first, /Hello Ana/);
  assert.match(first, /Unsubscribe/);
  assert.match(first, /Sent with/); // free plan branding
  assert.doesNotMatch(first, /href="https:\/\/app\.test\/t\/c\//); // no click tracking on free
  const status = getDb().prepare('SELECT status FROM campaigns WHERE id = ?').get(id) as { status: string };
  assert.equal(status.status, 'completed');
  assert.ok(fake.grid.some((r) => r[2] === 'Sent'));
  assert.ok(fake.grid.some((r) => r[2] === 'Skipped: invalid_email'));
});

test('personal plan removes branding and rewrites links for click tracking', async () => {
  const user = makeUser('personal');
  const fake = fakeGoogle(['First name', 'Email'], [['Ana', 'ana@example.com']]);
  setGoogleDeps({ clientsFor: () => fake as never });
  await createCampaign(user, input({ trackClicks: true }), Date.now());
  await workerTick(Date.now());
  await new Promise((r) => setTimeout(r, 20));
  const body = decode(fake.sent[0].raw);
  assert.doesNotMatch(body, /Sent with/);
  assert.match(body, /https:\/\/app\.test\/t\/c\//);
});

test('free plan stops at the daily cap and resumes after UTC midnight', async () => {
  const user = makeUser('free');
  const rows = Array.from({ length: 60 }, (_, i) => [`N${i}`, `user${i}@example.com`]);
  const fake = fakeGoogle(['First name', 'Email'], rows);
  setGoogleDeps({ clientsFor: () => fake as never });
  const { id } = await createCampaign(user, input({ delaySeconds: 30 }), Date.now());

  const now = Date.UTC(2026, 10, 6, 12, 0, 0);
  // Each step sends one message and schedules the next 30s later; run enough ticks to hit the cap.
  for (let i = 0; i < 80; i++) await workerTick(now + i * 31_000);
  await new Promise((r) => setTimeout(r, 50));
  // Force the due time forward so the worker re-checks the quota.
  const campaign = getDb().prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as { next_send_at: number; note: string };
  assert.equal(fake.sent.length, 50);
  assert.match(campaign.note, /Daily limit of 50/);
  assert.equal(campaign.next_send_at, nextUtcMidnight(now));

  await workerTick(nextUtcMidnight(now) + 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(fake.sent.length, 51);
});

test('a Gmail quota error leaves the message pending so it is never double-sent', async () => {
  const user = makeUser('personal');
  const fake = fakeGoogle(['First name', 'Email'], [['Ana', 'ana@example.com']]);
  fake.failures.push({ code: 429, message: 'Rate Limit Exceeded' });
  setGoogleDeps({ clientsFor: () => fake as never });
  const { id } = await createCampaign(user, input(), Date.now());
  const now = Date.now();
  await workerTick(now);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.sent.length, 0);
  const m = getDb().prepare('SELECT status FROM messages WHERE campaign_id = ?').get(id) as { status: string };
  assert.equal(m.status, 'pending');
  // Retry after the one-hour backoff: exactly one send.
  await workerTick(now + 61 * 60_000);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.sent.length, 1);
});

test('an unknown error marks the row failed instead of retrying (no duplicate risk)', async () => {
  const user = makeUser('personal');
  const fake = fakeGoogle(['First name', 'Email'], [['Ana', 'ana@example.com']]);
  fake.failures.push(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
  setGoogleDeps({ clientsFor: () => fake as never });
  const { id } = await createCampaign(user, input(), Date.now());
  await workerTick(Date.now());
  await new Promise((r) => setTimeout(r, 20));
  await workerTick(Date.now() + 10 * 60_000);
  await new Promise((r) => setTimeout(r, 20));
  const m = getDb().prepare('SELECT status, error FROM messages WHERE campaign_id = ?').get(id) as { status: string; error: string };
  assert.equal(m.status, 'failed');
  assert.match(m.error, /socket hang up/);
  assert.equal(fake.sent.length, 0);
});

test('recipients who unsubscribe after a campaign starts are skipped at send time', async () => {
  const user = makeUser('personal');
  const fake = fakeGoogle(['First name', 'Email'], [['Ana', 'ana@example.com'], ['Bo', 'bo@example.com']]);
  setGoogleDeps({ clientsFor: () => fake as never });
  const { id } = await createCampaign(user, input(), Date.now());
  addSuppression(user.id, 'bo@example.com', 'unsubscribed', Date.now());
  await workerTick(Date.now());
  await workerTick(Date.now() + 60_000);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.sent.length, 1);
  const skipped = getDb().prepare("SELECT skip_reason FROM messages WHERE campaign_id = ? AND status = 'skipped'").get(id) as { skip_reason: string };
  assert.equal(skipped.skip_reason, 'suppressed');
});

test('free plan cannot schedule or track clicks', async () => {
  const user = makeUser('free');
  const fake = fakeGoogle(['First name', 'Email'], [['Ana', 'ana@example.com']]);
  setGoogleDeps({ clientsFor: () => fake as never });
  await assert.rejects(createCampaign(user, input({ trackClicks: true }), Date.now()), { code: 'plan_required' });
  await assert.rejects(createCampaign(user, input({ scheduledAt: Date.now() + DAY }), Date.now()), { code: 'plan_required' });
});

test('unknown merge tags block campaign creation with the offending names', async () => {
  const user = makeUser('free');
  const fake = fakeGoogle(['First name', 'Email'], [['Ana', 'ana@example.com']]);
  setGoogleDeps({ clientsFor: () => fake as never });
  await assert.rejects(createCampaign(user, input({ subject: 'Hi {{Surname}}' }), Date.now()), { code: 'unknown_merge_tags' });
});
