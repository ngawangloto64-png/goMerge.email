'use client';

import { useEffect, useState } from 'react';
import { api, ApiError, formatDate } from '@/lib/api';

interface Contact {
  email: string;
  messages: number;
  campaigns: number;
  lastSent: number | null;
  opened: number;
  clicked: number;
  replied: number;
  suppression: string | null;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'replied', label: 'Replied' },
  { id: 'suppressed', label: 'Suppressed' },
] as const;

export default function ContactsPage() {
  const [items, setItems] = useState<Contact[] | null>(null);
  const [totals, setTotals] = useState({ contacts: 0, suppressed: 0, replied: 0 });
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [newEmail, setNewEmail] = useState('');
  const [error, setError] = useState<string | null>(null);

  function load() {
    const params = new URLSearchParams({ filter });
    if (q.trim()) params.set('q', q.trim());
    api<{ items: Contact[]; totals: typeof totals }>(`/contacts?${params}`)
      .then((d) => {
        setItems(d.items);
        setTotals(d.totals);
      })
      .catch((err: ApiError) => setError(err.message));
  }

  useEffect(load, [q, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function suppress(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/contacts/suppressions', { method: 'POST', json: { email: newEmail } });
      setNewEmail('');
      load();
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  async function unsuppress(email: string) {
    setError(null);
    try {
      await api(`/contacts/suppressions/${encodeURIComponent(email)}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  return (
    <div className="page-stack">
      <h1>Contacts</h1>
      <p className="muted">Everyone you have emailed. Suppressed addresses are skipped in every future campaign.</p>
      {error && <div className="alert">{error}</div>}

      <div className="stats">
        <div className="stat"><span className="muted small">Contacts</span><b>{totals.contacts}</b></div>
        <div className="stat"><span className="muted small">Replied</span><b>{totals.replied}</b></div>
        <div className="stat"><span className="muted small">Suppressed</span><b>{totals.suppressed}</b></div>
      </div>

      <div className="glass-panel panel">
        <div className="row space">
          <div className="seg">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className={`seg-btn ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
          </div>
          <input type="text" className="search" placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search contacts" />
        </div>

        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          {items === null ? (
            <p className="muted">Loading…</p>
          ) : items.length === 0 ? (
            <p className="muted">No contacts match. Send a campaign to start building your list.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Campaigns</th>
                  <th className="hide-sm">Opened</th>
                  <th className="hide-sm">Replied</th>
                  <th className="hide-sm">Last sent</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.email}>
                    <td>{c.email}</td>
                    <td>{c.campaigns}</td>
                    <td className="hide-sm">{c.opened}</td>
                    <td className="hide-sm">{c.replied}</td>
                    <td className="hide-sm">{formatDate(c.lastSent)}</td>
                    <td>
                      {c.suppression ? (
                        <span className="row" style={{ gap: 8 }}>
                          <span className="status">Suppressed · {c.suppression}</span>
                          {c.suppression === 'manual' && (
                            <button className="ghost" style={{ padding: '4px 10px', fontSize: 13 }} onClick={() => unsuppress(c.email)}>Remove</button>
                          )}
                        </span>
                      ) : (
                        <span className="status">Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <form className="glass-panel panel row" onSubmit={suppress}>
        <input type="text" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Add an address to suppress, e.g. someone@example.com" aria-label="Email to suppress" style={{ flex: 1, minWidth: 220 }} required />
        <button type="submit" className="ghost">Suppress address</button>
      </form>
    </div>
  );
}
