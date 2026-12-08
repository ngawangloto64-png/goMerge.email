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

const VERBS: Record<string, { label: string; icon: string }> = {
  sent: { label: 'Sent to', icon: '➤' },
  open: { label: 'Opened by', icon: '👁' },
  click: { label: 'Clicked a link by', icon: '🔗' },
  reply: { label: 'Reply from', icon: '↩' },
  bounce: { label: 'Bounced for', icon: '⚠' },
  unsubscribe: { label: 'Unsubscribed:', icon: '⦸' },
  failed: { label: 'Failed for', icon: '✕' },
};

const FILTERS = ['all', 'open', 'click', 'reply', 'bounce', 'unsubscribe', 'sent'] as const;

export default function ActivityPage() {
  const [items, setItems] = useState<EventRow[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    const load = () => {
      const params = new URLSearchParams({ limit: '60' });
      if (filter !== 'all') params.set('type', filter);
      api<{ items: EventRow[] }>(`/events?${params}`)
        .then((d) => {
          if (cancelled) return;
          setItems(d.items);
          setUpdated(Date.now());
          setError(null);
        })
        .catch((err: ApiError) => !cancelled && setError(err.message));
    };
    load();
    const t = setInterval(load, 10_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [filter]);

  return (
    <div className="page-stack">
      <div className="row space">
        <div>
          <h1>Activity</h1>
          <p className="muted" style={{ margin: 0 }}>
            <span className="live-dot" /> Live. Refreshes every 10 seconds{updated ? ` · updated ${formatDate(updated)}` : ''}.
          </p>
        </div>
      </div>
      {error && <div className="alert">{error}</div>}

      <div className="seg wrap">
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`seg-btn ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : VERBS[f]?.label.replace(/ (by|for|to|from|a link by|:)$/, '') ?? f}
          </button>
        ))}
      </div>

      <div className="glass-panel panel">
        {items === null ? (
          <p className="muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="muted">Nothing yet. Activity appears here as recipients open, click, reply or bounce.</p>
        ) : (
          <ul className="feed">
            {items.map((e) => {
              const v = VERBS[e.type] ?? { label: e.type, icon: '•' };
              return (
                <li key={e.id} className="feed-item">
                  <span className="feed-icon" aria-hidden>{v.icon}</span>
                  <div className="feed-body">
                    <div>
                      <b>{v.label}</b> {e.recipient ?? 'an address'}
                      {e.type === 'click' && e.url && <span className="muted small"> · {e.url}</span>}
                    </div>
                    <div className="muted small">
                      <Link href={`/app/campaigns/${e.campaign_id}`}>{e.campaign_name}</Link> · {formatDate(e.created_at)}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
