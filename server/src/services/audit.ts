/** Pre-send deliverability checks (BRD FR-060). Pure function so it can be unit tested. */
export interface AuditCheck {
  id: string;
  level: 'pass' | 'warn' | 'fail';
  message: string;
}

const SPAM_PHRASES = [
  'free!', 'guarantee', 'winner', 'act now', 'click here', 'risk-free', 'no obligation',
  'urgent', '$$$', '100% free', 'limited time', 'make money', 'earn cash', 'congratulations',
];

export function auditDraft(subject: string, bodyHtml: string): { score: number; checks: AuditCheck[] } {
  const checks: AuditCheck[] = [];
  const text = bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const links = [...bodyHtml.matchAll(/href\s*=\s*["'](https?:\/\/[^"']+)["']/gi)].map((m) => m[1]);
  const images = (bodyHtml.match(/<img\b/gi) ?? []).length;
  const letters = subject.replace(/[^A-Za-z]/g, '');
  const upper = letters.replace(/[^A-Z]/g, '').length;
  const haystack = `${subject} ${text}`.toLowerCase();

  if (!subject.trim()) checks.push({ id: 'subject-empty', level: 'fail', message: 'Subject is empty.' });
  else if (subject.length > 70) checks.push({ id: 'subject-length', level: 'warn', message: 'Subject is over 70 characters and may be cut off on phones.' });
  else checks.push({ id: 'subject-length', level: 'pass', message: 'Subject length is fine.' });

  if (letters.length >= 6 && upper / letters.length > 0.7) {
    checks.push({ id: 'subject-caps', level: 'warn', message: 'Subject is mostly capital letters.' });
  }
  if ((subject.match(/!/g) ?? []).length >= 2) {
    checks.push({ id: 'subject-bang', level: 'warn', message: 'Subject has several exclamation marks.' });
  }

  const hits = SPAM_PHRASES.filter((p) => haystack.includes(p));
  checks.push(
    hits.length
      ? { id: 'spam-words', level: 'warn', message: `Spam-like phrases found: ${hits.join(', ')}.` }
      : { id: 'spam-words', level: 'pass', message: 'No spam-like phrases found.' },
  );

  if (text.length < 40) checks.push({ id: 'body-short', level: 'fail', message: 'Body is very short. Add a few sentences of real content.' });
  else checks.push({ id: 'body-short', level: 'pass', message: 'Body has enough text.' });

  if (images >= 2 && text.length < 150) {
    checks.push({ id: 'image-heavy', level: 'warn', message: 'Mostly images with little text. Mail filters dislike this.' });
  }
  if (links.length > 10) checks.push({ id: 'links-many', level: 'warn', message: `${links.length} links. Keep it under 10.` });
  if (links.some((l) => /bit\.ly|tinyurl|goo\.gl|ow\.ly/i.test(l))) {
    checks.push({ id: 'shorteners', level: 'warn', message: 'Link shorteners are often flagged. Use full URLs.' });
  }
  if (!/\{\{[^}]+\}\}/.test(`${subject}${bodyHtml}`)) {
    checks.push({ id: 'no-merge', level: 'warn', message: 'No merge tags. Personalized emails usually get more replies.' });
  } else {
    checks.push({ id: 'no-merge', level: 'pass', message: 'Uses merge tags for personalization.' });
  }
  checks.push({ id: 'unsubscribe', level: 'pass', message: 'An unsubscribe link is added to every email automatically.' });

  const penalty = checks.reduce((sum, c) => sum + (c.level === 'fail' ? 25 : c.level === 'warn' ? 10 : 0), 0);
  return { score: Math.max(0, 100 - penalty), checks };
}
