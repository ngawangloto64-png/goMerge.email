'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError, formatDate } from '@/lib/api';

interface EventRow {
  id: number;
  type: string;
  url: string | null;
  created_at: number;
  recipient: string | null;
  campaign_id: string;
  campaign_name: string;
}

const TYPES = ['', 'sent', 'open', 'click', 'reply', 'bounce', 'unsubscribe', 'failed'];

export default function EventsPage() {
  const [items, setItems] = useState<EventRow[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [type, setType] = useState('');
  const [campaign, setCampaign] = useState('');
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: { id: string; name: string }[] }>('/campaigns').then((d) => setCampaigns(d.items)).catch(() => {});
  }, []);

  function query(before?: number) {
    const params = new URLSearchParams({ limit: '50' });
    if (type) params.set('type', type);
    if (campaign) params.set('campaign', campaign);
    if (before) params.set('before', String(before));
    setLoading(true);
    api<{ items: EventRow[]; nextBefore: number | null }>(`/events?${params}`)
      .then((d) => {
        setItems((prev) => (before ? [...prev, ...d.items] : d.items));
        setNextBefore(d.nextBefore);
        setError(null);
      })
      .catch((err: ApiError) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    query();
  }, [type, campaign]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page-stack">
      <h1>Events</h1>
      <p className="muted">Every send, open, click, reply, bounce and unsubscribe, newest first.</p>
      {error && <div className="alert">{error}</div>}

      <div className="glass-panel panel row">
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type" style={{ maxWidth: 200 }}>
          {TYPES.map((t) => <option key={t} value={t}>{t ? t : 'All event types'}</option>)}
        </select>
        <select value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign" style={{ maxWidth: 280 }}>
          <option value="">All campaigns</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <div className="glass-panel panel" style={{ overflowX: 'auto' }}>
        {items.length === 0 && !loading ? (
          <p className="muted">No events match these filters.</p>
        ) : (
          <table>
            <thead>
              <tr><th>When</th><th>Type</th><th>Recipient</th><th className="hide-sm">Campaign</th><th className="hide-sm">Link</th></tr>
            </thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id}>
                  <td>{formatDate(e.created_at)}</td>
                  <td><span className="status">{e.type}</span></td>
                  <td>{e.recipient ?? '—'}</td>
                  <td className="hide-sm"><Link href={`/app/campaigns/${e.campaign_id}`}>{e.campaign_name}</Link></td>
                  <td className="hide-sm" style={{ wordBreak: 'break-all' }}>{e.url ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {nextBefore && (
          <div style={{ marginTop: 12 }}>
            <button className="ghost" disabled={loading} onClick={() => query(nextBefore)}>
              {loading ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
