-- Flexication: Milestone 4 migration. Run once in the Supabase SQL Editor, on a database
-- that already has 01 to 03. A new install does not need it: 01_schema.sql already includes it.
--
-- 1. The approving manager (and the additional manager) cannot be the employee.
-- 2. A check before every submission, with a clear reason when it is blocked:
--      window_closed      the window is not open today, or the year does not match it
--      manager_is_self    the employee entered their own email as a manager
--      once_a_year        a request already counts this year (approved, or pending in an open window)
--      days_out_of_range  the days are outside the eligible range (same rule as lib/eligibility.js)
--    A lock per employee and year makes two submissions at the same moment wait for each other,
--    so the second one sees the first and is blocked.
--    The permission rules (RLS, requests_insert) stay as they are and still apply after this check.

-- ===== 1. Manager is not the employee =====
alter table public.requests
  add constraint requests_manager_not_self check (
    manager_email <> employee_email
    and senior_manager_email is distinct from employee_email
  );

-- ===== 2. Check before submit =====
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
