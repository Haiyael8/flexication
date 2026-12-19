import { initProtectedPage } from '../auth.js';
import { sb } from '../data-source.js';
import { calcEligibility, validateUsedDays, whyNotSell, rangeText } from '../../lib/eligibility.js';
import {
  dayValueGross, dayValueNet, monthlyDeduction, totalEstimate, validateSimulator, formatMoney,
} from '../../lib/pricing.js';
import {
  todayIsrael, isWindowOpen, isCounted, statusInfo, requestNumber, submitErrorText, managerEmailProblem, additionalManagerProblem,
} from '../../lib/rules.js';
import { askAi, AI_NOTICE } from '../ai-client.js';
import { askAi as askDemo, DEMO_NOTICE } from '../mock-ai.js';
import { el, showMessage, formatDate, formatDateRange, badge, typeBadge } from '../ui.js';
import { applyIcons, icon } from '../icons.js';

const $ = (id) => document.getElementById(id);

// Four steps. Steps 2 and 3 share a layout with the optional tools (simulator, AI interview) on the right.
const STEP_OF = { onboarding: 1, options: 2, request: 3, summary: 4 };

function setStep(n) {
  for (const li of $('steps').querySelectorAll('li')) {
    const step = Number(li.dataset.step);
    li.classList.toggle('is-done', step < n);
    li.classList.toggle('is-current', step === n);
    if (step === n) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
    const dot = li.querySelector('.step-dot');
    dot.replaceChildren(step < n ? icon('check') : String(step));
  }
}

// On "Your options" and "Your Request" the optional tools are floating icons that open as panels.
// On "Your options" the simulator starts open and the AI interview starts closed.
const PANELS = { sim: { card: 'card-sim', fab: 'fab-sim', focus: 'salary' }, ai: { card: 'card-ai', fab: 'fab-ai', focus: 'chat-input' } };

function closePanels() {
  for (const p of Object.values(PANELS)) {
    $(p.card).classList.remove('is-open');
    $(p.fab).setAttribute('aria-expanded', 'false');
    $(p.fab).classList.remove('is-active');
  }
  $('side-col').classList.remove('has-open');
  $('work').classList.remove('panel-open');
}

function togglePanel(which, { focus = true } = {}) {
  const p = PANELS[which];
  const open = !$(p.card).classList.contains('is-open');
  $(p.card).classList.toggle('is-open', open);
  $(p.fab).setAttribute('aria-expanded', String(open));
  $(p.fab).classList.toggle('is-active', open);
  const any = Object.values(PANELS).some((x) => $(x.card).classList.contains('is-open'));
  $('side-col').classList.toggle('has-open', any);
  $('work').classList.toggle('panel-open', any);
  fitToWindow();
  if (open && focus) $(p.focus).focus();
}

function setFloating(on) {
  $('work').classList.toggle('floating', on);
  $('fabs').hidden = !on;
  closePanels();
}

// Scales the page down just enough that the current screen fits the window height, so nothing needs scrolling.
// It never enlarges, and never goes below 65 percent. Measured at full size each time.
function fitToWindow() {
  const body = document.body;
  body.style.zoom = '1';
  const natural = document.documentElement.scrollHeight;
  const z = Math.max(0.65, Math.min(1, (window.innerHeight - 2) / natural));
  body.style.zoom = z < 1 ? String(Math.floor(z * 100) / 100) : '';
}

function showScreen(name) {
  for (const s of ['onboarding', 'options', 'request', 'summary']) $(`screen-${s}`).hidden = s !== name;
  const inWork = name === 'options' || name === 'request';
  $('work').hidden = !inWork;
  setFloating(inWork);
  $('work').classList.toggle('panels-top', name === 'options');
  if (name === 'options') togglePanel('sim', { focus: false });
  if (inWork) $('work-main').prepend($('steps'));
  else document.querySelector('main').insertBefore($('steps'), $('screen-onboarding'));
  $('steps').hidden = false;
  setStep(STEP_OF[name]);
  $(`h-${name}`)?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  fitToWindow();
}

function setError(inputId, text) {
  const input = $(inputId);
  $(`${inputId}-error`).textContent = text || '';
  if (text) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

async function main() {
  const ctx = await initProtectedPage();
  if (!ctx) return;
  const { profile } = ctx;
  const annual = profile.annual_days;
  const status = $('status');
  applyIcons();

  let policy;
  try {
    policy = await fetch('data/policy.json').then((r) => r.json());
  } catch {
    showMessage(status, 'Could not load the policy. Serve the site over http (for example: npx serve).', 'error');
    return;
  }

  const today = todayIsrael();
  const [winRes, reqRes] = await Promise.all([
    sb.from('windows').select('*').order('start_date'),
    sb.from('requests').select('*').eq('employee_email', profile.email).order('created_at', { ascending: false }),
  ]);
  const windows = winRes.data || [];
  let requests = reqRes.data || [];
  const winOf = (r) => windows.find((w) => w.id === r.window_id);
  const openWindowFor = (type) => windows.find((w) => w.type === type && isWindowOpen(w, today)) || null;

  const state = { used: null, dayValue: null, type: null };

  // ---------- Step 4: Confirmation and next steps ----------
  function showSummary(req) {
    const win = winOf(req);
    $('s-number').textContent = requestNumber(req.id);
    $('s-approver').textContent = req.manager_email;
    $('s-senior-row').hidden = !req.senior_manager_email;
    $('s-senior').textContent = req.senior_manager_email || '';
    $('s-sent-to').textContent = req.senior_manager_email ? 'Approving and additional managers' : 'Approving manager';
    $('s-type').replaceChildren(typeBadge(win.type));
    $('s-days').textContent = `${req.days} ${req.days === 1 ? 'day' : 'days'}`;
    $('s-window').textContent = formatDateRange(win.start_date, win.end_date);
    const total = req.estimated_total_gross;
    const hasTotal = Number.isFinite(total);
    const buy = win.type === 'buy';
    $('s-total-label').hidden = !hasTotal;
    $('s-total').hidden = !hasTotal;
    $('s-total-note').hidden = false;
    $('s-total-label').textContent = buy ? 'Estimated total cost (Gross)' : 'Estimated total payment (Gross)';
    if (hasTotal) $('s-total').textContent = formatMoney(total);
    if (buy) {
      $('s-total-note').textContent = hasTotal
        ? `This estimated cost will be divided over 5 payslips (about ${formatMoney(monthlyDeduction(total))} per payslip).`
        : 'The cost will be divided over 5 payslips.';
    } else {
      $('s-total-note').textContent = hasTotal
        ? 'This estimated payment will be paid to you in your December payslip.'
        : 'The payment will be made in your December payslip.';
    }
    $('s-status').replaceChildren(badge(statusInfo(req, win, today)));
    showScreen('summary');
  }

  // ---------- Step 1: General, About Flexication Benefit ----------
  $('policy-title').textContent = policy.title;
  $('policy-intro').replaceChildren(policy.intro, el('strong', { class: 'emph emph-line', text: policy.highlight }));
  const policySections = () =>
    policy.sections.map((s) =>
      el('section', {}, el('h3', { text: s.heading }), el('ul', {}, ...s.paragraphs.map((p) => (p.startsWith('**') && p.endsWith('**') ? el('li', {}, el('strong', { text: p.slice(2, -2) })) : el('li', { text: p }))))),
    );
  $('policy-sections').append(...policySections());

  // ---------- Helpful information (step 2, left banner) ----------
  const HELP = {
    payslip: {
      title: 'My payslip',
      build: () => [
        el('p', { text: 'In the full product this opens your latest payslip in the payroll system.' }),
        el('p', { class: 'small', text: 'This prototype is not connected to payroll.' }),
      ],
    },
    example: {
      title: 'Payslip example',
      build: () => [
        el('img', { class: 'slip-img', src: 'img/payslip-example.jpg', alt: 'Example of a monthly payslip. The tax bracket and the vacation days balance are highlighted in yellow.' }),
      ],
    },
    policy: {
      title: 'Vacation days general policy',
      build: () => [
        el('p', { text: "In the full product this opens the company's full vacation days policy, beyond the Flexication benefit policy." }),
      ],
    },
  };
  const helpDialog = $('help-dialog');
  for (const button of document.querySelectorAll('[data-help]')) {
    button.addEventListener('click', () => {
      const h = HELP[button.dataset.help];
      $('help-title').textContent = h.title;
      $('help-body').replaceChildren(...h.build());
      helpDialog.showModal();
    });
  }
  $('help-close').addEventListener('click', () => helpDialog.close());
  helpDialog.addEventListener('click', (event) => {
    if (event.target === helpDialog) helpDialog.close();
  });

  // Only the submission windows open today (from the windows table), grouped by type.
  const openNow = windows.filter((w) => isWindowOpen(w, today));
  const windowLine = (w) => el('li', { text: formatDateRange(w.start_date, w.end_date) });
  const groups = ['buy', 'sell'].flatMap((type) => {
    const list = openNow.filter((w) => w.type === type);
    return list.length ? [el('h3', { text: type === 'buy' ? 'Buy' : 'Sell' }), el('ul', { class: 'windows-list' }, ...list.map(windowLine))] : [];
  });
  $('windows-list').replaceChildren(...groups);
  $('no-window-note').hidden = openNow.length > 0;

  $('accept').addEventListener('change', () => {
    $('to-options').disabled = !$('accept').checked;
  });
  $('to-options').addEventListener('click', () => {
    if ($('accept').checked) showScreen('options');
  });

  // ---------- Step 2: Your options ----------
  $('annual-note').textContent = `Your annual entitlement: ${annual} days`;
  $('used').setAttribute('aria-describedby', 'annual-note used-error');
  // Demo mode: pre-written replies (js/mock-ai.js) for presentations when the AI service is a risk.
  // Saved in this browser only. The card shows a "Demo" label so it is never mistaken for the live AI.
  const DEMO_KEY = 'flexication-ai-demo';
  const demoOn = () => $('demo-mode').checked;
  function applyDemoMode() {
    $('ai-notice').textContent = demoOn() ? DEMO_NOTICE : AI_NOTICE;
    $('card-ai').classList.toggle('demo', demoOn());
  }
  $('demo-mode').checked = localStorage.getItem(DEMO_KEY) === '1';
  $('demo-mode').addEventListener('change', () => {
    localStorage.setItem(DEMO_KEY, demoOn() ? '1' : '0');
    applyDemoMode();
  });
  applyDemoMode();

  function updateOptions() {
    const raw = $('used').value;
    const v = validateUsedDays(raw, annual);
    state.used = null;
    setError('used', raw.trim() === '' || v.ok ? '' : v.error);
    if (v.ok) state.used = v.value;

    $('options-card').hidden = state.used === null;
    $('to-request').disabled = true;
    if (state.used === null) return;

    const e = calcEligibility(annual, state.used);
    $('elig-buy').textContent = rangeText(e.maxBuy);
    $('elig-sell').textContent = rangeText(e.maxSell);
    const canAny = e.maxBuy > 0 || e.maxSell > 0;
    $('elig-why').textContent = !canAny
      ? 'You are not eligible to buy or sell with these numbers.'
      : e.maxSell > 0 ? '' : `Selling: ${whyNotSell(annual, state.used)}`;
    $('to-request').disabled = !canAny;
    fitToWindow();
  }
  $('used').addEventListener('input', updateOptions);
  $('back-general').addEventListener('click', () => showScreen('onboarding'));
  $('to-request').addEventListener('click', () => {
    updateOptions();
    if ($('to-request').disabled) return;
    prepareRequest();
    showScreen('request');
  });

  // ---------- Optional tool: Vacation Days Cost Simulator ----------
  function readSim() {
    return validateSimulator({ salary: $('salary').value, workPercent: $('workpct').value, taxPercent: $('tax').value });
  }

  function updateSimulator() {
    const sim = readSim();
    for (const [field, id] of [['salary', 'salary'], ['workPercent', 'workpct'], ['taxPercent', 'tax']]) {
      setError(id, sim.errors[field] && $(id).value.trim() !== '' ? sim.errors[field] : '');
    }
    const base = !sim.errors.salary && !sim.errors.workPercent;
    const { salary, workPercent, taxPercent } = sim.values;
    const gross = base ? dayValueGross(salary, workPercent) : null;
    const net = base && !sim.errors.taxPercent ? dayValueNet(gross, taxPercent) : null;
    state.dayValue = gross === null ? null : { gross, net };
    $('sim-gross').textContent = gross === null ? '-' : formatMoney(gross);
    $('sim-net').textContent = net === null ? '-' : formatMoney(net);
    $('sim-extra').textContent = gross === null ? '-' : formatMoney(monthlyDeduction(gross));
  }
  for (const id of ['salary', 'workpct', 'tax']) $(id).addEventListener('input', updateSimulator);
  $('tax').addEventListener('change', updateSimulator);

  // ---------- Optional tool: AI interview (OpenAI, or Gemini as fallback, through /api/ask) ----------
  const chat = $('chat');
  const bubble = (kind, text) => {
    chat.append(el('div', { class: `bubble ${kind}`, text }));
    chat.scrollTop = chat.scrollHeight;
  };
  bubble('ai', 'Hi! Tell me if you are thinking about buying or selling vacation days, and I will explain what the policy allows.');
  const messages = [];
  $('chat-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('chat-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    messages.push({ role: 'user', text });
    bubble('user', text);
    $('chat-send').disabled = true;
    $('chat-send').textContent = 'Sending...';
    // The function accepts up to 6 messages, so only the latest 6 are sent.
    const recent = messages.slice(-6);
    const result = demoOn()
      ? await askDemo({ annualDays: annual, usedDays: state.used, messages: recent, formula: policy.formula, dayValue: state.dayValue })
      : await askAi({ usedDays: state.used, messages: recent });
    $('chat-send').disabled = false;
    $('chat-send').textContent = 'Send';
    if (!result.ok) {
      messages.pop();
      bubble('sys', result.message);
      return;
    }
    bubble('ai', result.data.reply);
    const said = result.data.used_days_mentioned;
    if (said !== null && state.used !== null && said !== state.used) {
      bubble('sys', `You wrote ${said} days used, but the field says ${state.used}. The field is used.`);
    }
    if (result.data.uncertain) bubble('sys', 'The assistant is not certain. Please check the policy on the first step.');
  });

  // ---------- Step 3: Your Buy or Sell Request ----------
  function availability(type) {
    const e = calcEligibility(annual, state.used);
    const max = type === 'buy' ? e.maxBuy : e.maxSell;
    const win = openWindowFor(type);
    if (max <= 0) {
      return { ok: false, max, reason: type === 'buy' ? 'Not eligible to buy.' : whyNotSell(annual, state.used) || 'Not eligible to sell.' };
    }
    if (!win) return { ok: false, max, reason: `No ${type} window is open right now.` };
    return { ok: true, max, win, reason: `Window open until ${formatDate(win.end_date)}.` };
  }

  // The list of days depends on the choice: 1 up to the maximum for Buy or for Sell. No typing needed.
  function fillDays(max) {
    $('days').replaceChildren(
      el('option', { value: '', text: 'Select number of days' }),
      ...Array.from({ length: max }, (_, i) => el('option', { value: String(i + 1), text: `${i + 1} ${i === 0 ? 'day' : 'days'}` })),
    );
    $('days').value = '';
  }

  // One decision at a time: choose Buy or Sell, then the number of days, then approval and submit.
  function prepareRequest() {
    state.type = null;
    fillDays(0);
    $('declare').checked = false;
    showMessage($('msg-confirm'), '');
    for (const type of ['buy', 'sell']) {
      const a = availability(type);
      $(`${type}-range`).textContent = rangeText(a.max);
      $(`pick-${type}`).disabled = !a.ok;
      $(`${type}-note`).textContent = a.reason;
      $(`choice-${type}`).dataset.selected = 'false';
      $(`pick-${type}`).setAttribute('aria-pressed', 'false');
      $(`pick-${type}`).replaceChildren(type === 'buy' ? 'Buy' : 'Sell');
      $(`change-${type}`).hidden = true;
    }
    refreshRequest();
  }

  // Buy and Sell are mutually exclusive: choosing one locks the other until "Change choice".
  function pick(type) {
    if (state.type) return;
    state.type = type;
    const other = type === 'buy' ? 'sell' : 'buy';
    const label = type === 'buy' ? 'Buy' : 'Sell';
    $(`choice-${type}`).dataset.selected = 'true';
    $(`pick-${type}`).setAttribute('aria-pressed', 'true');
    $(`pick-${type}`).replaceChildren(icon('check'), label);
    $(`change-${type}`).hidden = false;
    $(`choice-${other}`).dataset.selected = 'false';
    $(`pick-${other}`).disabled = true;
    $(`${other}-note`).textContent = `Not available while ${label} is selected.`;
    fillDays(availability(type).max);
    refreshRequest();
    $('days').focus();
  }
  $('pick-buy').addEventListener('click', () => pick('buy'));
  $('pick-sell').addEventListener('click', () => pick('sell'));
  $('change-buy').addEventListener('click', prepareRequest);
  $('change-sell').addEventListener('click', prepareRequest);
  $('back-options').addEventListener('click', () => showScreen('options'));

  function chosenDays() {
    if (!state.type) return { ok: false };
    const a = availability(state.type);
    const raw = $('days').value.trim();
    if (raw === '') return { ok: false, empty: true, max: a.max };
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > a.max) {
      return { ok: false, max: a.max, error: `Choose a whole number from 1 to ${a.max}.` };
    }
    return { ok: true, value: Number(raw), max: a.max };
  }

  // The approving manager is required, the additional one is optional; neither can be the employee.
  const managerOk = () => managerEmailProblem($('mgr').value, profile.email, true) === '';
  const seniorProblem = () => additionalManagerProblem($('senior').value, profile.email, $('mgr').value);
  const seniorOk = () => seniorProblem() === '';

  // Shows only what the user needs next, and says what is still missing before Submit.
  function refreshRequest() {
    const type = state.type;
    $('days-card').hidden = !type;
    const d = chosenDays();
    setError('days', d.error || '');
    const wasHidden = $('approval-card').hidden;
    $('approval-card').hidden = !d.ok;
    $('submit-card').hidden = !d.ok;
    // The next decision appears below: bring it into view so the user never has to look for it.
    if (d.ok && wasHidden) $('approval-card').scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    setError('senior', seniorProblem()); // depends on both fields

    const missing = [];
    if (!managerOk()) missing.push('enter your approving manager');
    if (!seniorOk()) missing.push('fix the additional manager email');
    if (!$('declare').checked) missing.push('confirm that the details are correct');
    $('submit-hint').textContent = d.ok && missing.length ? `To submit: ${missing.join(', ')}.` : '';
    $('submit').disabled = !(d.ok && missing.length === 0);
    fitToWindow();
  }
  $('days').addEventListener('change', refreshRequest);

  $('mgr').addEventListener('input', () => {
    setError('mgr', $('mgr').value.trim() === '' ? '' : managerEmailProblem($('mgr').value, profile.email, true));
    refreshRequest();
  });
  $('senior').addEventListener('input', () => {
    refreshRequest();
  });
  $('declare').addEventListener('change', refreshRequest);

  $('submit').addEventListener('click', async () => {
    const d = chosenDays();
    if (!d.ok || !managerOk() || !seniorOk() || !$('declare').checked) return;
    const a = availability(state.type);
    if (!a.ok) {
      showMessage($('msg-confirm'), a.reason, 'error');
      return;
    }
    $('submit').disabled = true;
    // A request may have been sent from another tab since this page opened: show it instead.
    const latest = await sb.from('requests').select('*').eq('employee_email', profile.email).order('created_at', { ascending: false });
    if (!latest.error) {
      requests = latest.data || [];
      const already = requests.find((r) => isCounted(r, winOf(r), today));
      if (already) {
        showSummary(already);
        showMessage($('status'), 'You already submitted a request this year. Here are its details.', 'info');
        return;
      }
    }
    const senior = $('senior').value.trim().toLowerCase();
    const { error } = await sb.from('requests').insert({
      window_id: a.win.id,
      request_year: a.win.window_year,
      employee_email: profile.email,
      employee_name: profile.full_name,
      annual_days: annual,
      used_days: state.used,
      days: d.value,
      manager_email: $('mgr').value.trim().toLowerCase(),
      senior_manager_email: senior || null,
      declaration_accepted: true,
      estimated_total_gross: state.dayValue ? totalEstimate(d.value, state.dayValue.gross) : null,
    });
    if (error) {
      // The database names the reason (once_a_year, window_closed, days_out_of_range, manager_is_self).
      showMessage($('msg-confirm'), submitErrorText(error), 'error');
      $('submit').disabled = false;
      return;
    }
    const fresh = await sb.from('requests').select('*').eq('employee_email', profile.email).order('created_at', { ascending: false });
    requests = fresh.data || [];
    const counted = requests.find((r) => isCounted(r, winOf(r), today));
    showSummary(counted || requests[0]);
  });

  $('fab-sim').addEventListener('click', () => togglePanel('sim'));
  $('fab-ai').addEventListener('click', () => togglePanel('ai'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePanels();
  });
  window.addEventListener('resize', fitToWindow);

  // ---------- Start ----------
  updateOptions();
  updateSimulator();
  const counted = requests.find((r) => isCounted(r, winOf(r), today));
  if (counted) {
    showSummary(counted);
  } else {
    const last = requests[0];
    if (last && last.status === 'rejected') {
      const banner = $('rejected-banner');
      banner.textContent = `Your previous request ${requestNumber(last.id)} was rejected. You can submit a new request this year.${last.manager_comment ? ` Manager's comments: ${last.manager_comment}` : ''}`;
      banner.hidden = false;
    }
    showScreen('onboarding');
  }
}

main();
