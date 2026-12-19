// Tests for api/demo.js with a fake network (no real Supabase, no real keys).
import handler from '../api/demo.js';

let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      got ${JSON.stringify(actual)}\n      want ${JSON.stringify(expected)}`}`);
}

process.env.SUPABASE_URL = 'https://x.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY = 'pub';
process.env.SUPABASE_SECRET_KEY = 'secret-test-value';
process.env.ADMIN_EMAILS = 'boss@example.com';

const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url, opts });
  const json = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });
  if (url.endsWith('/auth/v1/user')) {
    const t = opts.headers.Authorization;
    if (t === 'Bearer admin') return json(200, { email: 'Boss@example.com' });
    if (t === 'Bearer roni') return json(200, { email: 'roni@flexication.test' });
    return json(401, {});
  }
  if (url.includes('/rest/v1/employees')) {
    return json(200, [
      { email: 'dana.hr@flexication.test', full_name: 'Dana', role: 'hr' },
      { email: 'boss@example.com', full_name: 'Boss', role: 'hr' },
    ]);
  }
  if (url.endsWith('/auth/v1/admin/generate_link')) return json(200, { hashed_token: 'hash123' });
  if (url.endsWith('/rest/v1/rpc/reset_demo')) return json(204, null);
  return json(404, {});
};

async function call(token, body, method = 'POST') {
  let status = 0;
  let out = null;
  const res = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; return this; },
    status(s) { status = s; return this; },
    send(t) { out = JSON.parse(t); return this; },
    end() { return this; },
  };
  await handler({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
  return { status, out };
}

check('no token: 401', (await call(null, { action: 'list' })).status, 401);
check('bad token: 401', (await call('nope', { action: 'list' })).status, 401);
check('a demo user (not admin) gets 403', (await call('roni', { action: 'list' })).status, 403);
check('GET is refused', (await call('admin', {}, 'GET')).status, 405);

const list = await call('admin', { action: 'list' });
check('admin lists demo users only (not the admin)', list.out.users.map((u) => u.email), ['dana.hr@flexication.test']);

const before = calls.length;
check('switch to a real address: 400', (await call('admin', { action: 'switch', email: 'boss@example.com' })).status, 400);
check('switch to someone else real: 400', (await call('admin', { action: 'switch', email: 'a@gmail.com' })).status, 400);
check('switch to an unknown demo user: 404', (await call('admin', { action: 'switch', email: 'ghost@flexication.test' })).status, 404);
check('no generate_link call for refused targets', calls.slice(before).some((c) => c.url.endsWith('/generate_link')), false);

const sw = await call('admin', { action: 'switch', email: 'dana.hr@flexication.test' });
check('switch to a known demo user', [sw.status, sw.out.token_hash], [200, 'hash123']);
check('the answer never holds the secret key', JSON.stringify(sw.out).includes('secret-test-value'), false);
check('reset works for admin', (await call('admin', { action: 'reset' })).status, 200);
check('reset is refused for a demo user', (await call('roni', { action: 'reset' })).status, 403);
check('unknown action: 400', (await call('admin', { action: 'x' })).status, 400);

delete process.env.ADMIN_EMAILS;
check('closed when ADMIN_EMAILS is empty', (await call('admin', { action: 'list' })).status, 503);

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
