'use client';

import { useEffect, useState } from 'react';
import { api, ApiError, formatDate, type Me } from '@/lib/api';

interface Suppression {
  email: string;
  reason: string;
  created_at: number;
}

const SPEEDS = [
  { id: 'fast', title: 'As fast as possible', hint: 'Send as fast as Gmail allows (30s between emails).', delaySeconds: 30, randomDelay: false, paid: false },
  { id: 'spaced', title: 'Delay between emails', hint: 'Space emails out to protect deliverability (60s).', delaySeconds: 60, randomDelay: false, paid: false },
  { id: 'random', title: 'Random delay', hint: 'A random pause between each email, the most natural-looking pattern.', delaySeconds: 60, randomDelay: true, paid: true },
] as const;

function currentSpeed(me: Me): string {
  if (me.preferences.randomDelay) return 'random';
  return me.preferences.delaySeconds <= 30 ? 'fast' : 'spaced';
}

const PLANS = [
  { id: 'free', name: 'Free', price: '$0', limit: '50 emails/day' },
  { id: 'personal', name: 'Personal', price: '$4.99/mo', limit: '250 emails/day' },
  { id: 'professional', name: 'Professional', price: '$7.49/mo', limit: '1,500 emails/day' },
] as const;

export default function SettingsPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [suppressions, setSuppressions] = useState<Suppression[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    api<Me>('/me').then(setMe);
    api<{ items: Suppression[] }>('/suppressions').then((d) => setSuppressions(d.items));
  }
  useEffect(refresh, []);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(ok);
      refresh();
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  async function setSpeed(speed: (typeof SPEEDS)[number]) {
    await run(
      () => api('/me/preferences', { method: 'PATCH', json: { delaySeconds: speed.delaySeconds, randomDelay: speed.randomDelay } }),
      `Sending speed set to “${speed.title}”. New campaigns will use it.`,
    );
  }

  if (!me) return <p className="muted">Loading…</p>;
  const speed = currentSpeed(me);

  return (
    <div className="settings">
      <h1>Settings</h1>
      {message && <div className="banner">{message}</div>}
      {error && <div className="alert">{error}</div>}

      <section className="glass-panel settings-section">
        <h2>Sending speed</h2>
        <p className="muted small">Deliverability: how fast your campaigns send. Applies to new campaigns.</p>
        <div className="option-list" role="radiogroup" aria-label="Sending speed">
          {SPEEDS.map((s) => {
            const locked = s.paid && !me.limits.jitterDelay;
            return (
              <label key={s.id} className={`option ${locked ? 'locked' : ''}`}>
                <span className="option-text">
                  <span className="option-title">
                    {s.title} {locked && <span className="plan-tag">Personal</span>}
                  </span>
                  <span className="muted small">{s.hint}</span>
                </span>
                <input
                  type="radio"
                  name="speed"
                  className="radio"
                  checked={speed === s.id}
                  disabled={locked}
                  onChange={() => setSpeed(s)}
                />
              </label>
            );
          })}
        </div>
      </section>

      <section className="glass-panel settings-section">
        <h2>Plan & billing</h2>
        <p className="muted small">
          You're on <b>{me.planLabel}</b>: {me.limits.dailyLimit} emails per day
          {me.isWorkspace ? ' (Google Workspace account)' : ' (consumer Gmail caps this at 500/day)'}.
          {me.planEndsAt && me.plan !== 'free' && (
            <> {me.cancelAtPeriodEnd ? 'Access ends' : 'Renews'} {formatDate(me.planEndsAt)}.</>
          )}
        </p>
        <div className="plan-grid">
          {PLANS.map((p) => (
            <div className="plan-card" key={p.id}>
              <div className="option-title">{p.name}</div>
              <div className="price">{p.price}</div>
              <div className="muted small">{p.limit}</div>
              <button
                disabled={me.plan === p.id}
                onClick={() => run(() => api('/billing/checkout', { method: 'POST', json: { plan: p.id } }), `Switched to ${p.name}.`)}
              >
                {me.plan === p.id ? 'Current plan' : p.id === 'free' ? 'Switch to Free' : `Choose ${p.name}`}
              </button>
            </div>
          ))}
        </div>
        <p className="muted small">Payments are not connected yet. Checkout returns an error until a payment provider is configured.</p>
        {me.plan !== 'free' && (
          <div className="row" style={{ marginTop: 12 }}>
            {me.cancelAtPeriodEnd ? (
              <button className="ghost" onClick={() => run(() => api('/billing/resume', { method: 'POST' }), 'Cancellation undone.')}>
                Keep my plan
              </button>
            ) : (
              <button className="ghost" onClick={() => run(() => api('/billing/cancel', { method: 'POST' }), 'Cancelled. Access continues until the period ends.')}>
                Cancel subscription
              </button>
            )}
          </div>
        )}
      </section>

      <section className="glass-panel settings-section">
        <h2>Unsubscribed and bounced</h2>
        <p className="muted small">These addresses are skipped in every future campaign.</p>
        {suppressions.length === 0 ? (
          <p className="muted">Nobody yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead><tr><th>Email</th><th>Reason</th><th>Date</th></tr></thead>
              <tbody>
                {suppressions.map((s) => (
                  <tr key={s.email}><td>{s.email}</td><td>{s.reason}</td><td>{formatDate(s.created_at)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <h3 className="group-title">Coming soon</h3>
      <div className="soon-grid">
        <SoonRow title="Push notifications" hint="Browser alerts about your campaigns and account." plan="Personal" brd="FR-045" />
        <SoonRow title="Send as" hint="Send campaigns from an alias or shared address you've set up in Gmail." plan="Personal" brd="not in the BRD yet" />
        <SoonRow title="AI agents" hint="Connect Claude, ChatGPT or Cursor to draft templates and send campaigns." plan="Professional" brd="FR-072" />
        <SoonRow title="API keys" hint="Call the Mail Merge API from your own code." plan="Professional" brd="FR-070" />
        <SoonRow title="Webhooks" hint="Signed HTTP POSTs when campaigns finish or recipients reply, click or bounce." plan="Professional" brd="FR-071" />
      </div>

      <section className="glass-panel settings-section danger-zone">
        <h2>Delete account</h2>
        <p className="muted small">
          Removes your campaigns, templates, suppression list and stored Google access. Your Google Sheets are not touched.
        </p>
        <button
          className="danger"
          onClick={async () => {
            if (!confirm('Delete your account and all Mail Merge data? This cannot be undone.')) return;
            await api('/me', { method: 'DELETE' });
            window.location.href = '/';
          }}
        >
          Delete my account
        </button>
      </section>
    </div>
  );
}

function SoonRow({ title, hint, plan, brd }: { title: string; hint: string; plan: string; brd: string }) {
  return (
    <div className="glass-panel soon-row">
      <div className="row space">
        <span className="option-title">{title}</span>
        <span className="plan-tag">{plan}</span>
      </div>
      <p className="muted small" style={{ margin: '6px 0 0' }}>{hint}</p>
      <div className="muted small" style={{ marginTop: 6 }}>Planned: {brd}</div>
    </div>
  );
}
