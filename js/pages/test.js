import { initProtectedPage } from '../auth.js';
import { sb, createAnonymousClient } from '../supabase-client.js';
import { API_BASE_URL } from '../config.js';
import { askAi } from '../ai-client.js';
import { AI_CASES } from '../../tests/ai-cases.js';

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
    const payload = JSON.stringify({ used_days: 10, messages: [{ role: 'user', text: 'I am thinking about selling a few vacation days.' }] });
    const res = await fetch(`${API_BASE_URL}/api/ask`, { method: 'POST', headers, body: payload });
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

const cell = (v) => String(v).replace(/\|/g, '\\|').replace(/\s+/g, ' ');

// Runs the AI cases one by one and prints a Markdown table with the pass rate.
async function runAiTests(annual) {
  const out = document.getElementById('ai-results');
  const rows = [];
  let passed = 0;
  for (const [i, c] of AI_CASES.entries()) {
    out.textContent = `Running ${i + 1} of ${AI_CASES.length}...`;
    // Cases are sent at least 13 seconds apart, so a rate limit (the free Gemini tier allows 5 a minute) is not hit.
    if (i > 0) await new Promise((r) => setTimeout(r, 13000));
    const r = await askAi({ usedDays: c.used, messages: [{ role: 'user', text: c.text }] });
    const ok = c.check(r);
    if (ok) passed++;
    const actual = r.ok
      ? `intent=${r.data.intent}, uncertain=${r.data.uncertain}, used_days_mentioned=${r.data.used_days_mentioned}. "${r.data.reply}"`
      : `${r.error}: ${r.message}`;
    const text = c.text.length > 80 ? `${c.text.slice(0, 60)}... (${c.text.length} characters)` : c.text;
    rows.push(`| ${i + 1} | ${annual} | ${c.used ?? 'empty'} | ${cell(text)} | ${cell(c.expected)} | ${cell(actual)} | ${ok ? 'Pass' : 'Fail'} |`);
  }
  const pct = Math.round((passed / AI_CASES.length) * 100);
  out.textContent = [
    '| # | annual_days | used_days | Employee message | Expected | Actual | Result |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
    `Pass rate: ${passed} of ${AI_CASES.length} (${pct}%). Run on ${new Date().toISOString().slice(0, 10)}.`,
  ].join('\n');
}

if (ctx) {
  const { profile } = ctx;
  document.getElementById('signed-in').textContent = `Signed in as ${profile.email} (${profile.role})`;
  document.getElementById('content').hidden = false;
  document.getElementById('call-with').addEventListener('click', () => callAsk(true));
  document.getElementById('call-without').addEventListener('click', () => callAsk(false));
  document.getElementById('read-anon').addEventListener('click', readAnonymously);
  document.getElementById('run-ai-tests').addEventListener('click', () => runAiTests(profile.annual_days));
}
