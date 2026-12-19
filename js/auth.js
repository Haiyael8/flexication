import { sb } from './data-source.js';
import { renderHeader, renderDemoBanner, showMessage } from './ui.js';
import { hasAdminBackup, clearAdminBackup } from './demo-session.js';

export const ROLE_PAGE = {
  employee: 'employee.html',
  manager: 'manager.html',
  hr: 'hr.html',
};

export function signIn(email, password) {
  return sb.auth.signInWithPassword({ email, password });
}

export async function signOut() {
  clearAdminBackup();
  await sb.auth.signOut();
  window.location.href = 'index.html';
}

// The signed-in user's row in `employees` (RLS lets each user read only their own, HR reads all).
// Returns { session, profile }. profile is null when the user has no row (= no permission).
export async function getSessionAndProfile() {
  const { data } = await sb.auth.getSession();
  const session = data.session;
  if (!session) return { session: null, profile: null };
  const { data: profile } = await sb
    .from('employees')
    .select('email, full_name, role, annual_days')
    .eq('email', session.user.email.toLowerCase())
    .maybeSingle();
  return { session, profile: profile || null };
}

// Guard for pages that need a signed-in user. `role` limits the page to one role (UX only,
// the real protection is RLS). Returns { session, profile } or null after redirecting.
// explainWrongRole: a sentence. If given, a user with another role stays on the page and reads it
// (used for the manager screen, which the "Review the request" email button opens).
export async function initProtectedPage(role = null, { explainWrongRole = '' } = {}) {
  const header = document.getElementById('app-header');
  const status = document.getElementById('status');
  const { session, profile } = await getSessionAndProfile();

  if (!session) {
    window.location.href = 'index.html';
    return null;
  }
  if (!profile) {
    renderHeader(header, null, signOut);
    showMessage(status, 'No permission: this account is not in the employee list.', 'error');
    await sb.auth.signOut();
    return null;
  }
  if (role && profile.role !== role && explainWrongRole) {
    renderHeader(header, profile, signOut);
    if (hasAdminBackup()) renderDemoBanner(header, profile);
    showMessage(status, `${explainWrongRole} You are signed in as ${profile.full_name}. Sign out, then sign in as the manager.`, 'error');
    return null;
  }
  if (role && profile.role !== role) {
    window.location.href = ROLE_PAGE[profile.role];
    return null;
  }
  renderHeader(header, profile, signOut);
  if (hasAdminBackup()) renderDemoBanner(header, profile);
  return { session, profile };
}
