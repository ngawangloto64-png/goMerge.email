import { google, type gmail_v1, type sheets_v4 } from 'googleapis';
import { getConfig } from './config.js';
import { decrypt } from './crypto.js';
import { HttpError } from './errors.js';
import type { UserRow } from './repo.js';

/**
 * Least-privilege scopes (BRD FR-001):
 *  - gmail.send: send individual messages from the user's account
 *  - gmail.metadata: read thread headers of threads we started (reply/bounce detection), never bodies
 *  - spreadsheets: read recipients and write status back to the user's sheet
 */
export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/spreadsheets',
];

export function oauthClient() {
  const { clientId, clientSecret, redirectUri } = getConfig().google;
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function authUrl(state: string): string {
  return oauthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: GOOGLE_SCOPES,
    state,
  });
}

export interface UserClients {
  gmail: gmail_v1.Gmail;
  sheets: sheets_v4.Sheets;
}

/** Builds Google API clients for a user from their stored (encrypted) refresh token. */
export function clientsFor(user: UserRow): UserClients {
  if (!user.refresh_token_enc) {
    throw new HttpError(403, 'google_reauth_required', 'Reconnect your Google account to continue.');
  }
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: decrypt(user.refresh_token_enc) });
  return {
    gmail: google.gmail({ version: 'v1', auth }),
    sheets: google.sheets({ version: 'v4', auth }),
  };
}
