-- Flexication: permission (RLS) tests. Run in the Supabase SQL Editor, after 01 to 03 and 02_seed.sql.
-- Every test runs as a signed-in user (role `authenticated` with that user's email in the JWT),
-- or as a visitor (role `anon`). Every change is undone at once: nothing in the data changes.
-- Result: one row per test, with PASS or FAIL. All rows should say PASS.
--
-- Needs from 02_seed.sql: an open buy window, an ended window, requests addressed to David,
-- and Noa with no request that counts this year (her requests were rejected).
-- Tests 60 and up (Milestone 4) check submitting a request. Some of them first add data as the
-- admin (a sell window, or an earlier request of Noa's); that is undone too.
-- Tests 80 and up (Milestone 5) check a manager's decision, on a test request added the same way.

-- Runs one statement as a user and undoes it. Returns 'ok:<first value>' or 'error:<message>'.
-- p_setup: statements that run first as the admin, inside the same undo.
create or replace function pg_temp.run_as(p_role text, p_email text, p_sql text, p_setup text[] default '{}')
returns text
language plpgsql as $$
declare v text; s text;
begin
  begin
    foreach s in array p_setup loop execute s; end loop;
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
  -- A request from Noa, with literal values (her requests were rejected, so none counts).
  -- Placeholders: window id, window year.
  noa_req as (
    select format($q$insert into public.requests (window_id, request_year, employee_email, employee_name,
      annual_days, used_days, days, manager_email, declaration_accepted)
      values (%%s, %%s, %L, %L, %s, 8, 2, 'david.levy@flexication.test', true) returning id$q$,
      e.email, e.full_name, e.annual_days) as sql
    from public.employees e where e.email = 'noa.bendavid@flexication.test'
  ),
  -- If a window is missing, the statement is broken on purpose and its test shows FAIL.
  req as (
    select
      format(noa_req.sql, ids.open_buy, (select window_year from public.windows where id = ids.open_buy)) as open_sql,
      format(noa_req.sql, ids.ended, (select window_year from public.windows where id = ids.ended)) as ended_sql
    from ids, noa_req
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
    (18, 'Employee submits in an open window', 'authenticated', 'noa.bendavid@flexication.test',
         req.open_sql, 'ok:%'),
    (19, 'Employee cannot submit in an ended window', 'authenticated', 'noa.bendavid@flexication.test',
         req.ended_sql, 'error:window_closed'),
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
    (35, 'Manager cannot submit a request for someone else', 'authenticated', 'david.levy@flexication.test',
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
  ),
  -- Milestone 4: submitting a request, as Noa (annual 22: buy 1 to 8, sell after 10 used: 1 to 4).
  t4(n, test, role, email, sql, expected, setup) as (
    values
    (60, 'Noa submits a buy request (8 of 8 days)', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 8, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'ok:%', array[]::text[]),
    (61, 'Second request the same year is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:once_a_year', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 1, ''david.levy@flexication.test'', true, ''approved'' from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 ']),
    (62, 'Sell after buy is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''sell'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:once_a_year', array['insert into public.windows (type, start_date, end_date) select ''sell'', d, d from (select (now() at time zone ''Asia/Jerusalem'')::date as d) x where not exists (select 1 from public.windows where type = ''sell'' and x.d between start_date and end_date)', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 ']),
    (63, 'Buy after sell is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:once_a_year', array['insert into public.windows (type, start_date, end_date) select ''sell'', d, d from (select (now() at time zone ''Asia/Jerusalem'')::date as d) x where not exists (select 1 from public.windows where type = ''sell'' and x.d between start_date and end_date)', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 1, ''david.levy@flexication.test'', true, ''approved'' from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''sell'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 ']),
    (64, 'A rejected request does not count', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'ok:%', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 1, ''david.levy@flexication.test'', true, ''rejected'' from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 ']),
    (65, 'Pending in an ended window (no decision) does not count', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'ok:%', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and w.end_date < (now() at time zone ''Asia/Jerusalem'')::date order by w.id limit 1 ']),
    (66, 'Submit in an ended window is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and w.end_date < (now() at time zone ''Asia/Jerusalem'')::date order by w.id limit 1 returning id',
         'error:window_closed', array[]::text[]),
    (67, '0 days is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 0, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:days_out_of_range', array[]::text[]),
    (68, 'Buy above the maximum (9 of 8) is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 9, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:days_out_of_range', array[]::text[]),
    (69, 'Sell with fewer than 7 used days is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 5, 1, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''sell'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:days_out_of_range', array['insert into public.windows (type, start_date, end_date) select ''sell'', d, d from (select (now() at time zone ''Asia/Jerusalem'')::date as d) x where not exists (select 1 from public.windows where type = ''sell'' and x.d between start_date and end_date)']),
    (70, 'Sell above the maximum (5 of 4) is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 5, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''sell'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:days_out_of_range', array['insert into public.windows (type, start_date, end_date) select ''sell'', d, d from (select (now() at time zone ''Asia/Jerusalem'')::date as d) x where not exists (select 1 from public.windows where type = ''sell'' and x.d between start_date and end_date)']),
    (71, 'Sell at the maximum (4 of 4) is accepted', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 4, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''sell'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'ok:%', array['insert into public.windows (type, start_date, end_date) select ''sell'', d, d from (select (now() at time zone ''Asia/Jerusalem'')::date as d) x where not exists (select 1 from public.windows where type = ''sell'' and x.d between start_date and end_date)']),
    (72, 'Submit without the declaration is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', false from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:%check constraint%', array[]::text[]),
    (73, 'Own email as approving manager is blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''noa.bendavid@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:manager_is_self', array[]::text[]),
    (74, 'Employee cannot submit for someone else', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, ''maya.cohen@flexication.test'', e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:%row-level security%', array[]::text[]),
    (75, 'Fake annual days (60) are blocked', 'authenticated', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, 60, 10, 20, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'error:%row-level security%', array[]::text[])
  ),
  -- Milestone 5: a manager's decision, as David. Each test first adds, as the admin, one request
  -- from Omer named 'T5 Test' (pending in the open buy window unless the test says otherwise).
  t5(n, test, role, email, sql, expected, setup) as (
    values
    (80, 'Manager approves a pending request addressed to him', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:1', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (81, 'Manager rejects with a comment, and the comment is kept', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''rejected'', manager_comment = ''Not this quarter'' where employee_name = ''T5 Test'' returning *) select max(manager_comment) from u',
         'ok:Not this quarter', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (82, 'Second decision on a decided request is not recorded', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''rejected'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''approved'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (83, 'Decision in an ended window is not recorded', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.end_date < (now() at time zone ''Asia/Jerusalem'')::date order by w.id limit 1']),
    (84, 'Manager cannot decide a request addressed to another manager', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''someone.else@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (85, 'decided_at is set by the database, not the browser', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'', decided_at = ''2000-01-01'' where employee_name = ''T5 Test'' returning *) select bool_and(decided_at = now()) from u',
         'ok:true', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (86, 'A comment on an approval is cleared', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'', manager_comment = ''x'' where employee_name = ''T5 Test'' returning *) select bool_and(manager_comment is null) from u',
         'ok:true', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (87, 'A comment over 500 characters is blocked', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''rejected'', manager_comment = repeat(''x'', 501) where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'error:%check constraint%', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (88, 'Manager cannot edit a pending request without deciding', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set manager_comment = ''x'', status = ''pending'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'error:%row-level security%', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (89, 'Employee cannot decide his own request', 'authenticated', 'omer.katz@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    -- Milestone 6: who can read the rows that feed the payroll report (requests joined to windows).
    (90, 'HR reads an approved request together with its window type', 'authenticated', 'dana.hr@flexication.test',
         'select count(*) from public.requests r join public.windows w on w.id = r.window_id where r.employee_name = ''T5 Test'' and w.type is not null',
         'ok:1', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''approved'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (91, 'Employee cannot read another employee''s request', 'authenticated', 'noa.bendavid@flexication.test',
         'select count(*) from public.requests r join public.windows w on w.id = r.window_id where r.employee_name = ''T5 Test'' and w.type is not null',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''approved'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (92, 'Manager cannot read a request addressed to another manager', 'authenticated', 'david.levy@flexication.test',
         'select count(*) from public.requests r join public.windows w on w.id = r.window_id where r.employee_name = ''T5 Test'' and w.type is not null',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''someone.else@flexication.test'', true, ''approved'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    -- Milestone 6.1: managers and HR are employees too.
    (93, 'A manager submits a request for himself', 'authenticated', 'david.levy@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''dana.hr@flexication.test'', true from public.windows w join public.employees e on e.email = ''david.levy@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'ok:%', array[]::text[]),
    (94, 'HR submits a request for herself', 'authenticated', 'dana.hr@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 10, 2, ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''dana.hr@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning id',
         'ok:%', array[]::text[]),
    (95, 'HR cannot approve her own request', 'authenticated', 'dana.hr@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''dana.hr@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (96, 'HR still changes the status of someone else''s request', 'authenticated', 'dana.hr@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:1', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T5 Test'', 20, 0, 1, ''david.levy@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1']),
    (97, 'A manager cannot decide his own request', 'authenticated', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T5 Test'' returning *) select count(*) from u',
         'ok:0', array['insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, declaration_accepted, status) select w.id, w.window_year, ''david.levy@flexication.test'', ''T5 Test'', 20, 0, 1, ''dana.hr@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'])
  )
select n, test, case when actual like expected then 'PASS' else 'FAIL' end as result, actual, expected
from (
  select t.n, t.test, t.expected, pg_temp.run_as(t.role, t.email, t.sql) as actual from t
  union all
  select t4.n, t4.test, t4.expected, pg_temp.run_as(t4.role, t4.email, t4.sql, t4.setup) from t4
  union all
  select t5.n, t5.test, t5.expected, pg_temp.run_as(t5.role, t5.email, t5.sql, t5.setup) from t5
) r
order by n;
