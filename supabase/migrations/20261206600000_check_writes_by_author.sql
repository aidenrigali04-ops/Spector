-- Reading a check never grants changing it (foundation skeleton, F6 fix round 1).
--
-- Before this, verification_runs_update let anyone who could read a check (can_read_run) change every column:
-- a teammate could move, unfile, re-own or rewrite the result of a colleague's filed check. Now:
-- - only the member who ran a check (created_by) updates or deletes its row, as a signed-in person;
-- - a check is inserted only as the person running it;
-- - nobody, server included, changes created_by or workspace_id;
-- - the matter is set or changed only by the author, and only to a matter they can read: the existing
--   check_run_matter trigger refuses an unreadable (walled) or unknown matter with the same error
--   ('matter not found', 23503), ahead of row-level security.
-- The server (no auth.uid(): the retention purge, the seed and the one-time local import) bypasses row-level
-- security as before; nothing else gains that path.

drop policy verification_runs_insert on public.verification_runs;
create policy verification_runs_insert on public.verification_runs for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
    and (matter_id is null or (select private.can_read_matter(matter_id)))
  );

drop policy verification_runs_update on public.verification_runs;
create policy verification_runs_update on public.verification_runs for update to authenticated
  using (created_by = (select auth.uid()) and (select private.can_read_run(id)))
  with check (
    created_by = (select auth.uid())
    and (matter_id is null or (select private.can_read_matter(matter_id)))
  );

drop policy verification_runs_delete on public.verification_runs;
create policy verification_runs_delete on public.verification_runs for delete to authenticated
  using (created_by = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));

-- Who ran a check and which firm it is in never change, whoever asks.
create or replace function private.keep_run_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is distinct from old.created_by or new.workspace_id is distinct from old.workspace_id then
    raise exception 'a check''s author and firm cannot change' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.keep_run_owner() from public;

create trigger verification_runs_keep_owner
  before update of created_by, workspace_id on public.verification_runs
  for each row execute function private.keep_run_owner();
