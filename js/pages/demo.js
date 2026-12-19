// Demo control screen (Milestone 7). Only the demo admin gets past the server check in api/demo.js.
import { sb } from '../data-source.js';
import { API_BASE_URL } from '../config.js';
import { ROLE_PAGE, getSessionAndProfile } from '../auth.js';
import { el, showMessage } from '../ui.js';
import { saveAdminBackup, hasAdminBackup, clearAdminBackup, restoreAdmin } from '../demo-session.js';

const $ = (id) => document.getElementById(id);
const status = $('status');

// Calls api/demo. Returns { ok, status, body }.
async function demoApi(payload) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, status: 401, body: null };
  try {
    const res = await fetch(`${API_BASE_URL}/api/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => null);
    return { ok: Boolean(body && body.ok === true), status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

function errorText(r) {
  if (r.status === 0) return 'Could not reach the server. Check your connection.';
  return (r.body && r.body.message) || 'Something went wrong. Try again.';
}

function showSignIn() {
  $('content').hidden = true;
  $('signin-card').hidden = false;
  $('signin').disabled = false;
}

async function signInAs(user, button) {
  const { data } = await sb.auth.getSession();
  if (!data.session) return showSignIn();
  button.disabled = true;
  showMessage(status, `Signing in as ${user.full_name}...`);
  const r = await demoApi({ action: 'switch', email: user.email });
  if (!r.ok) {
    button.disabled = false;
    showMessage(status, errorText(r), 'error');
    return;
  }
  saveAdminBackup(data.session);
  const { error } = await sb.auth.verifyOtp({ token_hash: r.body.token_hash, type: 'magiclink' });
  if (error) {
    clearAdminBackup();
    button.disabled = false;
    showMessage(status, 'Could not open that user\'s session. Try again.', 'error');
    return;
  }
  const { profile } = await getSessionAndProfile();
  if (!profile) {
    // Not a real employee: go back to the admin.
    await restoreAdmin();
    window.location.reload();
    return;
  }
  window.location.href = ROLE_PAGE[profile.role];
}

function renderUsers(users) {
  const body = $('users-body');
  body.textContent = '';
  if (!users.length) {
    body.append(el('tr', {}, el('td', { colspan: '4', text: 'No demo users found.' })));
    return;
  }
  for (const u of users) {
    const button = el('button', {
      type: 'button', class: 'btn btn-sm', text: 'Sign in as', 'aria-label': `Sign in as ${u.full_name}`,
    });
    button.addEventListener('click', () => signInAs(u, button));
    body.append(el('tr', {},
      el('td', { text: u.full_name }),
      el('td', {}, el('span', { class: 'role-badge', text: u.role === 'hr' ? 'HR' : u.role })),
      el('td', { text: u.email }),
      el('td', {}, button),
    ));
  }
}

async function loadScreen() {
  const r = await demoApi({ action: 'list' });
  if (r.status === 401 || r.status === 403) {
    await sb.auth.signOut();
    showSignIn();
    showMessage(status, r.status === 403 ? 'No permission: this account is not the demo admin.' : 'Sign in to continue.', 'error');
    return;
  }
  if (!r.ok) {
    showMessage(status, errorText(r), 'error');
    return;
  }
  showMessage(status, '');
  $('signin-card').hidden = true;
  $('content').hidden = false;
  renderUsers(r.body.users);
  const header = $('app-header');
  header.append(el('div', { class: 'user-area' },
    el('button', { type: 'button', class: 'btn btn-outline', text: 'Sign out', onclick: async () => {
      await sb.auth.signOut();
      window.location.reload();
    } })));
}

$('signin-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('email').value.trim().toLowerCase();
  const password = $('password').value;
  if (!email || !password) return showMessage(status, 'Enter your email and password.', 'error');
  $('signin').disabled = true;
  showMessage(status, 'Signing in...');
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    $('signin').disabled = false;
    return showMessage(status, 'Could not sign in. Check your email and password.', 'error');
  }
  $('password').value = '';
  await loadScreen();
});

// Reset, with a confirmation dialog.
const dialog = $('reset-dialog');
$('reset').addEventListener('click', () => dialog.showModal());
$('reset-cancel').addEventListener('click', () => dialog.close());
$('reset-confirm').addEventListener('click', async () => {
  $('reset-confirm').disabled = true;
  const r = await demoApi({ action: 'reset' });
  dialog.close();
  $('reset-confirm').disabled = false;
  showMessage(status, r.ok ? 'Demo data was reset. Every demo user can submit again.' : errorText(r), r.ok ? 'ok' : 'error');
  $('reset').focus();
});

// Start. Arriving here while signed in as a demo user (with a saved admin session) = "Back".
if (hasAdminBackup()) {
  await sb.auth.signOut({ scope: 'local' });
  const restored = await restoreAdmin();
  if (!restored) showMessage(status, 'Your admin session ended. Sign in again.', 'info');
}
const { data } = await sb.auth.getSession();
if (data.session) await loadScreen();
else showSignIn();
