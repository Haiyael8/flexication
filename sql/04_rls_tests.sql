-- Flexication: permission (RLS) tests. Run in the Supabase SQL Editor, after 01 to 03 and 02_seed.sql.
-- Every test runs as a signed-in user (role `authenticated` with that user's email in the JWT),
-- or as a visitor (role `anon`). Every change is undone at once: nothing in the data changes.
-- Result: one row per test, with PASS or FAIL. All rows should say PASS.
--
-- Needs from 02_seed.sql: an open buy window, an ended window, requests addressed to David,
-- and Omer with no request that counts this year.

-- Runs one statement as a user and undoes it. Returns 'ok:<first value>' or 'error:<message>'.
create or replace function pg_temp.run_as(p_role text, p_email text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  begin
    perform set_config('role', p_role, true);
    perform set_config('request.jwt.claims',
      case when p_email is null then '{}' else json_build_object('email', p_email, 'role', p_role)::text end, true);
    execute p_sql into v;
    raise sqlstate 'TSTOK' using message = coalesce(v, 'null');
  exception
    when sqlstate 'TSTOK' then return 'ok:' || sqlerrm;
    when others then return 'error:' || sqlerrm;
  end;
end $$;

with
  ids as (
    select
      (select id from public.windows where type = 'buy'
         and (now() at time zone 'Asia/Jerusalem')::date between start_date and end_date order by id limit 1) as open_buy,
      (select id from public.windows
         where end_date < (now() at time zone 'Asia/Jerusalem')::date order by id limit 1) as ended,
      (select count(*) from public.requests) as all_requests,
      (select count(*) from public.employees) as all_employees
  ),
  -- A request from Omer, with literal values (his only request is pending in an ended window,
  -- so it does not count). Placeholders: window id, window year.
  omer_req as (
    select format($q$insert into public.requests (window_id, request_year, employee_email, employee_name,
      annual_days, used_days, days, manager_email, declaration_accepted)
      values (%%s, %%s, %L, %L, %s, 8, 2, 'david.levy@flexication.test', true) returning id$q$,
      e.email, e.full_name, e.annual_days) as sql
    from public.employees e where e.email = 'omer.katz@flexication.test'
  ),
  -- If a window is missing, the statement is broken on purpose and its test shows FAIL.
  req as (
    select
      format(omer_req.sql, ids.open_buy, (select window_year from public.windows where id = ids.open_buy)) as open_sql,
      format(omer_req.sql, ids.ended, (select window_year from public.windows where id = ids.ended)) as ended_sql
    from ids, omer_req
  ),
  t(n, test, role, email, sql, expected) as (
    select v.* from ids, req, lateral (values
    -- Visitor (not signed in)
    (1,  'Visitor cannot read employees', 'anon', null, 'select count(*) from public.employees', 'error:permission denied%'),
    (2,  'Visitor cannot read windows', 'anon', null, 'select count(*) from public.windows', 'error:permission denied%'),
    (3,  'Visitor cannot read requests', 'anon', null, 'select count(*) from public.requests', 'error:permission denied%'),
    -- Signed in, but not in employees
    (4,  'Unknown user sees no employees', 'authenticated', 'outsider@flexication.test', 'select count(*) from public.employees', 'ok:0'),
    (5,  'Unknown user sees no windows', 'authenticated', 'outsider@flexication.test', 'select count(*) from public.windows', 'ok:0'),
    (6,  'Unknown user sees no requests', 'authenticated', 'outsider@flexication.test', 'select count(*) from public.requests', 'ok:0'),
    -- Employee (Maya)
    (10, 'Employee sees only own employee row', 'authenticated', 'maya.cohen@flexication.test',
         $q$select string_agg(email, ',') from public.employees$q$, 'ok:maya.cohen@flexication.test'),
    (11, 'Employee sees no one else''s requests', 'authenticated', 'maya.cohen@flexication.test',
         $q$select count(*) from public.requests where employee_email <> 'maya.cohen@flexication.test'$q$, 'ok:0'),
    (12, 'Employee sees own requests', 'authenticated', 'maya.cohen@flexication.test',
         'select (count(*) > 0) from public.requests', 'ok:true'),
    (13, 'Employee reads windows', 'authenticated', 'maya.cohen@flexication.test',
         'select (count(*) > 0) from public.windows', 'ok:true'),
    (14, 'Employee cannot open a window', 'authenticated', 'maya.cohen@flexication.test',
         $q$insert into public.windows (type, start_date, end_date) values ('sell', '2099-03-01', '2099-03-10') returning id$q$, 'error:%row-level security%'),
    (15, 'Employee cannot change own annual days', 'authenticated', 'maya.cohen@flexication.test',
         $q$with u as (update public.employees set annual_days = 60 returning 1) select count(*) from u$q$, 'ok:0'),
    (16, 'Employee cannot add an employee', 'authenticated', 'maya.cohen@flexication.test',
         $q$insert into public.employees (email, full_name, role, annual_days) values ('x@flexication.test', 'X', 'hr', 20) returning email$q$, 'error:%row-level security%'),
    (17, 'Employee cannot delete a request', 'authenticated', 'maya.cohen@flexication.test',
         'delete from public.requests returning id', 'error:permission denied%'),
    (18, 'Employee submits in an open window', 'authenticated', 'omer.katz@flexication.test',
         req.open_sql, 'ok:%'),
    (19, 'Employee cannot submit in an ended window', 'authenticated', 'omer.katz@flexication.test',
         req.ended_sql, 'error:%row-level security%'),
    (20, 'Employee cannot call helper functions', 'authenticated', 'maya.cohen@flexication.test',
         $q$select public.has_counted_request('noa.bendavid@flexication.test', 2026)$q$, 'error:%does not exist%'),
    -- Manager (David)
    (30, 'Manager sees only own employee row', 'authenticated', 'david.levy@flexication.test',
         $q$select string_agg(email, ',') from public.employees$q$, 'ok:david.levy@flexication.test'),
    (31, 'Manager sees only requests addressed to him', 'authenticated', 'david.levy@flexication.test',
         $q$select count(*) from public.requests where manager_email <> 'david.levy@flexication.test'$q$, 'ok:0'),
    (32, 'Manager sees requests addressed to him', 'authenticated', 'david.levy@flexication.test',
         'select (count(*) > 0) from public.requests', 'ok:true'),
    (33, 'Manager cannot open a window', 'authenticated', 'david.levy@flexication.test',
         $q$insert into public.windows (type, start_date, end_date) values ('sell', '2099-03-01', '2099-03-10') returning id$q$, 'error:%row-level security%'),
    (34, 'Manager cannot change days in a request', 'authenticated', 'david.levy@flexication.test',
         'update public.requests set days = 1 returning id', 'error:permission denied%'),
    (35, 'Manager cannot submit a request', 'authenticated', 'david.levy@flexication.test',
         req.open_sql, 'error:%row-level security%'),
    -- HR (Dana)
    (40, 'HR sees all employees', 'authenticated', 'dana.hr@flexication.test',
         'select count(*) from public.employees', 'ok:' || ids.all_employees),
    (41, 'HR sees all requests', 'authenticated', 'dana.hr@flexication.test',
         'select count(*) from public.requests', 'ok:' || ids.all_requests),
    (42, 'HR opens a window', 'authenticated', 'dana.hr@flexication.test',
         $q$insert into public.windows (type, start_date, end_date) values ('sell', '2099-03-01', '2099-03-10') returning id$q$, 'ok:%'),
    (43, 'HR: buy and sell windows may overlap', 'authenticated', 'dana.hr@flexication.test',
         $q$with i as (insert into public.windows (type, start_date, end_date) values ('buy', '2099-03-01', '2099-03-10'), ('sell', '2099-03-01', '2099-03-10') returning 1) select count(*) from i$q$, 'ok:2'),
    (44, 'HR: two windows of the same type cannot overlap', 'authenticated', 'dana.hr@flexication.test',
         $q$insert into public.windows (type, start_date, end_date) values ('sell', '2099-03-01', '2099-03-10'), ('sell', '2099-03-10', '2099-03-20') returning id$q$, 'error:%windows_no_overlap%'),
    (45, 'HR: a window cannot cross a year', 'authenticated', 'dana.hr@flexication.test',
         $q$insert into public.windows (type, start_date, end_date) values ('buy', '2099-12-20', '2100-01-05') returning id$q$, 'error:%windows_same_year%'),
    (46, 'HR: end date before start date is rejected', 'authenticated', 'dana.hr@flexication.test',
         $q$insert into public.windows (type, start_date, end_date) values ('buy', '2099-05-10', '2099-05-01') returning id$q$, 'error:%check constraint%'),
    (47, 'HR loads employees (upsert by email)', 'authenticated', 'dana.hr@flexication.test',
         $q$with u as (insert into public.employees (email, full_name, role, annual_days) values
           ('omer.katz@flexication.test', 'Omer Katz', 'employee', 22), ('new.person@flexication.test', 'New Person', 'employee', 20)
           on conflict (email) do update set full_name = excluded.full_name, role = excluded.role, annual_days = excluded.annual_days
           returning 1) select count(*) from u$q$, 'ok:2'),
    (48, 'HR: update sets updated_at', 'authenticated', 'dana.hr@flexication.test',
         $q$with u as (update public.employees set annual_days = annual_days where email = 'omer.katz@flexication.test' returning updated_at) select (updated_at = now()) from u$q$, 'ok:true'),
    (49, 'HR: annual days above 60 rejected', 'authenticated', 'dana.hr@flexication.test',
         $q$update public.employees set annual_days = 61 where email = 'omer.katz@flexication.test' returning email$q$, 'error:%employees_annual_days_max%'),
    (50, 'HR cannot remove own HR role', 'authenticated', 'dana.hr@flexication.test',
         $q$update public.employees set role = 'employee' where email = 'dana.hr@flexication.test' returning email$q$, 'error:%row-level security%'),
    (51, 'HR cannot delete a request', 'authenticated', 'dana.hr@flexication.test',
         'delete from public.requests returning id', 'error:permission denied%'),
    (52, 'HR cannot submit a request', 'authenticated', 'dana.hr@flexication.test',
         req.open_sql, 'error:%row-level security%')
    ) as v(n, test, role, email, sql, expected)
  )
select n, test, case when actual like expected then 'PASS' else 'FAIL' end as result, actual, expected
from (select t.*, pg_temp.run_as(t.role, t.email, t.sql) as actual from t) r
order by n;
