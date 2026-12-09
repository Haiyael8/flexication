-- Flexication: Milestone 6.1 migration. Run once in the Supabase SQL Editor, on a database
-- that already has 01 to 06. A new install does not need it: 01_schema.sql already includes it.
--
-- Managers and HR are employees too, so they may submit a request for themselves:
--   requests_insert: the role may be employee, manager or hr (still only for yourself,
--                    in an open window, once a year, with the same checks as before).
--   requests_update_hr: HR can no longer change the status of her own request, so she
--                    cannot approve herself. A manager cannot decide his own request either
--                    (the manager of a request must be someone else, trigger manager_is_self).

drop policy requests_insert on public.requests;
create policy requests_insert on public.requests for insert to authenticated
  with check (
    (select private.my_role()) in ('employee', 'manager', 'hr')
    and employee_email = lower((select auth.jwt() ->> 'email'))
    and status = 'pending'
    and decided_at is null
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

drop policy requests_update_hr on public.requests;
create policy requests_update_hr on public.requests for update to authenticated
  using (
    (select private.my_role()) = 'hr'
    and employee_email <> lower((select auth.jwt() ->> 'email'))
  )
  with check (
    (select private.my_role()) = 'hr'
    and employee_email <> lower((select auth.jwt() ->> 'email'))
  );
