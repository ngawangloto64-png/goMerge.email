'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, type Me } from '@/lib/api';

interface Template {
  id: string;
  name: string;
  subject: string;
  bodyHtml: string;
}

interface SheetPreview {
  sheetId: string;
  tab: string;
  headers: string[];
  rowCount: number;
  hasEmailColumn: boolean;
  invalidEmail: number;
  suppressed: number;
  sample: Record<string, string>[];
}

const MIN_DELAY = 30;

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Client-side preview only. The server renders the real messages. */
function fill(src: string, row: Record<string, string>, html: boolean) {
  return src.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, tag: string) => {
    const key = Object.keys(row).find((k) => k.trim().toLowerCase() === tag.trim().toLowerCase());
    const v = key ? row[key] : '';
    return html ? escapeHtml(v) : v;
  });
}

export default function NewCampaign() {
  const router = useRouter();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [name, setName] = useState('');
  const [sheet, setSheet] = useState('');
  const [tab, setTab] = useState('Sheet1');
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [subject, setSubject] = useState('Quick question, {{First name}}');
  const [bodyHtml, setBodyHtml] = useState('<p>Hi {{First name}},</p>\n<p>Would you be open to a quick call?</p>');
  const [delay, setDelay] = useState(60);
  const [jitter, setJitter] = useState(false);
  const [trackClicks, setTrackClicks] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Me>('/me')
      .then((m) => {
        setMe(m);
        // Start from the user's saved sending speed.
        setDelay(m.preferences.delaySeconds);
        setJitter(m.preferences.randomDelay && m.limits.jitterDelay);
      })
      .catch(() => {});
    api<{ items: Template[] }>('/templates').then((d) => setTemplates(d.items)).catch(() => {});
  }, []);

  const sampleRow = preview?.sample[0];
  const previewSubject = useMemo(() => (sampleRow ? fill(subject, sampleRow, false) : subject), [subject, sampleRow]);
  const previewBody = useMemo(() => (sampleRow ? fill(bodyHtml, sampleRow, true) : bodyHtml), [bodyHtml, sampleRow]);
  const recipients = preview ? Math.max(0, preview.rowCount - preview.invalidEmail - preview.suppressed) : 0;
  const locked = (feature: 'scheduling' | 'clickTracking' | 'jitterDelay' | 'followUps') =>
    !me?.limits[feature];
  const dailyLimit = me?.limits.dailyLimit ?? 50;
  const sentToday = me?.limits.sentToday ?? 0;
  const remainingToday = Math.max(0, dailyLimit - sentToday);

  function applyTemplate(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setSubject(t.subject);
      setBodyHtml(t.bodyHtml);
    }
  }

  async function checkSheet() {
    setError(null);
    setErrorCode(null);
    setChecking(true);
    try {
      setPreview(await api<SheetPreview>(`/sheets/preview?sheet=${encodeURIComponent(sheet)}&tab=${encodeURIComponent(tab)}`));
    } catch (err) {
      setPreview(null);
      setError((err as ApiError).message);
    } finally {
      setChecking(false);
    }
  }

  /** Wraps the selected text in the body with before/after markup, or inserts at the cursor. */
  function wrap(before: string, after = '', placeholder = '') {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart ?? bodyHtml.length;
    const end = el.selectionEnd ?? bodyHtml.length;
    const selected = bodyHtml.slice(start, end) || placeholder;
    const next = bodyHtml.slice(0, start) + before + selected + after + bodyHtml.slice(end);
    setBodyHtml(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + selected.length + after.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrorCode(null);
    try {
      const body = {
        name: name || 'Untitled campaign',
        sheet,
        tab,
        subject,
        bodyHtml,
        delaySeconds: Math.max(MIN_DELAY, delay),
        jitter,
        trackClicks,
        scheduledAt: scheduleAt ? new Date(scheduleAt).getTime() : null,
      };
      const res = await api<{ id: string }>('/campaigns', { method: 'POST', json: body });
      router.push(`/app/campaigns/${res.id}`);
    } catch (err) {
      const e2 = err as ApiError;
      setError(e2.message);
      setErrorCode(e2.code);
      setBusy(false);
    }
  }

  const canSend = !!preview && preview.hasEmailColumn && recipients > 0 && !!subject && !!bodyHtml && !busy;
  const sendLabel = busy
    ? 'Creating…'
    : scheduleAt
      ? `Schedule for ${recipients} recipient${recipients === 1 ? '' : 's'}`
      : `Send to ${recipients} recipient${recipients === 1 ? '' : 's'}`;

  return (
    <form onSubmit={submit} className="composer-page">
      <div className="composer-head">
        <h1>New campaign</h1>
        <input
          className="campaign-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Campaign name"
          aria-label="Campaign name"
        />
      </div>

      {error && (
        <div className="alert">
          {error}
          {errorCode === 'plan_required' && (
            <> <a href="/app/settings">Upgrade your plan</a></>
          )}
        </div>
      )}

      <div className="composer">
        <section className="compose-card">
          <div className="compose-titlebar">
            <span className="compose-title">New message</span>
            <span className="compose-window-btns" aria-hidden>
              <span title="Minimize">–</span>
              <span title="Full screen">⤢</span>
              <a href="/app" title="Close">✕</a>
            </span>
          </div>

          <div className="compose-row">
            <span className="compose-label">From</span>
            <span className="compose-from">
              {me ? me.name ?? me.email.split('@')[0] : '…'} <span className="muted">&lt;{me?.email}&gt;</span>
            </span>
          </div>

          <div className="compose-row">
            <label htmlFor="sheet" className="compose-label">To</label>
            <input
              id="sheet"
              type="text"
              className="compose-input"
              value={sheet}
              onChange={(e) => setSheet(e.target.value)}
              placeholder="Paste a Google Sheet link or ID"
              required
            />
            <span className="compose-actions-inline">
              <input type="text" className="tab-mini" value={tab} onChange={(e) => setTab(e.target.value)} aria-label="Tab name" title="Sheet tab" />
              <button type="button" className="compose-link-btn" onClick={checkSheet} disabled={!sheet || checking}>
                {checking ? 'Checking…' : 'Check sheet'}
              </button>
              <span className="compose-hint" title="CC and BCC come from sheet columns">Cc Bcc</span>
            </span>
          </div>
          {preview ? (
            <div className="compose-sheet-info">
              <span className="status">{preview.rowCount} rows</span>
              <span className="status">{preview.invalidEmail} invalid</span>
              <span className="status">{preview.suppressed} suppressed</span>
              {!preview.hasEmailColumn && <span className="status danger-text">No “Email” column</span>}
              <div className="chips">
                {preview.headers.map((h) => (
                  <button type="button" key={h} className="chip" onClick={() => wrap(`{{${h}}}`)} title="Insert merge tag at cursor">
                    {`{{${h}}}`}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="compose-sheet-info muted small">
              Needs an “Email” column. Other columns become merge tags, and CC/BCC columns are optional. A “MailMerge Status” column is added for you.
            </div>
          )}

          <div className="compose-row">
            <label htmlFor="subj" className="compose-label">Subject</label>
            <input id="subj" type="text" className="compose-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Write a subject — merge tags work here too" required />
            <span className="compose-actions-inline">
              <span className={`compose-hint ${locked('followUps') ? 'is-locked' : ''}`} title="A/B subject tests are part of the Professional plan">
                A/B test subject {locked('followUps') && <span className="plan-tag">Pro</span>}
              </span>
            </span>
          </div>

          {templates.length > 0 && (
            <div className="compose-row">
              <label htmlFor="tpl" className="compose-label">Template</label>
              <select id="tpl" value={templateId} onChange={(e) => applyTemplate(e.target.value)} className="compose-input compose-select">
                <option value="">Write from scratch</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          )}

          {!showPreview ? (
            <textarea
              id="body"
              ref={bodyRef}
              className="compose-body"
              aria-label="Message body (HTML)"
              value={bodyHtml}
              onChange={(e) => setBodyHtml(e.target.value)}
              required
            />
          ) : (
            <div className="compose-body preview-pane">
              <div className="muted small">{sampleRow ? 'Showing the first row of your sheet' : 'Check your sheet to preview real data'}</div>
              <div className="preview-subject">{previewSubject}</div>
              <div dangerouslySetInnerHTML={{ __html: previewBody }} />
            </div>
          )}

          <div className="compose-footer">
            <div className="compose-send-row">
              <button type="submit" className="send-btn" disabled={!canSend}>{sendLabel}</button>
              <div className="fmt-bar" role="toolbar" aria-label="Formatting">
                <button type="button" className="gtool" onClick={() => wrap('<b>', '</b>', 'bold')} title="Bold" disabled={showPreview}><b>B</b></button>
                <button type="button" className="gtool" onClick={() => wrap('<i>', '</i>', 'italic')} title="Italic" disabled={showPreview}><i>I</i></button>
                <button type="button" className="gtool" onClick={() => wrap('<u>', '</u>', 'underlined')} title="Underline" disabled={showPreview}><u>U</u></button>
                <span className="gtool-sep" />
                <button type="button" className="gtool" onClick={() => wrap('<a href="https://">', '</a>', 'link text')} title="Insert link" disabled={showPreview}>🔗</button>
                <button type="button" className="gtool" onClick={() => wrap('<ol>\n<li>', '</li>\n</ol>', 'item')} title="Numbered list" disabled={showPreview}>1≡</button>
                <button type="button" className="gtool" onClick={() => wrap('<ul>\n<li>', '</li>\n</ul>', 'item')} title="Bulleted list" disabled={showPreview}>•≡</button>
                <button type="button" className="gtool" onClick={() => wrap('<blockquote>', '</blockquote>', 'quote')} title="Quote" disabled={showPreview}>❝</button>
                <button type="button" className="gtool" onClick={() => wrap('{{First name}}')} title="Insert {{First name}}" disabled={showPreview}>{'{ }'}</button>
                <span className="gtool-sep" />
                <button type="button" className={`gtool ${showPreview ? 'on' : ''}`} onClick={() => setShowPreview((p) => !p)} title={showPreview ? 'Edit message' : 'Preview'}>👁</button>
                <button type="button" className="gtool" disabled title="Attachments: coming soon">📎</button>
                <button type="button" className="gtool" disabled title="Follow-up sequences: Professional plan" style={{ marginLeft: 'auto' }}>
                  {locked('followUps') ? 'Follow-up 🔒' : 'Follow-up'}
                </button>
              </div>
            </div>
            {!preview && <div className="muted small compose-foot-note">Check your sheet to enable sending.</div>}
            {preview && recipients > remainingToday && (
              <div className="muted small compose-foot-note">
                {recipients} will send over more than one day. Sending pauses at the daily limit and resumes at 00:00 UTC.
              </div>
            )}
          </div>
        </section>

        <aside className="compose-side">
          <h2>Settings</h2>

          <div className={`setting ${locked('scheduling') ? 'locked' : ''}`}>
            <div className="setting-head">
              <label htmlFor="sched">Schedule send {locked('scheduling') && <span className="plan-tag">Personal</span>}</label>
            </div>
            <input id="sched" type="datetime-local" value={scheduleAt} disabled={locked('scheduling')} onChange={(e) => setScheduleAt(e.target.value)} />
          </div>

          <Toggle label="Autopilot" hint="Send to new sheet rows automatically." checked={false} disabled badge="Pro" />
          <Toggle label="Track opens" hint="Estimated. Mail privacy features can inflate this." checked disabled />
          <Toggle
            label="Track clicks"
            hint="Know which links recipients click."
            checked={trackClicks}
            disabled={locked('clickTracking')}
            badge={locked('clickTracking') ? 'Personal' : undefined}
            onChange={setTrackClicks}
          />
          <Toggle label="Unsubscribe link" hint="Added to every email in this campaign." checked disabled />
          <Toggle
            label="Randomize delay"
            hint="Adds up to 50% variation to spacing."
            checked={jitter}
            disabled={locked('jitterDelay')}
            badge={locked('jitterDelay') ? 'Personal' : undefined}
            onChange={setJitter}
          />

          <div className="setting">
            <div className="setting-head">
              <label htmlFor="delay">Delay between emails</label>
              <span className="muted small">seconds</span>
            </div>
            <input id="delay" type="number" min={MIN_DELAY} max={3600} value={delay} onChange={(e) => setDelay(Number(e.target.value))} />
            <div className="muted small">Minimum {MIN_DELAY}s.</div>
          </div>

          <div className="setting">
            <div className="setting-head">
              <span>Daily sending limit</span>
              <span className="muted small">{remainingToday} left of {dailyLimit}</span>
            </div>
            <div className="meter" aria-hidden>
              <div className="meter-fill" style={{ width: `${Math.min(100, (sentToday / dailyLimit) * 100)}%` }} />
            </div>
            {me?.plan === 'free' && (
              <div className="muted small">
                Emails include a small “Mail Merge” footer. <a href="/app/settings">Upgrade to remove it</a>.
              </div>
            )}
          </div>
        </aside>
      </div>

    </form>
  );
}

function Toggle({
  label,
  hint,
  checked,
  disabled,
  badge,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  badge?: string;
  onChange?: (v: boolean) => void;
}) {
  return (
    <label className={`toggle ${disabled ? 'locked' : ''}`}>
      <span className="toggle-text">
        <span className="toggle-title">
          {label} {badge && <span className="plan-tag">{badge}</span>}
        </span>
        <span className="muted small">{hint}</span>
      </span>
      <input type="checkbox" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
    </label>
  );
}
