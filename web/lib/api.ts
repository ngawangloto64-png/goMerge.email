export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Calls the Node API through the same-origin proxy and throws ApiError on non-2xx responses. */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body = init.body;
  if (init.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`/api${path}`, { ...init, body, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? 'error', data?.message ?? `Request failed (${res.status})`, data?.details);
  }
  return data as T;
}

export interface Me {
  id: string;
  email: string;
  name: string | null;
  isWorkspace: boolean;
  plan: 'free' | 'personal' | 'professional';
  planLabel: string;
  planEndsAt: number | null;
  cancelAtPeriodEnd: boolean;
  preferences: { delaySeconds: number; randomDelay: boolean };
  limits: {
    dailyLimit: number;
    sentToday: number;
    maxTemplates: number | null;
    maxContactLists: number | null;
    scheduling: boolean;
    clickTracking: boolean;
    brandingRemovable: boolean;
    jitterDelay: boolean;
    historyDays: number | null;
    followUps: boolean;
    apiAccess: boolean;
  };
}

export interface Stats {
  total: number;
  pending: number;
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  skipped: number;
  failed: number;
}

export interface CampaignSummary {
  id: string;
  name: string;
  status: 'scheduled' | 'running' | 'paused' | 'completed' | 'cancelled';
  sheet_id: string;
  sheet_tab: string;
  delay_seconds: number;
  scheduled_at: number | null;
  next_send_at: number | null;
  note: string | null;
  created_at: number;
  stats: Stats;
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString();
}
