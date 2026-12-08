-- Flexication: Milestone 5 migration. Run once in the Supabase SQL Editor, on a database
-- that already has 01 to 05. A new install does not need it: 01_schema.sql already includes it.
--
-- A decision on a request (a change of status) is stamped by the database:
--   decided_at       always now(), whatever the browser sent
--   manager_comment  kept only on a rejection; an approval clears it
-- When the status does not change, decided_at stays as it was.
-- Who may decide, and when, is still set by the permission rules (requests_update_manager):
-- only a pending request addressed to the manager, in a window that has not ended.

create function private.stamp_request_decision() returns trigger
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.decided_at := case when new.status = 'pending' then null else now() end;
    if new.status <> 'rejected' then
      new.manager_comment := null;
    end if;
  else
    new.decided_at := old.decided_at;
  end if;
  return new;
end $$;

revoke execute on function private.stamp_request_decision() from public, anon, authenticated;

create trigger requests_stamp_decision before update on public.requests
  for each row execute function private.stamp_request_decision();
