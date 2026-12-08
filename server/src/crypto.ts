import crypto from 'node:crypto';
import { getConfig } from './config.js';

const ALG = 'aes-256-gcm';

/** AES-256-GCM encryption for secrets at rest (Google refresh tokens). */
export function encrypt(plain: string): string {
  const key = Buffer.from(getConfig().encryptionKey, 'base64');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.');
}

export function decrypt(payload: string): string {
  const [version, iv, tag, data] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unsupported ciphertext format');
  const key = Buffer.from(getConfig().encryptionKey, 'base64');
  const decipher = crypto.createDecipheriv(ALG, key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

function hmac(value: string): string {
  return crypto.createHmac('sha256', getConfig().sessionSecret).update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Signs a value so it can be stored in a cookie: `value.signature`. */
export function sign(value: string): string {
  return `${value}.${hmac(value)}`;
}

/** Returns the original value if the signature is valid, otherwise null. */
export function unsign(signed: string): string | null {
  const idx = signed.lastIndexOf('.');
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  return safeEqual(signed.slice(idx + 1), hmac(value)) ? value : null;
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Signature binding a click-tracking redirect to one message token and one destination URL. */
export function clickSignature(token: string, url: string): string {
  return hmac(`click:${token}:${url}`);
}
