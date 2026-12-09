// Employee CSV import (needs PapaParse from the page) and payroll report export.
import { requestNumber } from '../lib/rules.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['employee', 'manager', 'hr'];
export const EMPLOYEE_COLUMNS = ['email', 'full_name', 'role', 'annual_days'];
export const MAX_ANNUAL_DAYS = 60; // same limit as the employees_annual_days_max constraint
export const MAX_FILE_BYTES = 1024 * 1024;

// Returns an error message for a file that should not be read, or null.
export function checkCsvFile(file) {
  if (!/\.csv$/i.test(file.name)) return 'Choose a .csv file.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_FILE_BYTES) return 'The file is larger than 1 MB.';
  return null;
}

export function parseCsvFile(file) {
  return new Promise((resolve, reject) => {
    window.Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      encoding: 'UTF-8',
      transformHeader: (h) => h.replace(/^﻿/, '').trim().toLowerCase(),
      complete: (res) => resolve(res),
      error: (e) => reject(e),
    });
  });
}

// Checks every row. Returns { valid: [...], rejected: [{ line, email, reason }] }.
// currentEmail: the signed-in HR user. A row that removes their own HR role is rejected,
// so HR cannot lock themselves out (the database blocks it too).
export function validateEmployeeRows(rows, headers, { currentEmail = '' } = {}) {
  const missing = EMPLOYEE_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length) return { fatal: `Missing columns: ${missing.join(', ')}.`, valid: [], rejected: [] };

  const valid = [];
  const rejected = [];
  const seen = new Set();
  if (!rows.length) return { fatal: 'The file has no employee rows.', valid: [], rejected: [] };
  rows.forEach((r, i) => {
    const line = i + 2; // line 1 is the header
    const email = String(r.email || '').trim().toLowerCase();
    const name = String(r.full_name || '').trim();
    const role = String(r.role || '').trim().toLowerCase();
    const daysText = String(r.annual_days || '').trim();
    let reason = null;
    if (!EMAIL_RE.test(email)) reason = 'Invalid email.';
    else if (seen.has(email)) reason = 'Duplicate email in the file.';
    else if (!name) reason = 'Missing full name.';
    else if (!ROLES.includes(role)) reason = 'Role must be employee, manager or hr.';
    else if (!/^\d+$/.test(daysText) || Number(daysText) > MAX_ANNUAL_DAYS)
      reason = `Annual days must be a whole number from 0 to ${MAX_ANNUAL_DAYS}.`;
    else if (currentEmail && email === currentEmail.toLowerCase() && role !== 'hr')
      reason = 'You cannot remove your own HR role.';
    if (reason) {
      rejected.push({ line, email, reason });
      return;
    }
    seen.add(email);
    valid.push({ email, full_name: name, role, annual_days: Number(daysText) });
  });
  return { valid, rejected };
}

// Text that starts with = + - @ (or a tab/CR) is read as a formula by Excel. A leading ' makes it plain text.
export const neutralizeFormula = (v) => {
  const s = String(v ?? '');
  return '=+-@\t\r'.includes(s.charAt(0)) && s !== '' ? "'" + s : s;
};

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// rows: approved requests with windows { type }. Buy: +days. Sell: -days. Salary data stays in the HR system of record.
export function buildPayrollCsv(rows) {
  const header = ['request_id', 'employee_email', 'request_type', 'days_signed'];
  const lines = rows.map((r) => {
    const type = r.windows.type;
    const daysSigned = type === 'buy' ? r.days : -r.days;
    return [requestNumber(r.id), neutralizeFormula(r.employee_email), type, daysSigned]
      .map(csvCell)
      .join(',');
  });
  return '﻿' + [header.join(','), ...lines].join('\r\n') + '\r\n';
}

export function downloadCsv(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
