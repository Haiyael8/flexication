-- Flexication, Milestone 8: the additional manager can see and decide a request.
-- Run once in the Supabase SQL Editor (safe to run again). Then run 11_milestone8_tests.sql.
-- Included in 01_schema.sql for new installs.
-- Rules: either manager may approve or reject a pending request. The first decision wins.

-- 1. Who decided. Filled by the database only (trigger below), read by the W2 email.
alter table public.requests add column if not exists decided_by text;

-- 2. The additional manager must be a different person from the approving manager.
--    Older rows with the same address twice are cleaned first. No status change, so no email.
update public.requests set senior_manager_email = null where senior_manager_email = manager_email;

alter table public.requests drop constraint if exists requests_additional_differs;
alter table public.requests add constraint requests_additional_differs
  check (senior_manager_email is distinct from manager_email);

create index if not exists requests_senior_idx on public.requests (senior_manager_email, status);

-- 3. A decision (a change of status) is stamped by the database: decided_at and decided_by.
create or replace function private.stamp_request_decision() returns trigger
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

-- 4. Permissions.
drop policy if exists requests_select on public.requests;
create policy requests_select on public.requests for select to authenticated
  using (
    employee_email = lower((select auth.jwt() ->> 'email'))
    or ((manager_email = lower((select auth.jwt() ->> 'email'))
         or senior_manager_email = lower((select auth.jwt() ->> 'email')))
        and (select private.my_role()) = 'manager')
    or (select private.my_role()) = 'hr'
  );

-- A new request cannot arrive with a "decided by".
drop policy if exists requests_insert on public.requests;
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

-- Manager decision: approving or additional manager, pending only, only until the window's end date,
-- never on the manager's own request. A second decision finds no pending row.
drop policy if exists requests_update_manager on public.requests;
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
