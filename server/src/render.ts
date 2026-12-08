import { randomUUID } from 'node:crypto';

export type Row = Record<string, string>;

const TAG_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Normalises a header or tag name for matching: trimmed, case-insensitive. */
export function normalizeKey(key: string): string {
  return key.trim().toLowerCase();
}

/** Replaces {{Tag}} placeholders with values from a row. HTML output escapes the values. */
export function renderTemplate(src: string, row: Row, html: boolean): string {
  const lookup = new Map(Object.entries(row).map(([k, v]) => [normalizeKey(k), v ?? '']));
  return src.replace(TAG_RE, (_m, tag: string) => {
    const value = lookup.get(normalizeKey(tag)) ?? '';
    return html ? escapeHtml(value) : value;
  });
}

/** Tags used in the template that do not match any sheet column. */
export function findUnknownTags(sources: string[], headers: string[]): string[] {
  const known = new Set(headers.map(normalizeKey));
  const unknown = new Set<string>();
  for (const src of sources) {
    for (const match of src.matchAll(TAG_RE)) {
      const key = normalizeKey(match[1]);
      if (!known.has(key)) unknown.add(match[1].trim());
    }
  }
  return [...unknown];
}

/** Rewrites http(s) links in an HTML body so they go through the click tracker. */
export function rewriteLinks(html: string, rewrite: (url: string) => string): string {
  return html.replace(/href\s*=\s*(["'])(https?:\/\/[^"']+)\1/gi, (_m, quote: string, url: string) => {
    return `href=${quote}${rewrite(url)}${quote}`;
  });
}

export interface FooterOptions {
  unsubscribeUrl: string;
  openPixelUrl: string;
  brandingFooter: boolean;
}

/** Appends the unsubscribe line (always, CAN-SPAM), optional branding footer and the open-tracking pixel. */
export function appendFooter(html: string, opts: FooterOptions): string {
  const brand = opts.brandingFooter
    ? ' &middot; Sent with <a href="https://GoMerge.email" style="color:#777">Mail Merge</a>'
    : '';
  const footer =
    `<div style="margin-top:24px;font-size:12px;color:#777">` +
    `<a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#777">Unsubscribe</a>${brand}</div>` +
    `<img src="${escapeHtml(opts.openPixelUrl)}" width="1" height="1" alt="" style="display:none">`;
  return html + footer;
}

export function newMessageId(): string {
  return randomUUID();
}
