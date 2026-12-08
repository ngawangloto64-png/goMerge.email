/** Plan limits from the BRD (sections 9 and 10). Prices are the monthly equivalents shown on the site. */
export type PlanId = 'free' | 'personal' | 'professional';

export interface PlanDef {
  label: string;
  priceMonthly: number;
  dailyLimit: number;
  maxTemplates: number;
  maxContactLists: number;
  scheduling: boolean;
  clickTracking: boolean;
  brandingRemovable: boolean;
  jitterDelay: boolean;
  historyDays: number | null;
  followUps: boolean;
  apiAccess: boolean;
}

export const PLANS: Record<PlanId, PlanDef> = {
  free: {
    label: 'Free',
    priceMonthly: 0,
    dailyLimit: 50,
    maxTemplates: 3,
    maxContactLists: 1,
    scheduling: false,
    clickTracking: false,
    brandingRemovable: false,
    jitterDelay: false,
    historyDays: 3,
    followUps: false,
    apiAccess: false,
  },
  personal: {
    label: 'Personal',
    priceMonthly: 4.99,
    dailyLimit: 250,
    maxTemplates: Infinity,
    maxContactLists: Infinity,
    scheduling: true,
    clickTracking: true,
    brandingRemovable: true,
    jitterDelay: true,
    historyDays: null,
    followUps: false,
    apiAccess: false,
  },
  professional: {
    label: 'Professional',
    priceMonthly: 7.49,
    dailyLimit: 1500,
    maxTemplates: Infinity,
    maxContactLists: Infinity,
    scheduling: true,
    clickTracking: true,
    brandingRemovable: true,
    jitterDelay: true,
    historyDays: null,
    followUps: true,
    apiAccess: true,
  },
};

export const GMAIL_CONSUMER_DAILY_CAP = 500;
export const GMAIL_WORKSPACE_DAILY_CAP = 2000;

export function isPlanId(value: string): value is PlanId {
  return value in PLANS;
}

/** The send limit actually achievable: plan limit capped by Gmail's own per-account quota. */
export function effectiveDailyLimit(plan: PlanId, isWorkspace: boolean): number {
  const gmailCap = isWorkspace ? GMAIL_WORKSPACE_DAILY_CAP : GMAIL_CONSUMER_DAILY_CAP;
  return Math.min(PLANS[plan].dailyLimit, gmailCap);
}

export const MIN_DELAY_SECONDS = 30;
