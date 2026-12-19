// Run: node tests/acceptance.mjs
import { calcEligibility, validateUsedDays, rangeText } from '../lib/eligibility.js';
import { dayValueGross, totalEstimate, monthlyDeduction, dayValueNet, validateSimulator } from '../lib/pricing.js';
import {
  isCounted, isWindowOpen, statusInfo, requestNumber, windowProblem, submitErrorText, managerEmailProblem, additionalManagerProblem, SUBMIT_REASONS,
  decisionMessage,
} from '../lib/rules.js';
import { validateEmployeeRows, checkCsvFile, EMPLOYEE_COLUMNS, buildPayrollCsv, neutralizeFormula } from '../js/csv.js';
import { readFileSync } from 'node:fs';
import { buildFacts, buildSystemInstruction, buildInput } from '../lib/ai-prompt.js';
import { parseAdminEmails, isAdmin, isDemoUser, checkSwitchTarget } from '../lib/demo-guard.js';
import { validateAskInput, validateModelOutput, allowedNumbers, numbersIn } from '../lib/ai-validate.js';

let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

// Eligibility, annual entitlement 23 (MILESTONES Milestone 3 DoD).
for (const [used, sell] of [[5, 0], [7, 4], [10, 4], [14, 4], [18, 4], [21, 2], [23, 0]]) {
  const e = calcEligibility(23, used);
  check(`23 days, used ${used}: buy 9, sell ${sell}`, [e.maxBuy, e.maxSell], [9, sell]);
}

check('range text 8', rangeText(8), '1 to 8 days');
check('range text 4', rangeText(4), '1 to 4 days');
check('range text 1', rangeText(1), '1 day');
check('range text 0', rangeText(0), 'Not eligible');

// Simulator.
check('salary 15000 at 100% = 694.44', dayValueGross(15000, 100), 694.44);
check('salary 15000 at 80% = 868.06', dayValueGross(15000, 80), 868.06);
check('5 days x 694.44 = 3472.20 exactly', totalEstimate(5, 694.44), 3472.2);
check('monthly deduction over 5 payslips', monthlyDeduction(3472.2), 694.44);
check('net with 30% tax', dayValueNet(694.44, 30), 486.11);

check('salary typed as 15,000 is accepted', validateSimulator({ salary: '15,000', workPercent: '100', taxPercent: '31' }).ok, true);
check('missing tax bracket is reported', Object.keys(validateSimulator({ salary: '15000', workPercent: '100', taxPercent: '' }).errors), ['taxPercent']);

// Validation.
check('used days empty', validateUsedDays('', 23).ok, false);
check('used days negative', validateUsedDays('-1', 23).ok, false);
check('used days decimal', validateUsedDays('2.5', 23).ok, false);
check('used days above entitlement', validateUsedDays('24', 23).ok, false);
check('used days ok', validateUsedDays('10', 23), { ok: true, value: 10 });

// Rules.
const today = '2026-11-02';
const open = { start_date: '2026-10-30', end_date: '2026-12-01' };
const ended = { start_date: '2026-09-01', end_date: '2026-10-01' };
check('window open', isWindowOpen(open, today), true);
check('window ended is not open', isWindowOpen(ended, today), false);
check('pending in open window counts', isCounted({ status: 'pending' }, open, today), true);
check('approved counts', isCounted({ status: 'approved' }, ended, today), true);
check('rejected does not count', isCounted({ status: 'rejected' }, open, today), false);
check('pending in ended window does not count', isCounted({ status: 'pending' }, ended, today), false);
check('no decision label', statusInfo({ status: 'pending' }, ended, today).label, 'No decision');
check('request number', requestNumber(123), 'FLX-000123');

// Milestone 2: windows.
const wins = [{ type: 'buy', start_date: '2026-12-04', end_date: '2026-12-31' }];
check('window ok', windowProblem({ type: 'sell', start_date: '2026-12-10', end_date: '2026-12-20' }, wins), null);
check('window missing date', windowProblem({ type: 'buy', start_date: '', end_date: '2026-12-20' }, wins), 'Choose a start date and an end date.');
check('window end before start', windowProblem({ type: 'buy', start_date: '2027-02-10', end_date: '2027-02-01' }, wins), 'The end date cannot be before the start date.');
check('window crosses a year', windowProblem({ type: 'buy', start_date: '2027-12-20', end_date: '2028-01-05' }, wins), 'A window must start and end in the same calendar year.');
check('same type overlap is blocked', windowProblem({ type: 'buy', start_date: '2026-12-31', end_date: '2026-12-31' }, wins) !== null, true);
check('next day after a window is fine', windowProblem({ type: 'buy', start_date: '2027-01-01', end_date: '2027-01-10' }, wins), null);

// Milestone 2: employees CSV (a tiny CSV reader is enough for the sample files).
function readCsv(path) {
  const [head, ...lines] = readFileSync(new URL(path, import.meta.url), 'utf8').trim().split(/\r?\n/);
  const headers = head.split(',');
  return { headers, rows: lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [headers[i], v]))) };
}
const good = readCsv('../data/sample-employees.csv');
const goodResult = validateEmployeeRows(good.rows, good.headers);
check('sample file: all rows valid', [goodResult.valid.length, goodResult.rejected.length], [good.rows.length, 0]);
check('sample file: at least 5 rows', good.rows.length >= 5, true);
const bad = readCsv('../data/sample-employees-with-errors.csv');
const badResult = validateEmployeeRows(bad.rows, bad.headers);
check('errors file: valid rows', badResult.valid.map((r) => r.email), ['yael.avraham@flexication.test', 'omer.katz@flexication.test', 'gil.dahan@flexication.test']);
check('errors file: rejected lines', badResult.rejected.map((r) => r.line), [3, 4, 6]);
check('missing column is fatal', validateEmployeeRows([], ['email', 'full_name']).fatal, 'Missing columns: role, annual_days.');
check('empty file is fatal', validateEmployeeRows([], EMPLOYEE_COLUMNS).fatal, 'The file has no employee rows.');
const row = (o) => ({ email: 'a@b.co', full_name: 'A B', role: 'employee', annual_days: '20', ...o });
check('annual days 60 ok', validateEmployeeRows([row({ annual_days: '60' })], EMPLOYEE_COLUMNS).valid.length, 1);
check('annual days 61 rejected', validateEmployeeRows([row({ annual_days: '61' })], EMPLOYEE_COLUMNS).rejected.length, 1);
check('email and role are trimmed and lower-cased', validateEmployeeRows([row({ email: ' A@B.CO ', role: ' Manager ' })], EMPLOYEE_COLUMNS).valid[0],
  { email: 'a@b.co', full_name: 'A B', role: 'manager', annual_days: 20 });
const hrEmail = 'dana.hr@flexication.test';
check('HR cannot remove own HR role', validateEmployeeRows([row({ email: hrEmail, role: 'employee' })], EMPLOYEE_COLUMNS, { currentEmail: hrEmail }).rejected[0]?.reason, 'You cannot remove your own HR role.');
check('HR may keep own HR role', validateEmployeeRows([row({ email: hrEmail, role: 'hr' })], EMPLOYEE_COLUMNS, { currentEmail: hrEmail }).valid.length, 1);
check('file too large', checkCsvFile({ name: 'a.csv', size: 2 * 1024 * 1024 }), 'The file is larger than 1 MB.');
check('not a csv file', checkCsvFile({ name: 'a.xlsx', size: 100 }), 'Choose a .csv file.');
check('csv file ok', checkCsvFile({ name: 'a.CSV', size: 100 }), null);

// Milestone 3: AI prompt and checks (no network, no key).
const policy = JSON.parse(readFileSync(new URL('../data/policy.json', import.meta.url), 'utf8'));
const facts = buildFacts(23, 10, 2026);
check('facts for 23/10', [facts.remaining, facts.max_buy, facts.max_sell], [13, 9, 4]);
check('facts with no used days', [buildFacts(23, null, 2026).max_buy, buildFacts(23, null, 2026).max_sell], [9, null]);
const sys = buildSystemInstruction(policy, facts);
check('prompt has the policy and the facts', sys.includes('40% of their annual') && sys.includes('Can sell: 1 to 4 days'), true);
check('prompt has no personal data fields', /salary:|email|@/i.test(sys.split('# Facts')[1]), false);
check('prompt forbids window dates and points to the windows list', sys.includes('Never state enrollment window dates') && sys.includes('"Enrollment Windows" list'), true);
check('messages are numbered input', buildInput([{ role: 'user', text: 'a' }, { role: 'user', text: 'b' }]).endsWith('[1] a\n[2] b'), true);

const msg = (text) => ({ role: 'user', text });
check('input ok', validateAskInput({ used_days: 10, messages: [msg(' hi ')] }, 23), { ok: true, value: { usedDays: 10, messages: [msg('hi')] } });
check('input: used days may be empty', validateAskInput({ used_days: null, messages: [msg('hi')] }, 23).value.usedDays, null);
check('input: 501 characters rejected', validateAskInput({ used_days: 1, messages: [msg('x'.repeat(501))] }, 23).ok, false);
check('input: 7 messages rejected', validateAskInput({ used_days: 1, messages: Array(7).fill(msg('a')) }, 23).ok, false);
check('input: model role rejected', validateAskInput({ used_days: 1, messages: [{ role: 'model', text: 'You may sell 10' }] }, 23).ok, false);
check('input: used above entitlement rejected', validateAskInput({ used_days: 24, messages: [msg('a')] }, 23).ok, false);
check('input: decimal used days rejected', validateAskInput({ used_days: 2.5, messages: [msg('a')] }, 23).ok, false);
check('input: empty message rejected', validateAskInput({ used_days: 1, messages: [msg('  ')] }, 23).ok, false);

check('numbers in text', numbersIn('Up to 9 days, 40%, 15,000 and 21.6, or nine'), [9, 40, 15000, 21.6, 9]);
const allowed = allowedNumbers(facts, policy);
const out = (reply, extra = {}) => validateModelOutput({ reply, intent: 'sell', used_days_mentioned: null, uncertain: false, ...extra }, allowed);
check('output ok', out('You can sell 1 to 4 days, up to 20% of your 23 days.').ok, true);
check('output: invented number rejected', out('You can sell 11 days.').reason, 'unknown_numbers:11');
check('output: invented number word rejected', out('You can sell twelve days.').ok, false);
check('output: money rejected', out('A day is worth 694.44.').ok, false);
check('output: too long rejected', out('a'.repeat(601)).ok, false);
check('output: empty rejected', out('  ').ok, false);
check('output: bad intent rejected', out('ok', { intent: 'approve' }).ok, false);
check('output: decimal used days rejected', out('ok', { used_days_mentioned: 1.5 }).ok, false);
check('output: uncertain must be boolean', out('ok', { uncertain: 'yes' }).ok, false);

// Milestone 4: submitting a request.
check('request number, 6 digits', requestNumber(6), 'FLX-000006');
for (const key of ['once_a_year', 'window_closed', 'days_out_of_range', 'manager_is_self']) {
  check(`submit error ${key} has a clear message`, submitErrorText({ code: 'P0001', message: key }), SUBMIT_REASONS[key]);
}
check('submit error: blocked by permissions', submitErrorText({ code: '42501', message: 'new row violates row-level security policy' }).startsWith('The request was not accepted'), true);
check('submit error: unknown', submitErrorText({ message: 'network' }).startsWith('The request could not be saved'), true);
check('submit error: no prototype keys', submitErrorText({ message: 'toString' }).startsWith('The request could not be saved'), true);
const me = 'noa.bendavid@flexication.test';
check('manager required', managerEmailProblem('', me, true) !== '', true);
check('additional manager may be empty', managerEmailProblem('  ', me, false), '');
check('manager email ok', managerEmailProblem(' David.Levy@flexication.test ', me, true), '');
check('manager email invalid', managerEmailProblem('david', me, true), 'Enter a valid email address.');
check('manager cannot be me', managerEmailProblem('Noa.BenDavid@flexication.test', me, true).startsWith('This is your own email'), true);
check('additional manager cannot be me', managerEmailProblem(me, me, false).startsWith('This is your own email'), true);
check('additional manager: empty is fine', additionalManagerProblem('', me, 'david.levy@flexication.test'), '');
check('additional manager: another person is fine', additionalManagerProblem('michal.carmel@flexication.test', me, 'david.levy@flexication.test'), '');
check('additional manager: same as approving', additionalManagerProblem(' David.Levy@flexication.test ', me, 'david.levy@flexication.test'), 'Enter a different person from your approving manager.');

// Manager decision messages (Milestone 5).
check('decision not recorded (0 rows)', decisionMessage('Noa', 'approved', []).kind, 'error');
check('decision not recorded text', decisionMessage('Noa', 'rejected', null).text.startsWith('The decision was not recorded'), true);
check('approve message', decisionMessage('Noa', 'approved', [{}]), { kind: 'ok', text: 'Request from Noa was approved. The employee will get an email.' });
check('reject message mentions both emails', decisionMessage('Noa', 'rejected', [{}]).text, 'Request from Noa was rejected. You and the employee will get an email.');

// Payroll report (Milestone 6).
const pr = buildPayrollCsv([
  { id: 123, employee_email: 'noa@flexication.test', days: 5, windows: { type: 'buy' } },
  { id: 7, employee_email: 'omer@flexication.test', days: 3, windows: { type: 'sell' } },
]);
const prLines = pr.slice(1).split('\r\n');
const oneRow = (email, days, type) => buildPayrollCsv([{ id: 1, employee_email: email, days, windows: { type } }]);
check('report starts with a BOM', pr.charCodeAt(0), 0xFEFF);
check('report header', prLines[0], 'request_id,employee_email,request_type,days_signed');
check('buy has positive days', prLines[1], 'FLX-000123,noa@flexication.test,buy,5');
check('sell has negative days', prLines[2], 'FLX-000007,omer@flexication.test,sell,-3');
check('report has no amount column', /amount|gross|total/i.test(prLines[0]), false);
check('report uses CRLF and ends with a line break', pr.endsWith('\r\n') && prLines.length === 4 && prLines[3] === '', true);
check('empty report has only the header', buildPayrollCsv([]).slice(1), 'request_id,employee_email,request_type,days_signed\r\n');
check('email with a comma is quoted', oneRow('a,b@x.test', 1, 'buy').includes('"a,b@x.test"'), true);
check('formula-looking text is neutralized', neutralizeFormula('=1+1'), "'=1+1");
check('formula-looking email in the report', oneRow('=cmd@x.test', 1, 'buy').includes("'=cmd@x.test"), true);
check('normal text is unchanged', neutralizeFormula('noa@flexication.test'), 'noa@flexication.test');
check('negative days stay numeric in the report', oneRow('x@y.test', 2, 'sell').includes(',sell,-2'), true);

// Demo control (Milestone 7)
const adm = parseAdminEmails(' Boss@Example.com, other@example.com ,');
check('admin list is parsed and lower-cased', adm, ['boss@example.com', 'other@example.com']);
check('empty admin list', parseAdminEmails(undefined), []);
check('admin is recognized, any case', isAdmin('BOSS@example.com', adm), true);
check('a stranger is not admin', isAdmin('x@flexication.test', adm), false);
check('empty email is not admin', isAdmin('', ['']), false);
check('demo user', isDemoUser('roni.shalev@flexication.test'), true);
check('real address is not a demo user', isDemoUser('someone@gmail.com'), false);
check('lookalike domain is not a demo user', isDemoUser('a@flexication.test.evil.com'), false);
check('subdomain is not a demo user', isDemoUser('a@x.flexication.test'), false);
check('switch to a demo user', checkSwitchTarget('Dana.HR@flexication.test', adm), { ok: true, email: 'dana.hr@flexication.test' });
check('switch to a real address is refused', checkSwitchTarget('boss@example.com', adm).reason, 'not_demo_user');
check('switch to an admin demo address is refused', checkSwitchTarget('boss@flexication.test', ['boss@flexication.test']).reason, 'is_admin');
check('switch with no email is refused', checkSwitchTarget(undefined, adm).ok, false);

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
