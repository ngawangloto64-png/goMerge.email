'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, formatDate, type CampaignSummary, type Me } from '@/lib/api';

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<CampaignSummary[] | null>(null);
  const [historyDays, setHistoryDays] = useState<number | null>(null);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    api<{ items: CampaignSummary[]; historyDays: number | null }>('/campaigns').then((d) => {
      setCampaigns(d.items);
      setHistoryDays(d.historyDays);
    });
    api<Me>('/me').then(setMe);
  }, []);

  return (
    <>
      <div className="row space" style={{ marginBottom: 16 }}>
        <div>
          <h1>Campaigns</h1>
          {historyDays && <div className="muted small">Your {me?.planLabel ?? 'Free'} plan keeps {historyDays} days of history.</div>}
        </div>
        <Link className="button" href="/app/campaigns/new">New campaign</Link>
      </div>
      <div className="card" style={{ overflowX: 'auto' }}>
        {campaigns === null ? (
          <p className="muted">Loading…</p>
        ) : campaigns.length === 0 ? (
          <p className="muted">No campaigns yet. Create one from a Google Sheet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Sent</th>
                <th className="hide-sm">Opened</th>
                <th className="hide-sm">Replied</th>
                <th className="hide-sm">Created</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/app/campaigns/${c.id}`}>{c.name}</Link></td>
                  <td><span className="status">{c.status}</span>{c.note && <div className="muted small">{c.note}</div>}</td>
                  <td>{c.stats.sent}/{c.stats.total}</td>
                  <td className="hide-sm">{c.stats.opened}</td>
                  <td className="hide-sm">{c.stats.replied}</td>
                  <td className="hide-sm">{formatDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
