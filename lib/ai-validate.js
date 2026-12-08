// Pure checks around the AI call (ARCHITECTURE 5.7 and 5.8). The function never trusts the model.
import { MAX_REPLY_CHARS, policyText } from './ai-prompt.js';

export const MAX_MESSAGES = 6;
export const MAX_MESSAGE_CHARS = 500;
export const MAX_BODY_CHARS = 6000;

// Checks the request body. annualDays comes from the database, not from the browser.
// Returns { ok: true, value: { usedDays, messages } } or { ok: false, message }.
export function validateAskInput(body, annualDays) {
  const bad = (message) => ({ ok: false, message });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('The request is not valid.');

  const used = body.used_days;
  if (!(used === null || used === undefined || (Number.isInteger(used) && used >= 0))) {
    return bad('Days used must be a whole number, zero or higher.');
  }
  if (Number.isInteger(used) && used > annualDays) {
    return bad(`Days used cannot be more than your annual entitlement (${annualDays} days).`);
  }

  const msgs = body.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) return bad('Write a message first.');
  if (msgs.length > MAX_MESSAGES) return bad(`The conversation is limited to ${MAX_MESSAGES} messages. Reload the page to start again.`);
  const messages = [];
  for (const m of msgs) {
    if (!m || m.role !== 'user' || typeof m.text !== 'string') return bad('The request is not valid.');
    const text = m.text.trim();
    if (!text) return bad('Write a message first.');
    if (text.length > MAX_MESSAGE_CHARS) return bad(`Write a message of up to ${MAX_MESSAGE_CHARS} characters.`);
    messages.push({ role: 'user', text });
  }
  return { ok: true, value: { usedDays: Number.isInteger(used) ? used : null, messages } };
}

const WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
};

// Every number in a text: digits ("15,000" counts as 15000, "21.6" as 21.6) and number words ("nine").
export function numbersIn(text) {
  const t = String(text).replace(/(\d),(?=\d{3}\b)/g, '$1');
  const out = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  for (const w of t.toLowerCase().match(/[a-z]+/g) || []) {
    if (w in WORDS) out.push(WORDS[w]);
  }
  return out;
}

// The numbers the reply may contain: the facts, the policy wording, and 1 (start of a range).
export function allowedNumbers(facts, policy) {
  const set = new Set([1]);
  for (const v of Object.values(facts)) if (Number.isFinite(v)) set.add(v);
  const texts = [policyText(policy), policy.intro, policy.highlight, ...Object.values(policy.formula || {})];
  for (const t of texts) for (const n of numbersIn(t || '')) set.add(n);
  return set;
}

// Checks the parsed model output. Returns { ok: true, data } or { ok: false, reason } (reason is for the server log).
export function validateModelOutput(data, allowed) {
  if (!data || typeof data !== 'object') return { ok: false, reason: 'not_object' };
  const { reply, intent, used_days_mentioned, uncertain } = data;
  if (typeof reply !== 'string' || !reply.trim()) return { ok: false, reason: 'empty_reply' };
  if (reply.length > MAX_REPLY_CHARS) return { ok: false, reason: 'reply_too_long' };
  if (!['buy', 'sell', 'unknown'].includes(intent)) return { ok: false, reason: 'bad_intent' };
  if (!(used_days_mentioned === null || (Number.isInteger(used_days_mentioned) && used_days_mentioned >= 0))) {
    return { ok: false, reason: 'bad_used_days_mentioned' };
  }
  if (typeof uncertain !== 'boolean') return { ok: false, reason: 'bad_uncertain' };
  const unknown = numbersIn(reply).filter((n) => !allowed.has(n));
  if (unknown.length) return { ok: false, reason: `unknown_numbers:${unknown.join(',')}` };
  return { ok: true, data: { reply: reply.trim(), intent, used_days_mentioned, uncertain } };
}
