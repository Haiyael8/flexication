import { signIn, getSessionAndProfile, ROLE_PAGE } from '../auth.js';
import { sb } from '../data-source.js';
import { showMessage } from '../ui.js';

const $ = (id) => document.getElementById(id);
const status = $('status');

$('signin-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('email').value.trim().toLowerCase();
  const password = $('password').value;
  if (!email || !password) {
    showMessage(status, 'Enter your email and password.', 'error');
    return;
  }
  $('signin').disabled = true;
  showMessage(status, 'Signing in...');
  const { error } = await signIn(email, password);
  if (error) {
    $('signin').disabled = false;
    showMessage(status, 'Could not sign in. Check your email and password.', 'error');
    return;
  }
  const { profile } = await getSessionAndProfile();
  if (!profile) {
    await sb.auth.signOut();
    $('signin').disabled = false;
    showMessage(status, 'No permission: this account is not in the employee list.', 'error');
    return;
  }
  window.location.href = ROLE_PAGE[profile.role];
});

const { session, profile } = await getSessionAndProfile();
if (session && profile) window.location.href = ROLE_PAGE[profile.role];
