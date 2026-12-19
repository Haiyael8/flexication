// Demo control (Milestone 7): remembers the admin's own session while she is signed in as a demo user,
// so "Back to demo control" can restore it. Kept in sessionStorage: it disappears when the tab closes.
import { sb } from './data-source.js';

const KEY = 'flx-demo-admin';

export function saveAdminBackup(session) {
  sessionStorage.setItem(KEY, JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token }));
}

export function hasAdminBackup() {
  return sessionStorage.getItem(KEY) !== null;
}

export function clearAdminBackup() {
  sessionStorage.removeItem(KEY);
}

// Signs the admin back in. Returns true on success. The backup is removed either way.
export async function restoreAdmin() {
  let backup = null;
  try {
    backup = JSON.parse(sessionStorage.getItem(KEY));
  } catch {
    backup = null;
  }
  clearAdminBackup();
  if (!backup || !backup.access_token || !backup.refresh_token) return false;
  const { error } = await sb.auth.setSession(backup);
  return !error;
}
