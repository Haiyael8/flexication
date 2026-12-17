# Flexication

Vacation-days buy/sell benefit app (course project). Static site (GitHub Pages) + one Vercel function + Supabase.

## Milestone 1: Walking Skeleton
Sign in -> role-based redirect (`employee.html`, `manager.html`, `hr.html`), `test.html` for the Supabase + `/api/ask` + AI model check (OpenAI, Gemini as fallback).

## Setup
1. Supabase: run `sql/01_schema.sql`, create the 5 Auth users listed in `sql/02_seed.sql`, then run `sql/02_seed.sql`.
2. Put the Supabase URL, the **publishable** key and the Vercel URL in `js/config.js` (public values only).
3. Vercel: set the variables named in `.env.example`, then redeploy.
4. Local run: `npx serve -l 5500` and open http://localhost:5500 (add it to `ALLOWED_ORIGIN`).

No secret key belongs in this repo or in the browser.
