// Pure date and window rules. "Today" is always the date in Israel (YYYY-MM-DD).

export function todayIsrael(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);
}

export function dateIsrael(isoTimestamp) {
  return todayIsrael(new Date(isoTimestamp));
}

// Open window: start_date <= today <= end_date.
export function isWindowOpen(win, today) {
  return win.start_date <= today && today <= win.end_date;
}

// A request counts toward "once a year" when approved, or pending in a window that has not ended.
// Rejected requests, and pending requests in an ended window (no decision), do not count.
export function isCounted(request, win, today) {
  if (!win) return false;
  if (request.status === 'approved') return true;
  return request.status === 'pending' && win.end_date >= today;
}

// Label shown to people. A pending request in an ended window shows as "No decision".
export function statusInfo(request, win, today) {
  if (request.status === 'approved') return { key: 'approved', label: 'Approved' };
  if (request.status === 'rejected') return { key: 'rejected', label: 'Rejected' };
  if (win && win.end_date < today) return { key: 'nodecision', label: 'No decision' };
  return { key: 'pending', label: 'Pending approval' };
}

export function requestNumber(id) {
  return `FLX-${String(id).padStart(6, '0')}`;
}

export function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Checks a new window against the rules in the database (windows_same_year, windows_no_overlap).
// Returns an error message, or null when the window can be opened.
// fmt formats a date for the message (default: YYYY-MM-DD).
export function windowProblem(win, existing = [], fmt = (d) => d) {
  if (!win.start_date || !win.end_date) return 'Choose a start date and an end date.';
  if (win.end_date < win.start_date) return 'The end date cannot be before the start date.';
  if (win.start_date.slice(0, 4) !== win.end_date.slice(0, 4))
    return 'A window must start and end in the same calendar year.';
  const clash = existing.find(
    (w) => w.type === win.type && w.start_date <= win.end_date && win.start_date <= w.end_date,
  );
  if (clash) return `This overlaps the ${clash.type} window from ${fmt(clash.start_date)} to ${fmt(clash.end_date)}.`;
  return null;
}

// The database check before submit (private.check_request_submit) names the reason in the error message.
export const SUBMIT_REASONS = {
  once_a_year: 'You already have a request this year that is pending or approved. You can buy or sell only once a year.',
  window_closed: 'The submission window for this request is closed. Check the open windows on the first step.',
  days_out_of_range: 'The number of days is outside the range you are eligible for. Please choose again.',
  manager_is_self: "You cannot approve your own request. Enter your manager's email address.",
};

// Turns a failed submit (Supabase error) into a clear message for the employee.
export function submitErrorText(error) {
  const key = String(error?.message ?? '').trim();
  if (Object.hasOwn(SUBMIT_REASONS, key)) return SUBMIT_REASONS[key];
  if (error?.code === '42501') return 'The request was not accepted. Please sign in again and try again.';
  return 'The request could not be saved. Check your connection and try again.';
}

// Checks a manager email field. Returns an error message, or '' when it is fine.
// required: the approving manager must be filled in; the additional manager may be empty.
export function managerEmailProblem(raw, ownEmail, required) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === '') return required ? 'Enter your approving manager\'s email address.' : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Enter a valid email address.';
  if (value === String(ownEmail ?? '').toLowerCase()) return 'This is your own email. Enter your manager\'s email address.';
  return '';
}

// The optional additional manager: the same checks, and not the approving manager again.
export function additionalManagerProblem(raw, ownEmail, approvingRaw) {
  const problem = managerEmailProblem(raw, ownEmail, false);
  if (problem) return problem;
  const value = String(raw ?? '').trim().toLowerCase();
  if (value !== '' && value === String(approvingRaw ?? '').trim().toLowerCase()) {
    return 'Enter a different person from your approving manager.';
  }
  return '';
}

// Message to the manager after a decision. rows = rows returned by the conditional update.
// 0 rows: the request was already decided, or its window has ended (ARCHITECTURE 6.1).
export function decisionMessage(employeeName, status, rows) {
  if (!rows || rows.length === 0) {
    return { kind: 'error', text: 'The decision was not recorded: the request was already decided or its window has ended.' };
  }
  if (status === 'approved') {
    return { kind: 'ok', text: `Request from ${employeeName} was approved. The employee will get an email.` };
  }
  return { kind: 'ok', text: `Request from ${employeeName} was rejected. You and the employee will get an email.` };
}
