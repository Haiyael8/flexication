// AI interview (ARCHITECTURE 5). Verifies the user, reads the annual entitlement from the database,
// recalculates eligibility with the same code as the browser, asks the AI model, and checks the answer.
// Provider: OpenAI when OPENAI_API_KEY is set, otherwise Gemini (GEMINI_API_KEY).
// The model only phrases the answer: every number comes from lib/eligibility.js or the policy.
import policy from '../data/policy.json' with { type: 'json' };
import { buildFacts, buildSystemInstruction, buildInput } from '../lib/ai-prompt.js';
import { validateAskInput, validateModelOutput, allowedNumbers, MAX_BODY_CHARS } from '../lib/ai-validate.js';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const ATTEMPT_TIMEOUT_MS = 20000;
const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-6.1-terra';

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    intent: { type: 'string', enum: ['buy', 'sell', 'unknown'] },
    used_days_mentioned: { type: ['integer', 'null'] },
    uncertain: { type: 'boolean' },
  },
  required: ['reply', 'intent', 'used_days_mentioned', 'uncertain'],
  additionalProperties: false,
};

function allowedOrigins() {
  return (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function send(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json').send(JSON.stringify(body));
}

function fail(res, status, error, message) {
  send(res, status, { ok: false, error, message });
}

const supabase = () => ({ base: process.env.SUPABASE_URL, key: process.env.SUPABASE_PUBLISHABLE_KEY });

// Returns the signed-in user's email, or null.
async function verifyUser(token) {
  const { base, key } = supabase();
  if (!base || !key) return null;
  try {
    const r = await fetch(`${base}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const user = await r.json();
    return typeof user.email === 'string' ? user.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

// Reads the annual entitlement with the user's own token, so the database permissions (RLS) apply.
// Returns a whole number, or null when the user has no row in employees.
async function annualDaysOf(token, email) {
  const { base, key } = supabase();
  try {
    const url = `${base}/rest/v1/employees?select=annual_days&email=eq.${encodeURIComponent(email)}`;
    const r = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const rows = await r.json();
    return Number.isInteger(rows[0]?.annual_days) ? rows[0].annual_days : null;
  } catch {
    return null;
  }
}

const openaiKey = () => (process.env.OPENAI_API_KEY || '').trim();
const useOpenAI = () => Boolean(openaiKey());
const apiKey = () => (useOpenAI() ? openaiKey() : (process.env.GEMINI_API_KEY || '').trim());
const providerName = () => (useOpenAI() ? 'openai' : 'gemini');

// Server log only (Vercel runtime logs), never sent to the browser. The key is removed from the text.
function logFailure(stage, detail) {
  const key = apiKey();
  let text = String(detail);
  if (key) text = text.split(key).join('[key]');
  console.error(`${providerName()}_failure stage=${stage} ${text.slice(0, 600)}`);
}

// Request for each provider. Both ask for JSON that matches RESPONSE_SCHEMA.
function buildRequest(model, systemInstruction, input) {
  if (useOpenAI()) {
    return {
      url: OPENAI_URL,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
      body: {
        model,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: input },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'flexication_reply', strict: true, schema: RESPONSE_SCHEMA },
        },
      },
    };
  }
  return {
    url: GEMINI_URL,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey() },
    body: {
      model,
      system_instruction: systemInstruction,
      input,
      response_format: { type: 'text', mime_type: 'application/json', schema: RESPONSE_SCHEMA },
    },
  };
}

// The only place that talks to the model, so the URL or model changes in one spot.
async function callModelOnce(model, systemInstruction, input) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  try {
    const req = buildRequest(model, systemInstruction, input);
    const r = await fetch(req.url, {
      method: 'POST',
      signal: controller.signal,
      headers: req.headers,
      body: JSON.stringify(req.body),
    });
    if (r.status === 429) return { rateLimited: true };
    if (!r.ok) {
      logFailure('http', `model=${model} status=${r.status} body=${await r.text()}`);
      return { failed: true, retry: r.status >= 500 };
    }
    return { json: await r.json() };
  } catch (err) {
    logFailure('request', `model=${model} ${err.name}: ${err.message}`);
    return { failed: true, retry: true };
  } finally {
    clearTimeout(timer);
  }
}

// One retry on overload (5xx) or timeout, with the fallback model when it is set.
// A rate limit (429) is retried only on a different fallback model, which has its own quota.
async function callModel(systemInstruction, input) {
  const env = (name) => (process.env[name] || '').trim();
  const main = useOpenAI()
    ? env('OPENAI_MODEL') || DEFAULT_OPENAI_MODEL
    : env('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
  const fallback = (useOpenAI() ? env('OPENAI_FALLBACK_MODEL') : env('GEMINI_FALLBACK_MODEL')) || main;
  const first = await callModelOnce(main, systemInstruction, input);
  const retry = (first.failed && first.retry) || (first.rateLimited && fallback !== main);
  if (!retry) return first;
  await new Promise((r) => setTimeout(r, 800));
  return callModelOnce(fallback, systemInstruction, input);
}

function extractText(interaction) {
  const choice = interaction.choices?.[0]?.message;
  if (choice) return typeof choice.content === 'string' ? choice.content : '';
  if (typeof interaction.output_text === 'string') return interaction.output_text;
  const parts = [];
  for (const step of interaction.steps || interaction.outputs || []) {
    if (step.type === 'text' && typeof step.text === 'string') parts.push(step.text);
    for (const c of step.content || []) {
      if (c.type === 'text' && typeof c.text === 'string') parts.push(c.text);
    }
  }
  return parts.join('');
}

function israelYear() {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric' }).format(new Date()));
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && allowedOrigins().includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return fail(res, 405, 'method_not_allowed', 'Use POST.');

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const email = token ? await verifyUser(token) : null;
  if (!email) return fail(res, 401, 'unauthorized', 'Sign in to use this service.');

  // Body: Vercel parses JSON for us. Size is checked on the parsed value.
  let body = req.body;
  if (typeof body === 'string') {
    if (body.length > MAX_BODY_CHARS) return fail(res, 400, 'bad_input', 'The request is too long.');
    try {
      body = JSON.parse(body);
    } catch {
      return fail(res, 400, 'bad_input', 'The request is not valid.');
    }
  } else if (JSON.stringify(body ?? null).length > MAX_BODY_CHARS) {
    return fail(res, 400, 'bad_input', 'The request is too long.');
  }

  const annualDays = await annualDaysOf(token, email);
  if (annualDays === null) return fail(res, 401, 'unauthorized', 'No permission. Your user is not in the employee list.');

  const input = validateAskInput(body, annualDays);
  if (!input.ok) return fail(res, 400, 'bad_input', input.message);

  const unavailable = () =>
    fail(res, 502, 'ai_unavailable', 'The AI service is not available right now. You can continue without it.');
  if (!apiKey()) {
    logFailure('config', 'OPENAI_API_KEY and GEMINI_API_KEY are empty');
    return unavailable();
  }

  const facts = buildFacts(annualDays, input.value.usedDays, israelYear());
  const out = await callModel(buildSystemInstruction(policy, facts), buildInput(input.value.messages));
  if (out.rateLimited) return fail(res, 429, 'rate_limited', 'Too many requests. Try again in a minute.');
  if (out.failed) return unavailable();

  let parsed;
  try {
    parsed = JSON.parse(extractText(out.json));
  } catch {
    logFailure('parse', JSON.stringify(out.json));
    return unavailable();
  }
  const checked = validateModelOutput(parsed, allowedNumbers(facts, policy));
  if (!checked.ok) {
    logFailure('validate', `${checked.reason} ${JSON.stringify(parsed)}`);
    return unavailable();
  }
  return send(res, 200, { ok: true, data: checked.data });
}
