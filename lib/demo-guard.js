// Rules for the demo control (Milestone 7). Pure functions, no network: tested in tests/acceptance.mjs.
// Sign in as is allowed only for demo users (@flexication.test), never for an admin.

const DEMO_USER = /^[a-z0-9._+-]+@flexication\.test$/;

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// ADMIN_EMAILS: one or more addresses, separated by commas.
export function parseAdminEmails(value) {
  return String(value || '')
    .split(',')
    .map(normalizeEmail)
    .filter(Boolean);
}

export function isAdmin(email, adminEmails) {
  const e = normalizeEmail(email);
  return e !== '' && adminEmails.includes(e);
}

export function isDemoUser(email) {
  return DEMO_USER.test(normalizeEmail(email));
}

// Returns { ok: true, email } or { ok: false, reason }.
export function checkSwitchTarget(target, adminEmails) {
  const email = normalizeEmail(target);
  if (!isDemoUser(email)) return { ok: false, reason: 'not_demo_user' };
  if (adminEmails.includes(email)) return { ok: false, reason: 'is_admin' };
  return { ok: true, email };
}
