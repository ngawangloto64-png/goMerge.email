'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';

interface Health {
  windowDays: number;
  sent: number;
  bounced: number;
  failed: number;
  unsubscribes: number;
  bounceRate: number;
  unsubRate: number;
  targets: { bounceRate: number; complaintRate: number };
  status: 'good' | 'watch' | 'risk' | 'no-data';
}

interface Audit {
  score: number;
  checks: { id: string; level: 'pass' | 'warn' | 'fail'; message: string }[];
}

const STATUS_TEXT: Record<Health['status'], string> = {
  good: 'Healthy',
  watch: 'Watch',
  risk: 'At risk',
  'no-data': 'No data yet',
};

export default function DeliverabilityPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [subject, setSubject] = useState('Quick question, {{First name}}');
  const [body, setBody] = useState('<p>Hi {{First name}},</p>\n<p>Would you be open to a quick call next week?</p>');
  const [audit, setAudit] = useState<Audit | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Health>('/deliverability').then(setHealth).catch((err: ApiError) => setError(err.message));
  }, []);

  async function runAudit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setAudit(await api<Audit>('/deliverability/audit', { method: 'POST', json: { subject, bodyHtml: body } }));
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  return (
    <div className="page-stack">
      <h1>Deliverability</h1>
      <p className="muted">Sender health and a pre-send check for your drafts.</p>
      {error && <div className="alert">{error}</div>}

      <div className="glass-panel panel">
        <div className="row space">
          <h2 style={{ margin: 0 }}>Sender health</h2>
          {health && <span className={`health health-${health.status}`}>{STATUS_TEXT[health.status]}</span>}
        </div>
        <p className="muted small">Last {health?.windowDays ?? 30} days. Targets from the BRD: bounces under 2%, complaints under 0.1%.</p>
        {!health ? (
          <p className="muted">Loading…</p>
        ) : (
          <div className="stats">
            <div className="stat"><span className="muted small">Sent</span><b>{health.sent}</b></div>
            <div className="stat"><span className="muted small">Bounce rate</span><b>{(health.bounceRate * 100).toFixed(1)}%</b><span className="muted small">target &lt; 2%</span></div>
            <div className="stat"><span className="muted small">Unsubscribed</span><b>{health.unsubscribes}</b><span className="muted small">{(health.unsubRate * 100).toFixed(1)}% of sent</span></div>
            <div className="stat"><span className="muted small">Failed sends</span><b>{health.failed}</b></div>
            <div className="stat"><span className="muted small">Spam complaints</span><b>—</b><span className="muted small">not tracked yet</span></div>
          </div>
        )}
        <div className="row" style={{ marginTop: 14 }}>
          <Link className="button ghost" href="/app/warmup">Set up warm-up</Link>
        </div>
      </div>

      <form className="glass-panel panel" onSubmit={runAudit}>
        <h2>Check a draft before you send</h2>
        <p className="muted small">Paste a subject and body to see spam risks and fixes. An unsubscribe link is added to every email automatically.</p>
        <label htmlFor="ad-subj">Subject</label>
        <input id="ad-subj" type="text" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <label htmlFor="ad-body">Body (HTML)</label>
        <textarea id="ad-body" value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 160 }} />
        <div className="row" style={{ marginTop: 12 }}>
          <button type="submit">Run check</button>
        </div>

        {audit && (
          <div className="audit">
            <div className="audit-score">
              <span className="score-num">{audit.score}</span>
              <span className="muted small">/ 100</span>
            </div>
            <ul className="audit-list">
              {audit.checks.map((c) => (
                <li key={c.id} className={`audit-item audit-${c.level}`}>
                  <span className="audit-mark" aria-hidden>{c.level === 'pass' ? '✓' : c.level === 'warn' ? '!' : '✕'}</span>
                  <span>{c.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </div>
  );
}
