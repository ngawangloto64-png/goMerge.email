import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { getConfig } from './config.js';
import { HttpError } from './errors.js';
import { userFromSessionCookie } from './routes/auth.js';
import { authRouter } from './routes/auth.js';
import { accountRouter } from './routes/account.js';
import { templatesRouter } from './routes/templates.js';
import { sheetsRouter } from './routes/sheets.js';
import { campaignsRouter } from './routes/campaigns.js';
import { trackingRouter } from './routes/tracking.js';
import { contactsRouter } from './routes/contacts.js';
import { eventsRouter } from './routes/events.js';
import { analyticsRouter } from './routes/analytics.js';
import { deliverabilityRouter } from './routes/deliverability.js';
import { warmupRouter } from './routes/warmup.js';
import { teamRouter } from './routes/team.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Resolve the session user for every request; route handlers decide whether auth is required.
  app.use((req, _res, next) => {
    req.user = userFromSessionCookie(req.cookies?.gm_session);
    next();
  });

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter);
  app.use('/api', accountRouter);
  app.use('/api/templates', templatesRouter);
  app.use('/api/sheets', sheetsRouter);
  app.use('/api/campaigns', campaignsRouter);
  app.use('/api/contacts', contactsRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/deliverability', deliverabilityRouter);
  app.use('/api/warmup', warmupRouter);
  app.use('/api/team', teamRouter);
  app.use(trackingRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
      return;
    }
    const e = err as { status?: number; type?: string };
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'invalid_json' });
      return;
    }
    console.error('[server] unhandled error:', err);
    res.status(500).json({ error: 'internal', message: getConfig().isProduction ? 'Something went wrong.' : String(err) });
  });

  return app;
}
