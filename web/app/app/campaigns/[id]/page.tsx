'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useState } from 'react';
import { api, ApiError, formatDate, type CampaignSummary, type Stats } from '@/lib/api';

interface MessageRow {
  row_number: number;
  recipient: string | null;
  status: string;
  skip_reason: string | null;
  error: string | null;
  sent_at: number | null;
  opened_at: number | null;
  open_count: number;
  clicked_at: number | null;
  replied_at: number | null;
  bounced_at: number | null;
  unsubscribed_at: number | null;
}

interface Detail {
  campaign: CampaignSummary;
  stats: Stats;
  messages: MessageRow[];
}

function messageLabel(m: MessageRow): string {
  if (m.status === 'skipped') return `skipped (${m.skip_reason})`;
  if (m.unsubscribed_at) return 'unsubscribed';
  if (m.bounced_at) return 'bounced';
  if (m.replied_at) return 'replied';
  if (m.clicked_at) return 'clicked';
  if (m.opened_at) return 'opened';
  if (m.sent_at) return 'sent';
  return m.status;
}

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<Detail>(`/campaigns/${id}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err: ApiError) => setError(err.message));
  }, [id]);

  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  async function act(action: 'pause' | 'resume' | 'cancel') {
    if (action === 'cancel' && !confirm('Cancel this campaign? Unsent recipients will be skipped.')) return;
    setBusy(true);
    try {
      await api(`/campaigns/${id}/${action}`, { method: 'POST' });
      load();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p className="muted">{error ?? 'Loading…'}</p>;
  const { campaign: c, stats: s, messages } = data;
  const canPause = c.status === 'running' || c.status === 'scheduled';
  const canResume = c.status === 'paused';
  const canCancel = c.status !== 'completed' && c.status !== 'cancelled';

  return (
    <>
      <Link href="/app" className="muted small">← Campaigns</Link>
      <div className="row space" style={{ margin: '8px 0 16px' }}>
        <div>
          <h1>{c.name}</h1>
          <span className="status">{c.status}</span>
          {c.scheduled_at && c.status === 'scheduled' && <span className="muted small"> · starts {formatDate(c.scheduled_at)}</span>}
        </div>
        <div className="row">
          {canPause && <button className="ghost" disabled={busy} onClick={() => act('pause')}>Pause</button>}
          {canResume && <button disabled={busy} onClick={() => act('resume')}>Resume</button>}
          {canCancel && <button className="danger" disabled={busy} onClick={() => act('cancel')}>Cancel</button>}
        </div>
      </div>
      {c.note && <div className="banner">{c.note}</div>}
      {error && <div className="alert">{error}</div>}

      <div className="stats" style={{ marginBottom: 16 }}>
        <Stat label="Recipients" value={s.total} />
        <Stat label="Sent" value={s.sent} />
        <Stat label="Opened*" value={s.opened} />
        <Stat label="Clicked" value={s.clicked} />
        <Stat label="Replied" value={s.replied} />
        <Stat label="Bounced" value={s.bounced} />
        <Stat label="Unsubscribed" value={s.unsubscribed} />
        <Stat label="Skipped" value={s.skipped} />
        <Stat label="Failed" value={s.failed} />
      </div>
      <p className="muted small">*Open counts are estimates: Apple Mail Privacy Protection and image blocking can inflate them.</p>

      <div className="card" style={{ overflowX: 'auto' }}>
        <h2>Recipients</h2>
        <table>
          <thead>
            <tr>
              <th>Row</th>
              <th>Email</th>
              <th>Status</th>
              <th className="hide-sm">Sent</th>
              <th className="hide-sm">Opens</th>
            </tr>
          </thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.row_number}>
                <td>{m.row_number}</td>
                <td>{m.recipient ?? '—'}</td>
                <td>
                  {messageLabel(m)}
                  {m.error && <div className="muted small">{m.error}</div>}
                </td>
                <td className="hide-sm">{formatDate(m.sent_at)}</td>
                <td className="hide-sm">{m.open_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <b>{value ?? 0}</b>
    </div>
  );
}
