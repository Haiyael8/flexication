// Milestone 1 walking skeleton: verifies the user's JWT, sends a FIXED demo input to Gemini
// and returns a fixed JSON shape. No personal data is ever sent to the model.

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const MODEL_TIMEOUT_MS = 20000;

// Fixed demo facts and message (demo data only).
const FIXED_INPUT = 'I am thinking about selling a few vacation days.';
const SYSTEM_INSTRUCTION = [
  'You are a friendly assistant for a vacation-days benefit demo. Answer in simple English.',
  'Facts (the only numbers you may quote): annual entitlement 23 days, days used 10, maximum days to sell 4.',
  'You do not approve, reject or decide anything. If information is missing, say so and set uncertain to true.',
  'Keep the reply under 300 characters.',
].join('\n');

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    intent: { type: 'string', enum: ['buy', 'sell', 'unknown'] },
    used_days_mentioned: { type: ['integer', 'null'] },
    uncertain: { type: 'boolean' },
  },
  required: ['reply', 'intent', 'used_days_mentioned', 'uncertain'],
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

async function verifyUser(token) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key) return false;
  try {
    const r = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
    });
    return r.ok;
  } catch {
    return false;
  }
}

const apiKey = () => (process.env.GEMINI_API_KEY || '').trim();

// Server log only (Vercel runtime logs), never sent to the browser. The key is removed from the text.
function logFailure(stage, detail) {
  const key = apiKey();
  let text = String(detail);
  if (key) text = text.split(key).join('[key]');
  console.error(`gemini_failure stage=${stage} ${text.slice(0, 600)}`);
}

// The only place that talks to Gemini, so the URL or model changes in one spot.
async function callModel(input) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const r = await fetch(GEMINI_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey(),
      },
      body: JSON.stringify({
        model: (process.env.GEMINI_MODEL || '').trim() || 'gemini-3.6-flash',
        system_instruction: SYSTEM_INSTRUCTION,
        input,
        response_format: { type: 'text', mime_type: 'application/json', schema: RESPONSE_SCHEMA },
      }),
    });
    if (r.status === 429) return { rateLimited: true };
    if (!r.ok) {
      logFailure('http', `status=${r.status} body=${await r.text()}`);
      return { failed: true };
    }
    return { json: await r.json() };
  } catch (err) {
    logFailure('request', `${err.name}: ${err.message}`);
    return { failed: true };
  } finally {
    clearTimeout(timer);
  }
}

function extractText(interaction) {
  if (typeof interaction.output_text === 'string') return interaction.output_text;
  const parts = [];
  for (const step of interaction.steps || []) {
    if (step.type !== 'model_output') continue;
    for (const c of step.content || []) {
      if (c.type === 'text' && typeof c.text === 'string') parts.push(c.text);
    }
  }
  return parts.join('');
}

function validate(data) {
  if (!data || typeof data !== 'object') return null;
  const { reply, intent, used_days_mentioned, uncertain } = data;
  if (typeof reply !== 'string' || !reply.trim() || reply.length > 600) return null;
  if (!['buy', 'sell', 'unknown'].includes(intent)) return null;
  if (!(used_days_mentioned === null || Number.isInteger(used_days_mentioned))) return null;
  if (typeof uncertain !== 'boolean') return null;
  return { reply, intent, used_days_mentioned, uncertain };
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
  if (!token || !(await verifyUser(token))) {
    return fail(res, 401, 'unauthorized', 'Sign in to use this service.');
  }

  const unavailable = () =>
    fail(res, 502, 'ai_unavailable', 'The AI service is not available right now. You can continue without it.');

  if (!apiKey()) {
    logFailure('config', 'GEMINI_API_KEY is empty');
    return unavailable();
  }
  const out = await callModel(FIXED_INPUT);
  if (out.rateLimited) return fail(res, 429, 'rate_limited', 'Too many requests. Try again in a minute.');
  if (out.failed) return unavailable();

  let parsed;
  try {
    parsed = JSON.parse(extractText(out.json));
  } catch {
    logFailure('parse', JSON.stringify(out.json));
    return unavailable();
  }
  const data = validate(parsed);
  if (!data) {
    logFailure('validate', JSON.stringify(parsed));
    return unavailable();
  }
  return send(res, 200, { ok: true, data });
}
