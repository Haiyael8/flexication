-- Flexication: Milestone 2 migration. Run once in the Supabase SQL Editor, on a database
-- that already has 01_schema.sql. A new install does not need it: 01_schema.sql already includes it.
--
-- 1. The helper functions move to schema `private`, which the Data API does not expose.
--    Policies keep working: they point at the function itself, not at its name.
-- 2. windows: one calendar year per window, no overlap between windows of the same type.
-- 3. windows: only users with a row in `employees` can read them.
-- 4. employees: annual_days 0 to 60, updated_at set on every update,
--    and HR cannot remove their own HR role (prevents a lock-out).

-- ===== 1. Private schema for helper functions =====
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.my_role() set schema private;
alter function public.has_counted_request(text, integer) set schema private;

-- ===== 2. Window rules =====
-- A window that crosses 31 December is cut at the end of its start year (demo data only).
update public.windows
set end_date = make_date(extract(year from start_date)::integer, 12, 31)
where extract(year from end_date) <> extract(year from start_date);

alter table public.windows
  add constraint windows_same_year check (extract(year from start_date) = extract(year from end_date));

create extension if not exists btree_gist with schema extensions;
alter table public.windows
  add constraint windows_no_overlap
  exclude using gist (type with =, daterange(start_date, end_date, '[]') with &&);

-- ===== 3. Windows are visible to known users only =====
drop policy windows_select on public.windows;
create policy windows_select on public.windows for select to authenticated
  using ((select private.my_role()) is not null);

-- ===== 4. Employees =====
alter table public.employees
  add constraint employees_annual_days_max check (annual_days <= 60);

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
revoke execute on function private.touch_updated_at() from public, anon, authenticated;

create trigger employees_touch_updated_at before update on public.employees
  for each row execute function private.touch_updated_at();

drop policy employees_update on public.employees;
create policy employees_update on public.employees for update to authenticated
  using ((select private.my_role()) = 'hr')
  with check (
    (select private.my_role()) = 'hr'
    and (email <> lower((select auth.jwt() ->> 'email')) or role = 'hr')
  );
