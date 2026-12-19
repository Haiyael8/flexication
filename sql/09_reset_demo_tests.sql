-- Flexication: Milestone 7 tests for reset_demo(). Run in the Supabase SQL Editor, after
-- 08_milestone7.sql. Everything is undone at the end: nothing in your data changes.
-- Result: one row per test, PASS or FAIL.

create or replace function pg_temp.try(p_role text, p_sql text) returns text
language plpgsql as $$
declare v text;
begin
  begin
    perform set_config('role', p_role, true);
    execute p_sql;
    v := 'ok';
    perform set_config('role', 'postgres', true);
  exception when others then
    perform set_config('role', 'postgres', true);
    v := 'error:' || sqlerrm;
  end;
  return v;
end $$;

create or replace function pg_temp.all_tests() returns table (n int, test text, result text, actual text)
language plpgsql as $$
declare a text; w int; r int; wt text;
begin
  begin
    -- 1 to 3: only the service_role may run it
    a := pg_temp.try('anon', 'select public.reset_demo()');
    return query select 1, 'anon cannot run reset_demo', case when a like 'error:permission denied%' then 'PASS' else 'FAIL' end, a;
    a := pg_temp.try('authenticated', 'select public.reset_demo()');
    return query select 2, 'authenticated cannot run reset_demo', case when a like 'error:permission denied%' then 'PASS' else 'FAIL' end, a;
    a := pg_temp.try('authenticated', 'select private.reset_demo()');
    return query select 3, 'authenticated cannot run private.reset_demo', case when a like 'error:permission denied%' then 'PASS' else 'FAIL' end, a;

    -- 4: service_role runs it
    a := pg_temp.try('service_role', 'select public.reset_demo()');
    return query select 4, 'service_role can run reset_demo', case when a = 'ok' then 'PASS' else 'FAIL' end, a;

    -- 5 to 7: the resulting state
    select count(*) into r from public.requests;
    return query select 5, 'no requests left', case when r = 0 then 'PASS' else 'FAIL' end, r::text;
    select count(*) into w from public.windows;
    return query select 6, 'two windows', case when w = 2 then 'PASS' else 'FAIL' end, w::text;
    select string_agg(type, ',' order by type) into wt from public.windows
      where (now() at time zone 'Asia/Jerusalem')::date between start_date and end_date;
    return query select 7, 'Buy and Sell are both open today', case when wt = 'buy,sell' then 'PASS' else 'FAIL' end, wt;

    -- 8: employees are not touched
    return query select 8, 'employees still there', case when (select count(*) from public.employees) > 0 then 'PASS' else 'FAIL' end,
      (select count(*) from public.employees)::text;

    -- 9: a request can be submitted again (shows no counted request is left)
    return query select 9, 'nobody has a counted request',
      case when not exists (select 1 from public.employees e where private.has_counted_request(e.email, extract(year from now())::int)) then 'PASS' else 'FAIL' end, '';

    -- 10: no webhook or trigger on requests fires on a delete, so a reset sends no email
    select string_agg(tgname, ', ') into wt from pg_trigger
      where tgrelid = 'public.requests'::regclass and not tgisinternal
        and (pg_get_triggerdef(oid) ~ '(BEFORE|AFTER) [A-Z ]*(DELETE|TRUNCATE)');
    return query select 10, 'no trigger on DELETE or TRUNCATE of requests',
      case when wt is null then 'PASS' else 'FAIL' end, coalesce(wt, 'none');

    raise sqlstate 'TSTOK';  -- undo everything
  exception when sqlstate 'TSTOK' then null;
  end;
end $$;

select * from pg_temp.all_tests() order by n;
