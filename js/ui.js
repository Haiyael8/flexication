import { dateIsrael } from '../lib/rules.js';
import { icon } from './icons.js';

// Shows a message in an aria-live element. kind: 'error' | 'ok' | 'info'. Empty text clears it.
export function showMessage(el, text, kind = 'info') {
  el.textContent = text;
  el.className = text ? `message ${kind}` : 'message';
}

// Builds a DOM element safely (text is never parsed as HTML).
// props: class, text, on* handlers, and any other value becomes an attribute (false/null skips it).
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// 'YYYY-MM-DD' -> '02 Nov 2026'
export function formatDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// Date range on one line: '04 Dec to 31 Dec 2026' (the year once when both dates share it),
// otherwise '20 Dec 2026 to 05 Jan 2027'.
export function formatDateRange(startIso, endIso) {
  if (startIso.slice(0, 4) !== endIso.slice(0, 4)) return `${formatDate(startIso)} to ${formatDate(endIso)}`;
  const dayMonth = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  return `${dayMonth(startIso)} to ${dayMonth(endIso)} ${endIso.slice(0, 4)}`;
}

export function formatTimestamp(isoTimestamp) {
  return formatDate(dateIsrael(isoTimestamp));
}

// A status label: always a word, never colour alone.
export function badge(info) {
  return el('span', { class: `badge badge-${info.key}`, text: info.label });
}

export function typeBadge(type) {
  return el('span', { class: `badge badge-${type}`, text: type === 'buy' ? 'Buy' : 'Sell' });
}

export function renderHeader(headerEl, profile, onSignOut) {
  headerEl.textContent = '';
  headerEl.append(el('a', { class: 'brand', href: 'index.html', text: 'Flexication' }));
  if (!profile) return;
  // Managers and HR are employees too: a link between their own screen and the request screen.
  const here = window.location.pathname.split('/').pop() || 'index.html';
  const links = [];
  if (profile.role === 'manager' || profile.role === 'hr') {
    const home = profile.role === 'hr' ? ['hr.html', 'HR administration'] : ['manager.html', 'Approvals'];
    const target = here === 'employee.html' ? home : ['employee.html', 'My request'];
    links.push(el('a', { class: 'header-link', href: target[0], text: target[1] }));
  }
  headerEl.append(
    el(
      'div',
      { class: 'user-area' },
      ...links,
      el('span', { class: 'user-name' }, icon('user'), profile.full_name),
      el('span', { class: 'role-badge', text: profile.role === 'hr' ? 'HR' : profile.role }),
      el('button', { type: 'button', class: 'btn btn-outline', onclick: onSignOut, text: 'Sign out' }),
    ),
  );
}

// Demo control (Milestone 7): a bar above the header while the demo admin is signed in as a demo user.
export function renderDemoBanner(headerEl, profile) {
  const bar = el('div', { class: 'demo-banner', role: 'region', 'aria-label': 'Demo mode' },
    el('span', { text: `Demo mode: you are signed in as ${profile.full_name} (${profile.role === 'hr' ? 'HR' : profile.role}).` }),
    el('a', { class: 'demo-banner-link', href: 'demo.html', text: 'Back to demo control' }));
  headerEl.before(bar);
}

export function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

export function avatar(name) {
  return el('span', { class: 'avatar', 'aria-hidden': 'true', text: initials(name) });
}

// Date and time in Israel, e.g. "07 Dec 2026, 14:05".
export function formatDateTime(isoTimestamp) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(isoTimestamp));
  return `${formatTimestamp(isoTimestamp)}, ${time}`;
}
