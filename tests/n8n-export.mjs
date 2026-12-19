// Run: node tests/n8n-export.mjs
// 1. The workflow exports in n8n/ are safe for the public repo (no secrets, real addresses or webhook URLs).
// 2. The Code nodes behave as planned, on sample Supabase webhook payloads.
import { readFileSync, readdirSync } from 'node:fs';

let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const dir = new URL('../n8n/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
check('two workflow files', files.length >= 2, true);

// ---- 1. Safe to publish ----
const FORBIDDEN = [
  [/sb_secret_/i, 'Supabase secret key'],
  [/sb_publishable_/i, 'Supabase key'],
  [/eyJ[A-Za-z0-9_-]{10,}/, 'JWT / service_role key'],
  [/\.app\.n8n\.cloud|\/webhook(-test)?\//i, 'n8n webhook URL'],
  [/"webhookId"/, 'webhookId'],
  [/"credentials"/, 'credential reference'],
  [/"instanceId"/, 'n8n instance id'],
  [/x-webhook-secret"\s*:\s*"[^"]/i, 'webhook secret value'],
];
for (const f of files) {
  const text = readFileSync(new URL(f, dir), 'utf8');
  for (const [re, what] of FORBIDDEN) check(`${f}: no ${what}`, re.test(text), false);
  // Only the demo domain may appear as an email address. Real test inboxes stay in n8n.
  const emails = [...text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map((m) => m[0]);
  check(`${f}: only @flexication.test addresses`, emails.filter((e) => !e.endsWith('@flexication.test')), []);
  const wf = JSON.parse(text);
  const map = runCode(wf, 'Test addresses', {}).at(0).json.map;
  check(`${f}: test inboxes are placeholders`, Object.values(map).every((v) => v === 'REPLACE_WITH_TEST_INBOX'), true);
}

// ---- 2. Logic ----
// Runs one Code node. ctx: node name -> items it returned. input: items for $input.
function runCode(wf, name, ctx, input = []) {
  const node = wf.nodes.find((n) => n.name === name);
  const $ = (n) => ({ first: () => ctx[n][0], all: () => ctx[n] });
  const $input = { first: () => input[0], all: () => input };
  return new Function('$', '$input', node.parameters.jsCode)($, $input);
}
function run(wf, body, window, inboxes) {
  const ctx = {};
  ctx['Check event'] = runCode(wf, 'Check event', ctx, [{ json: { body } }]);
  if (ctx['Check event'].length === 0) return [];
  ctx['Read window'] = [{ json: window }];
  ctx['Test addresses'] = [{ json: { map: inboxes } }];
  return runCode(wf, 'Build email', ctx).map((i) => i.json);
}
const load = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const w1 = load('W1-request-submitted.json');
const w2 = load('W2-decision.json');
const win = { type: 'buy', end_date: '2026-12-31' };
const inboxes = {
  'david.levy@flexication.test': 'inbox-david',
  'noa.bendavid@flexication.test': 'inbox-noa',
  'maya.cohen@flexication.test': 'REPLACE_WITH_TEST_INBOX',
};
const rec = { id: 42, employee_email: 'noa.bendavid@flexication.test', employee_name: 'Noa Ben David', days: 5,
  manager_email: 'david.levy@flexication.test', window_id: 1, status: 'pending', manager_comment: null };
const ev = (type, record, old_record = null) => ({ type, schema: 'public', table: 'requests', record, old_record });

// W1
let out = run(w1, ev('INSERT', rec), win, inboxes);
check('W1: one email to the manager test inbox', out.map((e) => e.to), ['inbox-david']);
check('W1: subject', out[0].subject, 'Flexication: new request FLX-000042 from Noa Ben David');
for (const part of ['Requester: Noa Ben David', 'Days: 5', 'Request type: Buy', 'Approval due: 31 Dec 2026', 'manager.html']) {
  check(`W1: text has "${part}"`, out[0].text.includes(part), true);
}
// HTML version: brand layout, status badge, button, and escaped database values
const html = out[0].html;
check('W1 html: starts as an HTML document', html.startsWith('<!doctype html>'), true);
check('W1 html: Ocean header and brand name', html.includes('background:#0E7490') && html.includes('>Flexication<'), true);
check('W1 html: pending badge', html.includes('Waiting for your approval'), true);
check('W1 html: button to the manager screen', html.includes('href="https://haiyael8.github.io/flexication/manager.html"'), true);
check('W1 html: 600px table layout, no <style> block', html.includes('max-width:600px') && !html.includes('<style'), true);
const evil = run(w1, ev('INSERT', { ...rec, employee_name: '<script>x</script> & Co' }), win, inboxes)[0].html;
check('W1 html: names are escaped', evil.includes('&lt;script&gt;x&lt;/script&gt; &amp; Co') && !evil.includes('<script>'), true);
check('W1: manager not in the list -> no email', run(w1, ev('INSERT', { ...rec, manager_email: 'boss@company.com' }), win, inboxes), []);
check('W1: placeholder inbox -> no email', run(w1, ev('INSERT', { ...rec, manager_email: 'maya.cohen@flexication.test' }), win, inboxes), []);
check('W1: UPDATE event is ignored', run(w1, ev('UPDATE', rec, rec), win, inboxes), []);
check('W1: other table is ignored', run(w1, { ...ev('INSERT', rec), table: 'windows' }, win, inboxes), []);

// W2
const approved = { ...rec, status: 'approved' };
const rejected = { ...rec, status: 'rejected', manager_comment: 'Not this quarter' };
out = run(w2, ev('UPDATE', approved, rec), win, inboxes);
check('W2 approve: email only to the employee', out.map((e) => e.to), ['inbox-noa']);
check('W2 approve: subject', out[0].subject, 'Flexication: your request FLX-000042 was approved');
check('W2 approve buy: deduction note', out[0].text.includes('The Buy cost deduction will come out of your salary over 5 monthly payslips.'), true);
check('W2 approve sell: December payment note',
  run(w2, ev('UPDATE', approved, rec), { ...win, type: 'sell' }, inboxes)[0].text.includes('You will get the Sell Payment in your December payslip.'), true);
check('W2 approve html: no button', out[0].html.includes('&rarr;</a>') || out[0].text.includes('Open Flexication'), false);
check('W2 approve html: green Approved badge', out[0].html.includes('background:#CCFBF1') && out[0].html.includes('>Approved<'), true);
out = run(w2, ev('UPDATE', rejected, rec), win, inboxes);
check('W2 reject: employee and manager', out.map((e) => e.to), ['inbox-noa', 'inbox-david']);
check('W2 reject html: red Rejected badge in both', out.every((e) => e.html.includes('background:#FEE2E2')), true);
check('W2 reject html: manager email has no button', out[1].html.includes('&rarr;</a>'), false);
check('W2 reject html: employee email has the Open Flexication button', out[0].html.includes('Open Flexication &rarr;</a>'), true);
check('W2 reject: comment in both emails', out.every((e) => e.text.includes('Manager comments: Not this quarter')), true);
check('W2 reject: comment box in both HTML emails', out.every((e) => e.html.includes('Manager comments') && e.html.includes('Not this quarter')), true);
out = run(w2, ev('UPDATE', { ...rejected, manager_comment: null }, rec), win, inboxes);
check('W2 reject without comment: no comment line', out.some((e) => e.text.includes('Manager comments') || e.html.includes('Manager comments')), false);
check('W2: decided -> decided (HR change) sends nothing', run(w2, ev('UPDATE', rejected, approved), win, inboxes), []);
check('W2: pending -> pending sends nothing', run(w2, ev('UPDATE', rec, rec), win, inboxes), []);
check('W2: INSERT is ignored', run(w2, ev('INSERT', rec), win, inboxes), []);
check('W2: employee not in the list -> manager only on reject',
  run(w2, ev('UPDATE', { ...rejected, employee_email: 'x@company.com' }, rec), win, inboxes).map((e) => e.to), ['inbox-david']);
check('W2: nobody in the list -> no email',
  run(w2, ev('UPDATE', { ...rejected, employee_email: 'x@company.com', manager_email: 'y@company.com' }, rec), win, inboxes), []);

// Additional manager (Milestone 8)
const both = { ...inboxes, 'michal.carmel@flexication.test': 'inbox-michal' };
const two = { ...rec, senior_manager_email: 'michal.carmel@flexication.test' };
out = run(w1, ev('INSERT', two), win, both);
check('W1 two managers: an email to each', out.map((e) => e.to), ['inbox-david', 'inbox-michal']);
check('W1 two managers: the additional one is told so', out[1].text.includes('named you as additional manager'), true);
check('W1 two managers: both get the button', out.every((e) => e.html.includes('Review the request &rarr;</a>')), true);
check('W1: additional manager not in the list -> one email',
  run(w1, ev('INSERT', { ...two, senior_manager_email: 'boss@company.com' }), win, both).map((e) => e.to), ['inbox-david']);

const by = (status, who) => ev('UPDATE', { ...two, status, decided_by: who + '@flexication.test', manager_comment: status === 'rejected' ? 'No' : null }, two);
out = run(w2, by('approved', 'michal.carmel'), win, both);
check('W2 additional approves: employee and approving manager', out.map((e) => e.to), ['inbox-noa', 'inbox-david']);
check('W2 additional approves: approving manager is told who', out[1].text.includes('already approved by michal.carmel@flexication.test. No action is needed.'), true);
out = run(w2, by('approved', 'david.levy'), win, both);
check('W2 approving approves: employee and additional manager', out.map((e) => e.to), ['inbox-noa', 'inbox-michal']);
out = run(w2, by('rejected', 'michal.carmel'), win, both);
check('W2 additional rejects: employee, herself, then the approving manager', out.map((e) => e.to), ['inbox-noa', 'inbox-michal', 'inbox-david']);
check('W2 additional rejects: only she is told "You rejected"', out.map((e) => e.text.includes('You rejected')), [false, true, false]);
check('W2 additional rejects: no button for managers', out.slice(1).some((e) => e.html.includes('&rarr;</a>')), false);
check('W2 decided by HR: neither manager is told "You rejected"',
  run(w2, by('rejected', 'dana.hr'), win, both).some((e) => e.text.includes('You rejected')), false);

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
