# Flexication

Vacation-days buy/sell benefit app (course project). Static site (GitHub Pages), two Vercel functions, Supabase, n8n for emails.

Live: https://haiyael8.github.io/flexication/

## What it does
- **HR** (`hr.html`): opens Buy and Sell windows, uploads employees (CSV), exports the payroll report.
- **Employee** (`employee.html`): checks eligibility (with an optional AI interview), estimates the value and submits one request a year. Managers and HR can submit their own.
- **Manager** (`manager.html`): approves or rejects. The optional additional manager can decide too, and the first decision wins.
- **Emails** (n8n): new request to the managers, decision to the employee and managers. See `n8n/README.md`.
- **Demo control** (`demo.html`, demo admin only): sign in as a demo user and reset the demo data.

## Setup
1. Supabase: run `sql/01_schema.sql` and `sql/08_milestone7.sql`, create the 5 Auth users listed in `sql/02_seed.sql`, then run `sql/02_seed.sql`.
2. Put the Supabase URL, the **publishable** key and the Vercel URL in `js/config.js` (public values only).
3. Vercel: set the variables named in `.env.example`, then redeploy.
4. n8n and Supabase webhooks: follow `n8n/README.md`.
5. Local run: `npx serve -l 5500` and open http://localhost:5500 (add it to `ALLOWED_ORIGIN`).

## Tests
`node tests/acceptance.mjs`, `node tests/n8n-export.mjs`, `node tests/demo-api.mjs`, `node tests/a11y.mjs`. Database permission tests are in `sql/` (`04`, `09`, `11`), run in the Supabase SQL Editor.

No secret key belongs in this repo or in the browser.
