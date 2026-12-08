'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, type Me } from '@/lib/api';

const NAV_SECTIONS = [
  {
    title: 'Send',
    items: [
      { href: '/app', label: 'Campaigns', icon: '▤' },
      { href: '/app/templates', label: 'Templates', icon: '✉' },
      { href: '/app/contacts', label: 'Contacts', icon: '☷' },
    ],
  },
  {
    title: 'Insights',
    items: [
      { href: '/app/analytics', label: 'Analytics', icon: '▮' },
      { href: '/app/activity', label: 'Activity', icon: '◎' },
      { href: '/app/events', label: 'Events', icon: '↺' },
    ],
  },
  {
    title: 'Deliverability',
    items: [
      { href: '/app/deliverability', label: 'Deliverability', icon: '⛨' },
      { href: '/app/warmup', label: 'Warm-up', icon: '♨' },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { href: '/app/team', label: 'Team', icon: '☺' },
      { href: '/app/settings', label: 'Settings', icon: '⚙' },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Me>('/me')
      .then(setMe)
      .catch((err: ApiError) => {
        if (err.status === 401) router.replace('/');
        else setError(err.message);
      });
  }, [router]);

  async function signOut() {
    await api('/auth/logout', { method: 'POST' });
    router.replace('/');
  }

  const isActive = (href: string) =>
    href === '/app' ? pathname === '/app' : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <Link href="/app" className="brand sidebar-brand">
          GoMerge<span>.email</span>
        </Link>

        <Link href="/app/campaigns/new" className="button compose-btn">
          ✎ Compose
        </Link>

        <nav className="side-nav" aria-label="Main">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="side-section">
              <div className="side-title">{section.title}</div>
              {section.items.map((n) => (
                <Link key={n.href} href={n.href} className={`side-link ${isActive(n.href) ? 'active' : ''}`}>
                  <span className="side-icon" aria-hidden>{n.icon}</span>
                  {n.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          {me && (
            <>
              <div className="account-card">
                <span className={`plan-badge plan-${me.plan}`}>{me.planLabel}</span>
                <div className="account-email" title={me.email}>{me.email}</div>
                <div className="muted small">
                  {me.limits.sentToday}/{me.limits.dailyLimit} sent today
                </div>
              </div>
              {me.plan === 'free' && (
                <Link href="/app/settings" className="upgrade-card">
                  <b>Upgrade to Premium</b>
                  <span className="muted small">Higher daily limit, click tracking and scheduling.</span>
                  <span className="button upgrade-btn">Upgrade</span>
                </Link>
              )}
              <button className="ghost side-signout" onClick={signOut}>
                Sign out
              </button>
            </>
          )}
        </div>
      </aside>

      <div className="content">
        {error && <div className="alert">{error}</div>}
        {me && me.plan === 'free' && pathname !== '/app/settings' && (
          <div className="banner">
            Free plan: {me.limits.sentToday}/{me.limits.dailyLimit} emails sent today.{' '}
            <Link href="/app/settings">Upgrade for scheduling, click tracking and more</Link>
          </div>
        )}
        <main>{children}</main>
      </div>
    </div>
  );
}
