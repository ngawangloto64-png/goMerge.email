'use client';

import { useEffect, useState } from 'react';
import { api, ApiError, type Me } from '@/lib/api';

interface Template {
  id: string;
  name: string;
  subject: string;
  bodyHtml: string;
  shared: boolean;
  readOnly: boolean;
}

const EMPTY = { id: '', name: '', subject: '', bodyHtml: '', shared: false };

export default function TemplatesPage() {
  const [items, setItems] = useState<Template[]>([]);
  const [limit, setLimit] = useState<number | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  function refresh() {
    api<{ items: Template[]; limit: number | null }>('/templates').then((d) => {
      setItems(d.items);
      setLimit(d.limit);
    });
  }
  useEffect(() => {
    refresh();
    api<Me>('/me').then(setMe).catch(() => {});
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const body = { name: draft.name, subject: draft.subject, bodyHtml: draft.bodyHtml, shared: draft.shared };
    try {
      if (draft.id) await api(`/templates/${draft.id}`, { method: 'PUT', json: body });
      else await api('/templates', { method: 'POST', json: body });
      setDraft(EMPTY);
      setSavedAt(Date.now());
      refresh();
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  async function remove(id: string) {
    if (!confirm('Delete this template? Existing campaigns keep their copy.')) return;
    await api(`/templates/${id}`, { method: 'DELETE' });
    refresh();
  }

  const own = items.filter((t) => !t.readOnly);
  const shared = items.filter((t) => t.readOnly);
  const atLimit = limit !== null && own.length >= limit && !draft.id;
  const canShare = !!me && me.plan !== 'free';

  return (
    <div className="page-stack">
      <div>
        <h1>Templates</h1>
        <p className="muted" style={{ margin: 0 }}>
          {limit === null ? 'Unlimited templates on your plan.' : `Your plan includes ${limit} saved templates.`}
        </p>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="glass-panel panel">
        <h2>Your templates</h2>
        {own.length === 0 && <p className="muted">No templates yet.</p>}
        {own.map((t) => (
          <TemplateRow key={t.id} t={t} onEdit={() => setDraft({ ...t })} onDelete={() => remove(t.id)} />
        ))}
      </div>

      {shared.length > 0 && (
        <div className="glass-panel panel">
          <h2>Shared with you</h2>
          <p className="muted small">Read-only. These come from your team owner.</p>
          {shared.map((t) => (
            <TemplateRow key={t.id} t={t} />
          ))}
        </div>
      )}

      <form className="glass-panel panel" onSubmit={save}>
        <h2>{draft.id ? 'Edit template' : 'New template'}</h2>
        {atLimit && <div className="alert">Free plan limit reached. Upgrade to save more templates.</div>}
        <label htmlFor="tname">Name</label>
        <input id="tname" type="text" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required />
        <label htmlFor="tsubj">Subject</label>
        <input id="tsubj" type="text" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} required />
        <label htmlFor="tbody">Body (HTML, merge tags like {'{{First name}}'})</label>
        <textarea id="tbody" value={draft.bodyHtml} onChange={(e) => setDraft({ ...draft, bodyHtml: e.target.value })} required />
        <label className={`check ${canShare ? '' : 'disabled'}`}>
          <input type="checkbox" checked={draft.shared} disabled={!canShare} onChange={(e) => setDraft({ ...draft, shared: e.target.checked })} />
          Share with my team {!canShare && <span className="lock">· Personal plan or higher</span>}
        </label>
        <div className="row" style={{ marginTop: 12 }}>
          <button type="submit" disabled={atLimit}>{draft.id ? 'Save changes' : 'Save template'}</button>
          {draft.id && <button type="button" className="ghost" onClick={() => setDraft(EMPTY)}>Cancel</button>}
          {savedAt && <span className="muted small">Saved</span>}
        </div>
      </form>
    </div>
  );
}

function TemplateRow({ t, onEdit, onDelete }: { t: Template; onEdit?: () => void; onDelete?: () => void }) {
  return (
    <div className="list-row">
      <div>
        <b>{t.name}</b> {t.shared && !t.readOnly && <span className="status">Shared</span>}{' '}
        {t.readOnly && <span className="status">Team</span>}
        <div className="muted small">{t.subject}</div>
      </div>
      {!t.readOnly && (
        <div className="row">
          <button className="ghost" onClick={onEdit}>Edit</button>
          <button className="ghost" onClick={onDelete}>Delete</button>
        </div>
      )}
    </div>
  );
}
