-- Flexication: permission tests for Milestone 8 (additional manager).
-- Run in the Supabase SQL Editor after 10_milestone8.sql.
-- Every test adds its own data, runs as a signed-in user and is undone at once: nothing changes.
-- Result: one row per test. All rows should say PASS.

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
  base(setup) as (
    values (array[
      'insert into public.employees (email, full_name, role, annual_days) values (''david.levy@flexication.test'', ''David Levy'', ''manager'', 25), (''michal.carmel@flexication.test'', ''Michal Carmel'', ''manager'', 25), (''other.manager@flexication.test'', ''Other Manager'', ''manager'', 25), (''omer.katz@flexication.test'', ''Omer Katz'', ''employee'', 21), (''noa.bendavid@flexication.test'', ''Noa Ben-David'', ''employee'', 22) on conflict (email) do update set role = excluded.role',
      'insert into public.windows (type, start_date, end_date) select ''buy'', d, d from (select (now() at time zone ''Asia/Jerusalem'')::date as d) x where not exists (select 1 from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date)',
      'insert into public.windows (type, start_date, end_date) values (''buy'', ''2000-01-01'', ''2000-01-31'')'
    ])
  ),
  t(n, test, email, sql, expected, setup) as (
    values
    (100, 'Additional manager sees the request', 'michal.carmel@flexication.test',
         'select count(*) from public.requests where employee_name = ''T8 Test''',
         'ok:1', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (101, 'Approving manager still sees it', 'david.levy@flexication.test',
         'select count(*) from public.requests where employee_name = ''T8 Test''',
         'ok:1', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (102, 'Additional manager approves', 'michal.carmel@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:1', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (103, 'Additional manager rejects with a comment', 'michal.carmel@flexication.test',
         'with u as (update public.requests set status = ''rejected'', manager_comment = ''Not now'' where employee_name = ''T8 Test'' returning *) select max(manager_comment) from u',
         'ok:Not now', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (104, 'decided_by is the additional manager', 'michal.carmel@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select max(decided_by) from u',
         'ok:michal.carmel@flexication.test', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (105, 'decided_by is the approving manager', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select max(decided_by) from u',
         'ok:david.levy@flexication.test', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (106, 'First decision wins: approving manager comes second', 'david.levy@flexication.test',
         'with u as (update public.requests set status = ''rejected'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''approved'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (107, 'First decision wins: additional manager comes second', 'michal.carmel@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''rejected'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (108, 'No decision after the window ended', 'michal.carmel@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and w.start_date = ''2000-01-01'' order by w.id limit 1'),
    (109, 'Another manager does not see it', 'other.manager@flexication.test',
         'select count(*) from public.requests where employee_name = ''T8 Test''',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (110, 'Another manager cannot decide', 'other.manager@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (111, 'Employee named as additional manager does not see it', 'noa.bendavid@flexication.test',
         'select count(*) from public.requests where employee_name = ''T8 Test''',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''noa.bendavid@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (112, 'Employee named as additional manager cannot decide', 'noa.bendavid@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''noa.bendavid@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (113, 'A manager cannot decide an own request', 'michal.carmel@flexication.test',
         'with u as (update public.requests set status = ''approved'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'ok:0', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''michal.carmel@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''other.manager@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (114, 'The browser cannot write decided_by', 'michal.carmel@flexication.test',
         'with u as (update public.requests set decided_by = ''david.levy@flexication.test'' where employee_name = ''T8 Test'' returning *) select count(*) from u',
         'error:permission denied%', 'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, status) select w.id, w.window_year, ''omer.katz@flexication.test'', ''T8 Test'', 20, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''pending'' from public.windows w where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1'),
    (115, 'Submit with an additional manager works', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning ''sent''',
         'ok:sent', 'delete from public.requests where employee_email = ''noa.bendavid@flexication.test'''),
    (116, 'Submit with decided_by is blocked', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted, decided_by) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 0, 1, ''david.levy@flexication.test'', ''michal.carmel@flexication.test'', true, ''david.levy@flexication.test'' from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning ''sent''',
         'error:%row-level security%', 'delete from public.requests where employee_email = ''noa.bendavid@flexication.test'''),
    (117, 'Additional manager equal to the approving one is blocked', 'noa.bendavid@flexication.test',
         'insert into public.requests (window_id, request_year, employee_email, employee_name, annual_days, used_days, days, manager_email, senior_manager_email, declaration_accepted) select w.id, w.window_year, e.email, e.full_name, e.annual_days, 0, 1, ''david.levy@flexication.test'', ''david.levy@flexication.test'', true from public.windows w join public.employees e on e.email = ''noa.bendavid@flexication.test'' where w.type = ''buy'' and (now() at time zone ''Asia/Jerusalem'')::date between w.start_date and w.end_date order by w.id limit 1 returning ''sent''',
         'error:%requests_additional_differs%', 'delete from public.requests where employee_email = ''noa.bendavid@flexication.test''')
  )
select n, test, case when actual like expected then 'PASS' else 'FAIL' end as result, actual, expected
from (
  select t.n, t.test, t.expected,
         pg_temp.run_as('authenticated', t.email, t.sql, base.setup || t.setup) as actual
  from t, base
) r
order by n;
