# GoMerge.email: Mail Merge for Gmail

Personalized, tracked mass email sent from the user's own Gmail, using a Google Sheet as the recipient list.

- **Frontend:** Next.js (App Router), `web/`
- **Backend:** Node.js + Express + TypeScript, `server/`. SQLite via the built-in `node:sqlite` (no native build).
- Built from the BRD (`Business Requirements Document: Mail Merge for Gmail (GoMerge.email).pdf`).

## Architecture

```
Browser ──► Next.js :3000 ──rewrites──► Node API :4000
             (pages)                     /api/*  /t/*  /u/*
                                         │
                       ┌─────────────────┼──────────────────┐
                 Google APIs        SQLite (WAL)     Worker (in-process)
                 Gmail send         users, campaigns  every 5s: send 1 msg
                 Sheets read/write  messages, events  per due campaign
                 Gmail metadata     suppressions      every 5m: reply/bounce poll
```

Sending is one message per tick per campaign. Each message is claimed atomically (`pending → sending`) before the Gmail call. A retry can therefore never send it twice (BRD: no duplicate sends on retry).

## Setup

1. **Google Cloud**
   - Create a project, enable the **Gmail API** and **Google Sheets API**.
   - Configure the OAuth consent screen. Add scopes: `gmail.send`, `gmail.metadata`, `spreadsheets`, `openid`, `email`, `profile`.
   - Create an OAuth client (Web). Add the redirect URI `http://localhost:3000/api/auth/google/callback`.
   - Note: `gmail.send`, `gmail.metadata` and `spreadsheets` are restricted scopes. Production use needs Google's OAuth verification and a security assessment.
2. **Environment**
   ```bash
   cp .env.example .env   # then fill in SESSION_SECRET, ENCRYPTION_KEY, GOOGLE_* values
   openssl rand -base64 32   # for ENCRYPTION_KEY
   ```
3. **Install and run (development)**
   ```bash
   npm install
   npm run dev            # API on :4000, web on :3000
   ```
   Open http://localhost:3000 and sign in with Google.

4. **Production**
   ```bash
   API_ORIGIN=https://api.internal.example npm run build   # API_ORIGIN is baked in at build time
   npm run start -w server
   npm run start -w web
   ```
   Set `PUBLIC_BASE_URL` to the public web origin, and use HTTPS. Cookies are `Secure` in production.

## Tests

```bash
npm test
npm run typecheck
```

The pipeline tests use an in-memory SQLite database and fake Google clients. They cover recipient validation, daily caps, the Free/Personal plan gates, quota and error retries, no-duplicate sends, and suppression at send time.

## Features implemented

| BRD area | Status |
|---|---|
| Google OAuth sign-in, least-privilege scopes (FR-001) | Done |
| Sheet as recipient list, merge tags, `Email` column validation, unknown-tag blocking (FR-010, FR-014, FR-021) | Done |
| Status write-back to a `MailMerge Status` column (FR-012) | Done |
| Templates with plan limit, 3 on Free (FR-020, FR-023) | Done. Plain HTML editor, not rich text |
| Individual sends from the user's Gmail, fixed delay and jitter (FR-030, FR-032) | Done |
| Daily caps: Free 50, Personal 250, Pro 1,500, capped at 500 for consumer Gmail (FR-031) | Done |
| Quota pause, auto-resume at 00:00 UTC (FR-035) | Done |
| Scheduling, click tracking, branding footer, contact-list limit (FR-034, FR-041, FR-027, FR-013) | Done |
| Open and click tracking, reply detection, bounce detection, unsubscribe + one-click (FR-040–042, FR-061, FR-062) | Done. See limits below |
| Suppression list applied across campaigns (BRD §12) | Done |
| Campaign history retention by plan (FR-047) | Done |
| Plan cancellation keeps access until period end (FR-004) | Done |
| Full refund flow, cancellation billing | Not built. No payment provider is chosen (BRD open question 2) |
| Account deletion (GDPR erasure) | Done |

**Not built (later BRD phases):** follow-up sequences, Autopilot, Google Forms autoresponder, A/B subject tests, warm-up, email verification, deliverability audit, API keys, webhooks, MCP, AI personalization, attachments (FR-033), team seats and shared templates, the 18-language UI, and Find new contacts.

## Known limits

- **Bounce detection** only sees bounces returned in the same Gmail thread. Many bounces arrive in a separate thread, so they can be missed until a later version scans for them.
- **Open tracking** is an estimate. Apple Mail Privacy Protection and image proxies inflate it. The UI labels it that way.
- **Single-process worker.** The scheduler runs inside the API process. Several API instances would double-tick it. The atomic claim still prevents duplicate sends, but scaling out needs a real queue (BRD §11 scalability target).
- **Billing** is a stub. `BILLING_MODE=dev` applies plan changes instantly for local testing.
- **Google API calls** are verified against fakes only. Run a real sign-in and a test sheet before relying on it.

## Run with Docker

The compose file runs both services: the API (`server/Dockerfile`) and the web app (`web/Dockerfile`).

```bash
cp .env.example .env        # fill in the Google and secret values first
docker compose up -d --build
```

Open http://localhost:3000. Google OAuth is registered for port 3000, so keep the default port unless you also change the redirect URI in Google Cloud.

- **Data** lives in the named volume `gomerge-data`, mounted at `/app/data`. It survives `docker compose down`. Use `docker compose down -v` only if you want to delete all data.
- **Secrets** come from `.env` at runtime. They are not copied into the image, because `.dockerignore` excludes `.env`.
- **Port conflicts:** if port 3000 is taken, use another host port, e.g. `WEB_PORT=3100 docker compose up -d`. Keep the Google redirect URI on port 3000 for the sign-in to work.
- **Logs:** `docker compose logs -f api web`
- **Stop:** `docker compose down`
- The web image bakes in `API_ORIGIN=http://api:4000` at build time (Next.js rewrites are fixed at build). Change it with `--build-arg`, or in `docker-compose.yml`, then rebuild.
