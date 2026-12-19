-- Flexication: Milestone 7 migration (demo control). Run once in the Supabase SQL Editor, on a
-- database that already has 01 to 07.
--
-- reset_demo() brings the demo data back to its starting state:
--   * every request is deleted (so every demo employee can submit again),
--   * every window is deleted and two new ones open: Buy and Sell,
--     from 3 days ago to 30 days ahead, kept inside one calendar year (Israel time).
--   * employees and Supabase Auth users are not touched.
-- TRUNCATE and DELETE do not fire the Supabase webhooks (requests_insert, requests_update:
-- INSERT and UPDATE only), and no request is inserted, so a reset sends no email.
-- Only the service_role (the Vercel function, with the secret key) can run it.

create function private.reset_demo() returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
  v_start date := greatest(v_today - 3, date_trunc('year', v_today)::date);
  v_end   date := least(v_today + 30, (date_trunc('year', v_today) + interval '1 year - 1 day')::date);
begin
  truncate public.requests, public.windows restart identity;
  insert into public.windows (type, start_date, end_date)
  values ('buy', v_start, v_end), ('sell', v_start, v_end);
end $$;

revoke execute on function private.reset_demo() from public, anon, authenticated;

-- The Data API (/rest/v1/rpc) only sees the public schema, so a thin wrapper is exposed there.
create function public.reset_demo() returns void
language sql volatile security invoker set search_path = ''
as $$ select private.reset_demo() $$;

revoke execute on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;
grant usage on schema private to service_role;
grant execute on function private.reset_demo() to service_role;
