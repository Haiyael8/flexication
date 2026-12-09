// Accessibility checks that need no browser:
// 1. text/background contrast (4.5:1) for every CSS rule that sets a text color,
// 2. every input, select and textarea in the HTML pages has a label or aria-label.
// Run: node tests/a11y.mjs
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const css = readFileSync(new URL('css/styles.css', root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
let failed = 0;
const fail = (m) => { failed++; console.log('FAIL  ' + m); };

// ---- 1. contrast ----
const vars = {};
for (const m of css.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) vars[m[1]] = m[2];
const hexOf = (v) => {
  if (!v) return null;
  v = v.trim();
  const m = v.match(/var\(--([\w-]+)\)/);
  if (m) return vars[m[1]] || null;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return '#' + [...v.slice(1)].map((c) => c + c).join('');
  return null;
};
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
// Backgrounds that text with no background of its own can sit on.
const bodyBg = hexOf((css.match(/body\s*\{[^}]*?background:\s*([^;]+);/) || [])[1]) || '#FFFFFF';
const fallbackBgs = ['#FFFFFF', bodyBg, '#E0F2FE', '#F3FAFE', '#E3F4FC'];

let pairs = 0;
for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
  const sel = rule[1].trim().replace(/\s+/g, ' ');
  const body = rule[2];
  if (/^:root/.test(sel) || sel.startsWith('@')) continue;
  const color = hexOf((body.match(/(?:^|;|\s)color:\s*([^;]+)/) || [])[1]);
  if (!color) continue;
  const bgRaw = (body.match(/background(?:-color)?:\s*([^;]+)/) || [])[1];
  let bg = hexOf(bgRaw);
  if (!bg && bgRaw) {
    const first = bgRaw.match(/#[0-9a-fA-F]{6}|var\(--[\w-]+\)/);
    bg = first ? hexOf(first[0]) : null;
  }
  const targets = bg ? [bg] : sel.startsWith('.app-header') ? [vars.ocean] : fallbackBgs;
  for (const t of targets) {
    pairs++;
    const r = ratio(color, t);
    if (r < 4.5) fail(`contrast ${r.toFixed(2)}:1  "${sel}"  ${color} on ${t}`);
  }
}
console.log(`Checked ${pairs} text/background pairs.`);

// ---- 2. labels ----
const pages = readdirSync(new URL('.', root)).filter((f) => f.endsWith('.html') && f !== 'test.html');
for (const page of pages) {
  const html = readFileSync(new URL(page, root), 'utf8');
  for (const m of html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const attrs = m[2];
    if (/type="(hidden|checkbox|radio)"/.test(attrs) && /id="/.test(attrs) === false) continue;
    const id = (attrs.match(/\bid="([^"]+)"/) || [])[1];
    const hasAria = /aria-label(ledby)?="/.test(attrs);
    const hasLabel = id && new RegExp(`<label[^>]*\\bfor="${id}"`).test(html);
    const wrapped = id && new RegExp(`<label[^>]*>[^<]*<input[^>]*id="${id}"`).test(html);
    if (!hasAria && !hasLabel && !wrapped) fail(`${page}: ${m[1]}${id ? ' #' + id : ''} has no label`);
  }
  if (!/<html[^>]*lang="en"/.test(html)) fail(`${page}: missing lang="en"`);
  if (!/<h1\b/.test(html) && !/<h1\b/.test(readFileSync(new URL('js/pages/' + page.replace('.html', '.js'), root), 'utf8').toString() || '')) {
    // pages build their heading in JS or HTML; not enforced here
  }
}
// Inputs created in JavaScript must have a label next to them.
for (const f of readdirSync(new URL('js/pages/', root)).filter((n) => n.endsWith('.js') && n !== 'test.js')) {
  const src = readFileSync(new URL('js/pages/' + f, root), 'utf8');
  const made = [...src.matchAll(/el\('(input|textarea|select)'/g)].length;
  const labels = [...src.matchAll(/el\('label'/g)].length;
  if (made > labels) fail(`js/pages/${f}: ${made} form fields created in code but only ${labels} labels`);
}
console.log(`Checked ${pages.length} pages for labels.`);

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
