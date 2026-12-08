'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';

interface Team {
  role: 'owner' | 'member';
  ownerEmail: string | null;
  seats: { used: number; limit: number };
  members: { id: string; email: string; status: 'invited' | 'active' }[];
}

export default function TeamPage() {
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function load() {
    api<Team>('/team').then(setTeam).catch((err: ApiError) => setError(err.message));
  }
  useEffect(load, []);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ status: string }>('/team/invites', { method: 'POST', json: { email } });
      setNotice(res.status === 'active' ? 'Added. They already have an account.' : 'Invited. They join when they sign in with this address.');
      setEmail('');
      load();
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  async function remove(id: string) {
    if (!confirm('Remove this person from your team?')) return;
    try {
      await api(`/team/members/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  return (
    <div className="page-stack">
      <h1>Team</h1>
      {error && <div className="alert">{error}</div>}
      {notice && <div className="banner">{notice}</div>}
      {!team ? (
        <p className="muted">Loading…</p>
      ) : team.role === 'member' ? (
        <div className="glass-panel panel">
          <h2>You’re on a team</h2>
          <p className="muted">
            You’re a member of <b>{team.ownerEmail}</b>’s team. Templates they share appear in your Templates list. You send from your own Gmail, with your own plan limits.
          </p>
        </div>
      ) : (
        <>
          <div className="glass-panel panel">
            <div className="row space">
              <h2 style={{ margin: 0 }}>Seats</h2>
              <span className="status">{team.seats.used} of {team.seats.limit} used</span>
            </div>
            <p className="muted small">Team seats aren’t in the BRD yet. Limits are placeholders: Personal 3 seats, Professional 10.</p>
          </div>

          <form className="glass-panel panel row" onSubmit={invite}>
            <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@example.com" aria-label="Teammate email" style={{ flex: 1, minWidth: 220 }} required />
            <button type="submit" disabled={team.seats.used >= team.seats.limit}>Invite</button>
          </form>

          <div className="glass-panel panel">
            <h2>Members</h2>
            {team.members.length === 0 ? (
              <p className="muted">No one yet. Invite a teammate above, then share templates with them from the Templates page.</p>
            ) : (
              <table>
                <thead><tr><th>Email</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {team.members.map((m) => (
                    <tr key={m.id}>
                      <td>{m.email}</td>
                      <td><span className="status">{m.status === 'active' ? 'Active' : 'Invited'}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="ghost" style={{ padding: '4px 10px', fontSize: 13 }} onClick={() => remove(m.id)}>Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
