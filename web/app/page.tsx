import Link from 'next/link';

const STEPS = [
  ['Connect', 'Sign in with Google. We ask only for the scopes we need to send and update your sheet.'],
  ['Prepare your sheet', 'Each row is a recipient. Each column is a merge tag, such as First name or Company.'],
  ['Write a template', 'Use {{First name}} in the subject or body. Preview it against a real row.'],
  ['Send and track', 'Mails go out one by one from your own Gmail, with delays. Status is written back to the sheet.'],
];

const PLANS = [
  { name: 'Free', price: '$0', limit: '50 emails/day', items: ['Open tracking', '3 templates', '1 contact list', '3-day history'] },
  { name: 'Personal', price: '$4.99', limit: '250 emails/day', items: ['Click tracking', 'Scheduling', 'Unlimited templates', 'Branding removal', 'Team seats'] },
  { name: 'Professional', price: '$7.49', limit: '1,500 emails/day', items: ['Follow-up sequences', 'Autopilot & Forms', 'Warm-up & verification', 'API & webhooks', 'AI personalization'] },
];

const FAQ = [
  ['Are emails sent from my Gmail?', 'Yes. Every message is sent individually through your own Gmail account, so it looks hand-written.'],
  ['Do you read my inbox?', 'No. Reply detection only looks at threads that Mail Merge started, and reads message metadata, not bodies.'],
  ['Why is open tracking an estimate?', 'Apple Mail Privacy Protection and image blocking can trigger opens that never happened. Clicks and replies are more reliable.'],
  ['Can I cancel?', 'Yes. Your paid access continues until the end of the period you have paid for.'],
];

export default function Landing({ searchParams }: { searchParams: Promise<{ auth_error?: string }> }) {
  return (
    <div>
      <header className="topbar">
        <Link href="/" className="brand">
          GoMerge<span>.email</span>
        </Link>
        <nav style={{ marginLeft: 'auto', display: 'flex', gap: 14 }}>
          <a href="#how">How it works</a>
          <a href="#pricing">Pricing</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="button" href="/api/auth/google">Get started</a>
      </header>
      <main>
        <ErrorNotice searchParams={searchParams} />
        <section className="hero">
          <h1>Mail merge that sends from <span>your own Gmail</span></h1>
          <p className="muted" style={{ fontSize: 18, maxWidth: 640, margin: '16px auto 28px' }}>
            Turn a Google Sheet into a personalized, tracked campaign, without leaving Google Workspace. No shared
            sending domain, so your emails land in the inbox and get replies.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <a className="button" href="/api/auth/google">Get started free</a>
            <a className="button ghost" href="#how">See how it works</a>
          </div>
        </section>

        <section id="how" className="section">
          <h2>How it works</h2>
          <div className="grid grid-3">
            {STEPS.map(([title, body], i) => (
              <div className="card" key={title}>
                <div className="muted small">Step {i + 1}</div>
                <h3 style={{ margin: '4px 0 8px' }}>{title}</h3>
                <p className="muted" style={{ margin: 0 }}>{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="section">
          <h2>Pricing</h2>
          <div className="grid grid-3">
            {PLANS.map((p) => (
              <div className="card" key={p.name}>
                <h3 style={{ margin: 0 }}>{p.name}</h3>
                <div className="price">
                  {p.price}<span className="muted small"> /mo</span>
                </div>
                <p className="muted">{p.limit}</p>
                <ul style={{ paddingLeft: 18 }}>
                  {p.items.map((i) => <li key={i}>{i}</li>)}
                </ul>
                <a className="button" href="/api/auth/google">Get started</a>
              </div>
            ))}
          </div>
        </section>

        <section id="faq" className="section">
          <h2>FAQ</h2>
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p className="muted">{a}</p>
            </details>
          ))}
        </section>
      </main>
    </div>
  );
}

async function ErrorNotice({ searchParams }: { searchParams: Promise<{ auth_error?: string }> }) {
  const { auth_error } = await searchParams;
  if (!auth_error) return null;
  const messages: Record<string, string> = {
    oauth_state: 'Sign-in expired or was cancelled. Please try again.',
    google_reauth: 'Google did not return offline access. Please sign in again and approve all permissions.',
    unverified_email: 'Your Google email address must be verified.',
    no_identity: 'Google did not return your identity. Please try again.',
  };
  return <div className="alert" style={{ maxWidth: 1100, margin: '16px auto' }}>{messages[auth_error] ?? 'Sign-in failed.'}</div>;
}
