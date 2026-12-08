// Calls the real AI interview (/api/ask, ARCHITECTURE 5.3) with the signed-in user's token.
// Same result shape as js/mock-ai.js. Every failure becomes a clear message, and the employee can continue.
import { sb } from './data-source.js';
import { API_BASE_URL } from './config.js';

export const AI_NOTICE =
  'Do not write personal details (name, salary, ID). The numbers come from the app, and the AI only explains them.';

const CONTINUE = 'You can continue without the AI interview.';
const MESSAGES = {
  unauthorized: 'Your session has ended. Sign in again to use the AI interview.',
  rate_limited: 'The AI interview is busy. Try again in a minute.',
  ai_unavailable: `The AI service is not available right now. ${CONTINUE}`,
  network: `Could not reach the AI service. ${CONTINUE}`,
};

const failure = (error, message) => ({ ok: false, error, message });

// messages: [{ role: 'user', text }]. usedDays: number or null. annualDays is read by the server from the database.
export async function askAi({ usedDays, messages }) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return failure('unauthorized', MESSAGES.unauthorized);

  let res;
  let body;
  try {
    res = await fetch(`${API_BASE_URL}/api/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ used_days: usedDays, messages }),
    });
    body = await res.json();
  } catch {
    return failure('network', MESSAGES.network);
  }
  if (body && body.ok === true && body.data && typeof body.data.reply === 'string') return body;
  const code = body?.error;
  // bad_input messages are written for the user by the function (for example "up to 500 characters").
  if (code === 'bad_input' && typeof body.message === 'string') return failure(code, body.message);
  return failure(code || 'ai_unavailable', MESSAGES[code] || MESSAGES.ai_unavailable);
}
