import { clientsFor, type UserClients } from '../google.js';
import type { UserRow } from '../repo.js';

export interface GoogleDeps {
  clientsFor: (user: UserRow) => UserClients;
}

/** Swappable so tests can run the send pipeline without touching Google. */
let current: GoogleDeps = { clientsFor };

export function googleDeps(): GoogleDeps {
  return current;
}

export function setGoogleDeps(deps: GoogleDeps | null): void {
  current = deps ?? { clientsFor };
}
