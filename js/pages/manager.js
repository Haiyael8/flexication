import { initProtectedPage } from '../auth.js';
import { sb } from '../data-source.js';
import { todayIsrael, decisionMessage } from '../../lib/rules.js';
import { el, showMessage, formatDate, formatTimestamp, typeBadge, avatar } from '../ui.js';

const ctx = await initProtectedPage('manager', { explainWrongRole: 'This screen is for managers.' });
if (ctx) {
  document.getElementById('content').hidden = false;
  const msg = document.getElementById('msg');
  const rowsEl = document.getElementById('rows');
  const today = todayIsrael();

  async function load() {
    const { data, error } = await sb
      .from('requests')
      .select('id, employee_name, employee_email, created_at, days, manager_email, senior_manager_email, windows!inner(type, end_date)')
      .eq('status', 'pending');
    if (error) {
      showMessage(msg, error.message, 'error');
      return;
    }
    // Requests where I am the approving or the additional manager. A manager also reads his own request,
    // which he cannot decide. The window must not have ended: after that date a decision is not accepted.
    const me = ctx.profile.email;
    const pending = data.filter((r) => (r.manager_email === me || r.senior_manager_email === me) && r.windows.end_date >= today);
    rowsEl.textContent = '';
    document.getElementById('empty').hidden = pending.length > 0;
    for (const r of pending) {
      const mainRow = el('tr', {},
          el('td', {}, el('div', { class: 'person' }, avatar(r.employee_name),
            el('div', {}, el('div', { text: r.employee_name }), el('div', { class: 'small', text: r.employee_email })))),
          el('td', { text: formatTimestamp(r.created_at) }),
          el('td', { text: formatDate(r.windows.end_date) }),
          el('td', { class: 'num', text: r.days }),
          el('td', {}, typeBadge(r.windows.type)),
          el('td', {}, roleCell(r, me)),
          el('td', {},
            el('div', { class: 'decision' },
              el('button', { type: 'button', class: 'btn btn-sm', 'aria-label': `Approve request from ${r.employee_name}`, onclick: () => decide(r, 'approved'), text: 'Approve' }),
              el('button', { type: 'button', class: 'btn btn-sm btn-reject', 'aria-label': `Reject request from ${r.employee_name}`, onclick: () => toggleReject(r, rejectRow), text: 'Reject' }),
            ),
          ),
        );
      rowsEl.append(mainRow);
      const rejectRow = buildRejectRow(r);
      rowsEl.append(rejectRow);
    }
  }

  // Which of the two managers I am, and who the other one is.
  function roleCell(r, me) {
    const approving = r.manager_email === me;
    const other = approving ? r.senior_manager_email : r.manager_email;
    return el('div', {},
      el('div', { text: approving ? 'Approving manager' : 'Additional manager' }),
      other ? el('div', { class: 'small', text: `${approving ? 'Additional' : 'Approving'}: ${other}` }) : '');
  }

  function buildRejectRow(r) {
    const id = `comment-${r.id}`;
    const area = el('textarea', { id, rows: '3', maxlength: '500', placeholder: 'Optional. This text is included in the email to the employee.' });
    return el('tr', { class: 'reject-row', hidden: '' },
      el('td', { colspan: '7' },
        el('div', { class: 'reject-box' },
          el('label', { for: id, text: `Comments for ${r.employee_name} (optional)` }),
          area,
          el('div', { class: 'decision' },
            el('button', { type: 'button', class: 'btn btn-sm btn-reject', onclick: () => decide(r, 'rejected', area.value.trim()), text: 'Confirm rejection' }),
            el('button', { type: 'button', class: 'btn btn-sm btn-secondary', onclick: (e) => e.target.closest('tr').setAttribute('hidden', ''), text: 'Cancel' }),
          ),
        ),
      ),
    );
  }

  function toggleReject(r, row) {
    row.toggleAttribute('hidden');
    if (!row.hidden) row.querySelector('textarea').focus();
  }

  // Conditional update: only a still-pending request is changed. 0 rows back = not recorded.
  // decided_at is set by the database (trigger requests_stamp_decision), not by the browser.
  // The emails are sent by n8n (W2), from a Supabase Database Webhook on this update.
  async function decide(request, status, comment = '') {
    const { data, error } = await sb
      .from('requests')
      .update({ status, ...(comment ? { manager_comment: comment } : {}) })
      .eq('id', request.id)
      .eq('status', 'pending')
      .select();
    if (error) {
      showMessage(msg, error.message, 'error');
    } else {
      const m = decisionMessage(request.employee_name, status, data);
      showMessage(msg, m.text, m.kind);
    }
    await load();
  }

  await load();
}
