import { initProtectedPage } from '../auth.js';
import { sb, createAnonymousClient } from '../supabase-client.js';
import { API_BASE_URL } from '../config.js';

const ctx = await initProtectedPage();
const result = document.getElementById('result');

function show(label, value) {
  result.textContent = `${label}\n${JSON.stringify(value, null, 2)}`;
}

async function callAsk(withToken) {
  const headers = { 'Content-Type': 'application/json' };
  if (withToken) {
    const { data } = await sb.auth.getSession();
    headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  result.textContent = 'Calling...';
  try {
    const res = await fetch(`${API_BASE_URL}/api/ask`, { method: 'POST', headers, body: '{}' });
    const body = await res.json();
    show(`HTTP ${res.status}`, body);
  } catch (err) {
    show('Request failed (check API_BASE_URL and ALLOWED_ORIGIN)', { message: String(err.message || err) });
  }
}

async function readAnonymously() {
  const anon = createAnonymousClient();
  const { data, error } = await anon.from('employees').select('email');
  show('employees as signed-out visitor', { rows: data ? data.length : null, error: error ? error.message : null });
}

if (ctx) {
  const { profile } = ctx;
  document.getElementById('signed-in').textContent = `Signed in as ${profile.email} (${profile.role})`;
  document.getElementById('content').hidden = false;
  document.getElementById('call-with').addEventListener('click', () => callAsk(true));
  document.getElementById('call-without').addEventListener('click', () => callAsk(false));
  document.getElementById('read-anon').addEventListener('click', readAnonymously);
}
