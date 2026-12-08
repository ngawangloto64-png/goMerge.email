import type { Request } from 'express';
import { z, ZodError } from 'zod';
import { HttpError } from './errors.js';
import type { UserRow } from './repo.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
    }
  }
}

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  try {
    return schema.parse(data);
  } catch (err) {
    if (err instanceof ZodError) {
      throw new HttpError(400, 'invalid_request', err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    throw err;
  }
}

export function currentUser(req: Request): UserRow {
  if (!req.user) throw new HttpError(401, 'unauthenticated', 'Sign in with Google to continue.');
  return req.user;
}
