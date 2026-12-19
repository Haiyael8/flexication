// Demo control (Milestone 7). Only the demo admin (ADMIN_EMAILS) may call it.
//   list   : the demo users (@flexication.test) from the employees table
//   switch : a one-time sign-in token for one demo user (the browser then calls verifyOtp)
//   reset  : brings the demo data back to its starting state (SQL function reset_demo)
// The Supabase secret key lives only in the Vercel variable SUPABASE_SECRET_KEY.
import { parseAdminEmails, isAdmin, isDemoUser, checkSwitchTarget, normalizeEmail } from '../lib/demo-guard.js';

function allowedOrigins() {
  return (process.env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
}

function send(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json').send(JSON.stringify(body));
}

function fail(res, status, error, message) {
  send(res, status, { ok: false, error, message });
}

const base = () => (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const secretKey = () => (process.env.SUPABASE_SECRET_KEY || '').trim();
const adminHeaders = () => ({
  apikey: secretKey(),
  Authorization: `Bearer ${secretKey()}`,
  'Content-Type': 'application/json',
});

// Server log only (Vercel runtime logs). The key is removed from the text.
function logFailure(stage, detail) {
  const text = String(detail).split(secretKey() || '\u0000').join('[key]');
  console.error(`demo ${stage}: ${text.slice(0, 500)}`);
}

// Returns the signed-in user's email, or null. Uses the public key: the caller's own token.
async function verifyUser(token) {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!base() || !key) return null;
  try {
    const r = await fetch(`${base()}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const user = await r.json();
    return typeof user.email === 'string' ? user.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function listDemoUsers() {
  const url = `${base()}/rest/v1/employees?select=email,full_name,role&email=like.*@flexication.test&order=role,full_name`;
  const r = await fetch(url, { headers: adminHeaders() });
  if (!r.ok) throw new Error(`list ${r.status} ${await r.text()}`);
  const rows = await r.json();
  return rows.filter((u) => isDemoUser(u.email));
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && allowedOrigins().includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return fail(res, 405, 'method_not_allowed', 'Use POST.');

  // Closed by default: without the admin list and the secret key nothing works.
  const admins = parseAdminEmails(process.env.ADMIN_EMAILS);
  if (!admins.length || !secretKey() || !base()) {
    logFailure('config', 'ADMIN_EMAILS, SUPABASE_SECRET_KEY or SUPABASE_URL is empty');
    return fail(res, 503, 'not_configured', 'Demo control is not set up.');
  }

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const email = token ? await verifyUser(token) : null;
  if (!email) return fail(res, 401, 'unauthorized', 'Sign in to use this service.');
  if (!isAdmin(email, admins)) return fail(res, 403, 'forbidden', 'No permission.');

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const action = body && typeof body.action === 'string' ? body.action : '';

  try {
    if (action === 'list') {
      const users = (await listDemoUsers()).filter((u) => !admins.includes(normalizeEmail(u.email)));
      return send(res, 200, { ok: true, users });
    }

    if (action === 'switch') {
      const target = checkSwitchTarget(body.email, admins);
      if (!target.ok) return fail(res, 400, target.reason, 'This user cannot be used for Sign in as.');
      const known = (await listDemoUsers()).some((u) => normalizeEmail(u.email) === target.email);
      if (!known) return fail(res, 404, 'unknown_user', 'This demo user is not in the employee list.');
      const r = await fetch(`${base()}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({ type: 'magiclink', email: target.email }),
      });
      if (!r.ok) {
        logFailure('generate_link', `${r.status} ${await r.text()}`);
        return fail(res, 502, 'switch_failed', 'Could not sign in as this user. Check that the user exists in Supabase Auth.');
      }
      const link = await r.json();
      const tokenHash = link.hashed_token || (link.properties && link.properties.hashed_token);
      if (!tokenHash) {
        logFailure('generate_link', 'no hashed_token in the answer');
        return fail(res, 502, 'switch_failed', 'Could not sign in as this user.');
      }
      return send(res, 200, { ok: true, token_hash: tokenHash });
    }

    if (action === 'reset') {
      const r = await fetch(`${base()}/rest/v1/rpc/reset_demo`, { method: 'POST', headers: adminHeaders(), body: '{}' });
      if (!r.ok) {
        logFailure('reset', `${r.status} ${await r.text()}`);
        return fail(res, 502, 'reset_failed', 'Reset failed. Check that sql/08_milestone7.sql was run.');
      }
      return send(res, 200, { ok: true });
    }
  } catch (e) {
    logFailure('exception', e && e.message);
    return fail(res, 502, 'failed', 'The service is not available right now.');
  }
  return fail(res, 400, 'bad_input', 'Unknown action.');
}
