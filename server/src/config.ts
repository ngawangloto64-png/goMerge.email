export interface Config {
  port: number;
  /** Where the Next.js app is served (used for post-login redirects). */
  webOrigin: string;
  /** Public origin recipients reach for tracking pixels, click redirects and unsubscribe links. */
  publicBaseUrl: string;
  databasePath: string;
  sessionSecret: string;
  /** Base64-encoded 32-byte key for AES-256-GCM encryption of Google refresh tokens. */
  encryptionKey: string;
  google: { clientId: string; clientSecret: string; redirectUri: string };
  billingMode: 'disabled' | 'dev';
  workerIntervalMs: number;
  replyPollIntervalMs: number;
  isProduction: boolean;
}

let cached: Config | null = null;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

/** Lazily loads config so tests can set env vars before first use. */
export function getConfig(): Config {
  if (cached) return cached;
  const env = process.env;
  const encryptionKey = required('ENCRYPTION_KEY');
  if (Buffer.from(encryptionKey, 'base64').length !== 32) {
    throw new Error('ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)');
  }
  cached = {
    port: Number(env.PORT ?? 4000),
    webOrigin: env.WEB_ORIGIN ?? 'http://localhost:3000',
    publicBaseUrl: env.PUBLIC_BASE_URL ?? 'http://localhost:3000',
    databasePath: env.DATABASE_PATH ?? './data/gomerge.db',
    sessionSecret: required('SESSION_SECRET'),
    encryptionKey,
    google: {
      clientId: required('GOOGLE_CLIENT_ID'),
      clientSecret: required('GOOGLE_CLIENT_SECRET'),
      redirectUri: required('GOOGLE_REDIRECT_URI'),
    },
    billingMode: env.BILLING_MODE === 'dev' ? 'dev' : 'disabled',
    workerIntervalMs: Number(env.WORKER_INTERVAL_MS ?? 5000),
    replyPollIntervalMs: Number(env.REPLY_POLL_INTERVAL_MS ?? 300_000),
    isProduction: env.NODE_ENV === 'production',
  };
  return cached;
}

export function resetConfigForTests(): void {
  cached = null;
}
