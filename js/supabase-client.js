import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

// window.supabase comes from the supabase-js <script> tag in each page.
export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

// A client that never holds a session: behaves like a signed-out visitor.
export function createAnonymousClient() {
  return window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
