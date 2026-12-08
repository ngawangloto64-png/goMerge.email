'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';

interface Analytics {
  days: number;
  totals: { total: number; sent: number; opened: number; clicked: number; replied: number; bounced: number; unsubscribed: number };
  rates: { open: number; click: number; reply: number; bounce: number };
  series: { day: string; sent: number; opened: number; clicked: number; replied: number }[];
  topLinks: { url: string; clicks: number }[];
  campaigns: { id: string; name: string; status: string; total: number; sent: number; opened: number; clicked: number; replied: number }[];
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export default function AnalyticsPage() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    api<Analytics>(`/analytics?days=${days}`)
      .then(setData)
      .catch((err: ApiError) => setError(err.message));
  }, [days]);

  const max = data ? Math.max(1, ...data.series.map((s) => Math.max(s.sent, s.opened, s.replied))) : 1;

  return (
    <div className="page-stack">
      <div className="row space">
        <div>
          <h1>Analytics</h1>
          <p className="muted" style={{ margin: 0 }}>Sends and engagement across all your campaigns.</p>
        </div>
        <div className="seg">
          {([7, 30, 90] as const).map((d) => (
            <button key={d} type="button" className={`seg-btn ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      </div>
      {error && <div className="alert">{error}</div>}
      {!data ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <div className="stats">
            <div className="stat"><span className="muted small">Sent</span><b>{data.totals.sent}</b></div>
            <div className="stat"><span className="muted small">Open rate*</span><b>{pct(data.rates.open)}</b></div>
            <div className="stat"><span className="muted small">Click rate</span><b>{pct(data.rates.click)}</b></div>
            <div className="stat"><span className="muted small">Reply rate</span><b>{pct(data.rates.reply)}</b></div>
            <div className="stat"><span className="muted small">Bounce rate</span><b>{pct(data.rates.bounce)}</b></div>
            <div className="stat"><span className="muted small">Unsubscribed</span><b>{data.totals.unsubscribed}</b></div>
          </div>
          <p className="muted small" style={{ marginTop: -8 }}>*Open rate is an estimate. Mail privacy features can inflate it.</p>

          <div className="glass-panel panel">
            <div className="row space">
              <h2 style={{ margin: 0 }}>Daily activity</h2>
              <div className="legend">
                <span><i className="dot d-sent" /> Sent</span>
                <span><i className="dot d-open" /> Opened</span>
                <span><i className="dot d-reply" /> Replied</span>
              </div>
            </div>
            <div className="chart" role="img" aria-label="Daily sent, opened and replied counts">
              {data.series.map((s) => (
                <div className="bar-col" key={s.day} title={`${s.day}: ${s.sent} sent, ${s.opened} opened, ${s.replied} replied`}>
                  <div className="bars">
                    <span className="bar b-sent" style={{ height: `${(s.sent / max) * 100}%` }} />
                    <span className="bar b-open" style={{ height: `${(s.opened / max) * 100}%` }} />
                    <span className="bar b-reply" style={{ height: `${(s.replied / max) * 100}%` }} />
                  </div>
                  <span className="bar-label">{data.days <= 7 || s.day.endsWith('01') || s.day.endsWith('15') ? s.day.slice(5) : ''}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid-2">
            <div className="glass-panel panel">
              <h2>Top links</h2>
              {data.topLinks.length === 0 ? (
                <p className="muted">No clicks yet. Turn on click tracking in a campaign to see links here.</p>
              ) : (
                <table>
                  <thead><tr><th>Link</th><th>Clicks</th></tr></thead>
                  <tbody>
                    {data.topLinks.map((l) => (
                      <tr key={l.url}><td style={{ wordBreak: 'break-all' }}>{l.url}</td><td>{l.clicks}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="glass-panel panel">
              <h2>Campaigns</h2>
              {data.campaigns.length === 0 ? (
                <p className="muted">No campaigns in this period.</p>
              ) : (
                <table>
                  <thead><tr><th>Campaign</th><th>Sent</th><th>Replied</th></tr></thead>
                  <tbody>
                    {data.campaigns.map((c) => (
                      <tr key={c.id}>
                        <td><Link href={`/app/campaigns/${c.id}`}>{c.name}</Link></td>
                        <td>{c.sent}/{c.total}</td>
                        <td>{c.replied}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
