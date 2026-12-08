'use client';

import { useEffect, useState } from 'react';
import { api, ApiError, type Me } from '@/lib/api';

interface Warmup {
  enabled: boolean;
  day: number;
  cap: number | null;
  startedAt: number | null;
  planLimit: number;
  schedule: { day: number; cap: number }[];
}

export default function WarmupPage() {
  const [data, setData] = useState<Warmup | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api<Warmup>('/warmup').then(setData).catch((err: ApiError) => setError(err.message));
  }
  useEffect(() => {
    load();
    api<Me>('/me').then(setMe).catch(() => {});
  }, []);

  async function toggle(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api('/warmup', { method: 'PUT', json: { enabled } });
      load();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const locked = me?.plan === 'free';
  const limitToday = data?.enabled && data.cap !== null ? Math.min(data.cap, data.planLimit) : data?.planLimit;

  return (
    <div className="page-stack">
      <h1>Warm-up</h1>
      <p className="muted">Ramp up sending gradually from a new or cold Gmail account to protect your sender reputation.</p>
      {error && <div className="alert">{error}</div>}

      <div className="glass-panel panel">
        <div className="row space">
          <div>
            <h2 style={{ margin: 0 }}>{data?.enabled ? 'Warm-up is on' : 'Warm-up is off'}</h2>
            <div className="muted small">
              {data?.enabled
                ? `Day ${data.day}. Today's cap is ${limitToday} emails.`
                : locked
                  ? 'Warm-up is part of the Professional plan.'
                  : `Off. Today's limit is ${limitToday ?? '—'} emails.`}
            </div>
          </div>
          {data && (
            data.enabled ? (
              <button className="ghost" disabled={busy} onClick={() => toggle(false)}>Turn off</button>
            ) : (
              <button disabled={busy || locked} onClick={() => toggle(true)} title={locked ? 'Professional plan' : undefined}>
                Start warm-up
              </button>
            )
          )}
        </div>
        {data?.enabled && (
          <div className="meter" style={{ marginTop: 16 }} aria-hidden>
            <div className="meter-fill" style={{ width: `${Math.min(100, (data.day / 14) * 100)}%` }} />
          </div>
        )}
      </div>

      <div className="glass-panel panel">
        <h2>Ramp schedule</h2>
        <p className="muted small">Each day’s cap grows from 20 emails toward your plan limit of {data?.planLimit ?? '—'}. Starting warm-up again restarts the ramp at day 1.</p>
        {data && (
          <table>
            <thead><tr><th>Day</th><th>Daily cap</th><th>Status</th></tr></thead>
            <tbody>
              {data.schedule.map((s) => (
                <tr key={s.day}>
                  <td>{s.day}</td>
                  <td>{s.cap}</td>
                  <td>
                    {data.enabled && s.day === data.day ? <span className="status">Today</span> : data.enabled && s.day < data.day ? <span className="muted small">Done</span> : <span className="muted small">Upcoming</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
