-- Flexication: schema, helper functions, permissions (RLS).
-- Run once in the Supabase SQL Editor. Source: spec/ARCHITECTURE.md section 3.4.

-- ===== Tables =====
create table public.employees (
  email        text primary key check (email = lower(email)),
  full_name    text not null,
  role         text not null default 'employee' check (role in ('employee', 'manager', 'hr')),
  annual_days  integer not null check (annual_days >= 0),
  updated_at   timestamptz not null default now(),
  constraint employees_annual_days_max check (annual_days <= 60)
);

create table public.windows (
  id           bigint generated always as identity primary key,
  type         text not null check (type in ('buy', 'sell')),
  start_date   date not null,
  end_date     date not null,
  window_year  integer generated always as (extract(year from start_date)::integer) stored,
  created_at   timestamptz not null default now(),
  check (end_date >= start_date),
  constraint windows_same_year check (extract(year from start_date) = extract(year from end_date))
);

-- No overlap between two windows of the same type.
create extension if not exists btree_gist with schema extensions;
alter table public.windows
  add constraint windows_no_overlap
  exclude using gist (type with =, daterange(start_date, end_date, '[]') with &&);

create table public.requests (
  id                   bigint generated always as identity primary key,
  window_id            bigint not null references public.windows (id),
  request_year         integer not null,
  employee_email       text not null references public.employees (email),
  employee_name        text not null,
  annual_days          integer not null check (annual_days >= 0),
  used_days            integer not null check (used_days >= 0),
  days                 integer not null check (days > 0),
  manager_email        text not null check (manager_email = lower(manager_email)),
  senior_manager_email text check (senior_manager_email = lower(senior_manager_email)),
  estimated_total_gross numeric(12,2) check (estimated_total_gross >= 0),
  declaration_accepted boolean not null check (declaration_accepted),
  status               text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at           timestamptz,
  decided_by           text,
  manager_comment      text check (char_length(manager_comment) <= 500),
  created_at           timestamptz not null default now(),
  check (used_days <= annual_days),
  -- The approving manager (and the additional manager) cannot be the employee.
  constraint requests_manager_not_self check (
    manager_email <> employee_email
    and senior_manager_email is distinct from employee_email
  ),
  constraint requests_additional_differs check (senior_manager_email is distinct from manager_email)
);

create index requests_manager_idx  on public.requests (manager_email, status);
create index requests_senior_idx  on public.requests (senior_manager_email, status);
create index requests_employee_idx on public.requests (employee_email, request_year);
create index requests_window_idx   on public.requests (window_id);

-- ===== Helper functions for permissions =====
-- They live in schema `private`, which the Data API does not expose (no /rpc access).
-- security definer avoids "infinite recursion" when a policy reads the table it protects.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create function private.my_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.employees where email = lower(auth.jwt() ->> 'email') $$;

revoke execute on function private.my_role() from public, anon;
grant execute on function private.my_role() to authenticated;

-- Does the employee already have a request that counts this year:
-- approved, or pending in a window that has not ended yet.
-- Rejected requests, and pending ones in an ended window, do not count.
create function private.has_counted_request(p_email text, p_year integer) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.requests r
    join public.windows w on w.id = r.window_id
    where r.employee_email = p_email
      and r.request_year = p_year
      and (r.status = 'approved'
           or (r.status = 'pending' and w.end_date >= (now() at time zone 'Asia/Jerusalem')::date))
  )
$$;

revoke execute on function private.has_counted_request(text, integer) from public, anon;
grant execute on function private.has_counted_request(text, integer) to authenticated;

-- Keeps employees.updated_at current on every update (CSV reload).
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
revoke execute on function private.touch_updated_at() from public, anon, authenticated;

create trigger employees_touch_updated_at before update on public.employees
  for each row execute function private.touch_updated_at();

-- Check before every submission, with a clear reason when it is blocked
-- (window_closed, manager_is_self, once_a_year, days_out_of_range). See 05_milestone4.sql.
create function private.check_request_submit() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_win   public.windows%rowtype;
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
  v_max   integer;
begin
  -- Only an employee's own submission is checked here. Anything else is left to the
  -- permission rules, so these reasons never reveal another person's data.
  if new.employee_email is distinct from lower(auth.jwt() ->> 'email') then
    return new;
  end if;

  -- One submission at a time per employee and year. Released at the end of the transaction.
  perform pg_advisory_xact_lock(hashtextextended(new.employee_email || ':' || new.request_year, 0));

  select * into v_win from public.windows where id = new.window_id;
  if not found or v_win.window_year <> new.request_year
     or v_today not between v_win.start_date and v_win.end_date then
    raise exception 'window_closed' using hint = 'The submission window is not open.';
  end if;

  if new.manager_email = new.employee_email or new.senior_manager_email = new.employee_email then
    raise exception 'manager_is_self' using hint = 'A manager cannot be the employee.';
  end if;

  -- Runs after the lock, so it sees a request that another session has just committed.
  if private.has_counted_request(new.employee_email, new.request_year) then
    raise exception 'once_a_year' using hint = 'A request already counts this year.';
  end if;

  -- Buy: up to 40% of the annual days. Sell: only after 7 used days, up to 20%, and not more
  -- than the balance. Whole numbers, rounded down (integer division).
  v_max := case
    when v_win.type = 'buy' then (new.annual_days * 2) / 5
    when new.used_days >= 7 then greatest(0, least(new.annual_days / 5, new.annual_days - new.used_days))
    else 0
  end;
  if new.days < 1 or new.days > v_max then
    raise exception 'days_out_of_range' using hint = format('Allowed: 1 to %s days.', v_max);
  end if;

  return new;
end $$;

revoke execute on function private.check_request_submit() from public, anon, authenticated;

create trigger requests_check_submit before insert on public.requests
  for each row execute function private.check_request_submit();

-- A decision (a change of status) is stamped by the database: decided_at is now(), whatever the
-- browser sent, and manager_comment is kept only on a rejection. (Milestone 5, 8)
create function private.stamp_request_decision() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.decided_at := case when new.status = 'pending' then null else now() end;
    new.decided_by := case when new.status = 'pending' then null else lower(auth.jwt() ->> 'email') end;
    if new.status <> 'rejected' then
      new.manager_comment := null;
    end if;
  else
    new.decided_at := old.decided_at;
    new.decided_by := old.decided_by;
  end if;
  return new;
end $$;

revoke execute on function private.stamp_request_decision() from public, anon, authenticated;

create trigger requests_stamp_decision before update on public.requests
  for each row execute function private.stamp_request_decision();

-- ===== Table grants =====
alter table public.employees enable row level security;
alter table public.windows   enable row level security;
alter table public.requests  enable row level security;

-- Supabase grants everything on new tables by default. Start from zero, then grant what is needed.
revoke all on public.employees, public.windows, public.requests from anon, authenticated;

grant select, insert, update on public.employees to authenticated;
grant select, insert, update, delete on public.windows to authenticated;
grant select, insert on public.requests to authenticated;
grant update (status, decided_at, manager_comment) on public.requests to authenticated;

-- employees
create policy employees_select on public.employees for select to authenticated
  using (email = lower((select auth.jwt() ->> 'email')) or (select private.my_role()) = 'hr');
create policy employees_insert on public.employees for insert to authenticated
  with check ((select private.my_role()) = 'hr');
-- HR cannot remove their own HR role (prevents a lock-out).
create policy employees_update on public.employees for update to authenticated
  using ((select private.my_role()) = 'hr')
  with check (
    (select private.my_role()) = 'hr'
    and (email <> lower((select auth.jwt() ->> 'email')) or role = 'hr')
  );

-- windows
-- Only users with a row in employees can read windows.
create policy windows_select on public.windows for select to authenticated
  using ((select private.my_role()) is not null);
create policy windows_insert on public.windows for insert to authenticated
  with check ((select private.my_role()) = 'hr');
create policy windows_update on public.windows for update to authenticated
  using ((select private.my_role()) = 'hr') with check ((select private.my_role()) = 'hr');
create policy windows_delete on public.windows for delete to authenticated
  using ((select private.my_role()) = 'hr');

-- requests: read
create policy requests_select on public.requests for select to authenticated
  using (
    employee_email = lower((select auth.jwt() ->> 'email'))
    or ((manager_email = lower((select auth.jwt() ->> 'email'))
         or senior_manager_email = lower((select auth.jwt() ->> 'email')))
        and (select private.my_role()) = 'manager')
    or (select private.my_role()) = 'hr'
  );

-- requests: submit by an employee (a manager or HR may also submit for themselves)
create policy requests_insert on public.requests for insert to authenticated
  with check (
    (select private.my_role()) in ('employee', 'manager', 'hr')
    and employee_email = lower((select auth.jwt() ->> 'email'))
    and status = 'pending'
    and decided_at is null
    and decided_by is null
    and manager_comment is null
    and exists (
      select 1 from public.employees e
      where e.email = requests.employee_email
        and e.full_name = requests.employee_name
        and e.annual_days = requests.annual_days
    )
    and exists (
      select 1 from public.windows w
      where w.id = requests.window_id
        and w.window_year = requests.request_year
        and (now() at time zone 'Asia/Jerusalem')::date between w.start_date and w.end_date
    )
    and not private.has_counted_request(requests.employee_email, requests.request_year)
  );

-- requests: manager decision (pending only, and only until the window's end date)
create policy requests_update_manager on public.requests for update to authenticated
  using (
    (select private.my_role()) = 'manager'
    and (manager_email = lower((select auth.jwt() ->> 'email'))
         or senior_manager_email = lower((select auth.jwt() ->> 'email')))
    and employee_email <> lower((select auth.jwt() ->> 'email'))
    and status = 'pending'
    and exists (
      select 1 from public.windows w
      where w.id = requests.window_id
        and w.end_date >= (now() at time zone 'Asia/Jerusalem')::date
    )
  )
  with check (status in ('approved', 'rejected'));

-- requests: status change by HR (not on her own request)
create policy requests_update_hr on public.requests for update to authenticated
  using ((select private.my_role()) = 'hr' and employee_email <> lower((select auth.jwt() ->> 'email')))
  with check ((select private.my_role()) = 'hr' and employee_email <> lower((select auth.jwt() ->> 'email')));
