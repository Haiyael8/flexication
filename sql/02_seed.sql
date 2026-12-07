-- Flexication: demo data. Run once in the Supabase SQL Editor, after 01_schema.sql.
-- The emails below are fake. Create a Supabase Auth user (Authentication > Users > Add user,
-- with "Auto Confirm User") for each one, using exactly the same email.
-- Passwords are NOT stored in this repo: choose them in the dashboard.
-- Re-running this file resets windows and requests to the demo state.
-- Before sending real emails (Milestone 5), replace these with test addresses you control.

truncate public.requests, public.windows restart identity;

insert into public.employees (email, full_name, role, annual_days) values
  ('dana.hr@flexication.test',     'Dana Shapiro', 'hr',       24),
  ('david.levy@flexication.test',  'David Levy',   'manager',  25),
  ('maya.cohen@flexication.test',  'Maya Cohen',   'employee', 23),
  ('noa.bendavid@flexication.test','Noa Ben-David','employee', 22),
  ('omer.katz@flexication.test',   'Omer Katz',    'employee', 21)
on conflict (email) do update
  set full_name = excluded.full_name,
      role = excluded.role,
      annual_days = excluded.annual_days,
      updated_at = now();

-- Window 1: an open buy window (dates relative to today, Israel time).
-- Window 2: a buy window that already ended.
-- Each window stays inside one calendar year (constraint windows_same_year).
with d as (select (now() at time zone 'Asia/Jerusalem')::date as today)
insert into public.windows (type, start_date, end_date)
select 'buy', greatest(today - 3, date_trunc('year', today)::date),
              least(today + 30, (date_trunc('year', today) + interval '1 year - 1 day')::date) from d
union all
select 'buy', greatest(today - 60, date_trunc('year', today - 30)::date), today - 30 from d;

-- Sample requests, all addressed to David Levy:
--   Maya: pending in the open window    (counts toward once-a-year)
--   Noa:  rejected in the open window   (does not count)
--   Omer: pending in the ended window   (no decision, does not count)
insert into public.requests
  (window_id, request_year, employee_email, employee_name, annual_days, used_days, days,
   manager_email, declaration_accepted, status, decided_at)
select w.id, w.window_year, e.email, e.full_name, e.annual_days, v.used, v.days,
       'david.levy@flexication.test', true, v.status,
       case when v.status = 'pending' then null else now() end
from (values
  ('maya.cohen@flexication.test',   1, 10, 5, 'pending'),
  ('noa.bendavid@flexication.test', 1,  8, 3, 'rejected'),
  ('omer.katz@flexication.test',    2,  6, 2, 'pending')
) as v(email, win, used, days, status)
join public.employees e on e.email = v.email
join (select id, window_year, row_number() over (order by id) as win from public.windows) w
  on w.win = v.win;
