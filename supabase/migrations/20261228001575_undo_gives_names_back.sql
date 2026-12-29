-- M1 Clients: undoing an import gives back its clients' names.
--
-- A deleted client keeps its name (private.client_name_free), so that restoring it can't make two. An import's Undo deletes
-- what the import made, so the same file, or the same HubSpot companies, couldn't come in again: each was refused, as a
-- client that already exists.
--
-- 1. A client that Undo deleted doesn't hold its name. One deleted by hand still does, and so does one that was undone,
--    restored, and then deleted by hand.
-- 2. So a name can be taken by the time a client is restored. Restoring asks, under the lock that creating and renaming
--    take, so a restore and a new client at the same moment can't both have the name. As there, a client the person can't
--    open neither stands in the way nor shows that it's there.
--
-- No table is changed, and nothing is stored: an Undo and what it deletes have the same time, their transaction's.

-- ───────────────────────────── 1. what Undo deleted ─────────────────────────────
-- Security definer: only an import's maker and the firm's owners and admins read it, and the name is free for everybody.
create or replace function private.undo_deleted(client uuid, deleted timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.import_rows x
    join public.import_runs r on r.id = x.run_id
    where x.record_id = client and x.object = 'client' and x.outcome = 'created' and r.undone_at = deleted
  );
$$;
revoke all on function private.undo_deleted(uuid, timestamptz) from public, anon;
grant execute on function private.undo_deleted(uuid, timestamptz) to authenticated, service_role;

-- ───────────────────────────── 2. a live client of that name ─────────────────────────────
-- Another live client the person can open whose name is this but for case. By the folded name first, which has an index, but
-- for the two letters 20261228001572 tells of. Volatile, though it only reads: asked after the lock, it has to see what was
-- saved while waiting for it, and what the same statement has done to the rows before.
create or replace function private.live_client_named(ws uuid, called text, but uuid)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare
  folded text := private.fold(called);
begin
  if position('å' in lower(called)) > 0 or position('i' || chr(775) in lower(called)) > 0 then
    return exists (
      select 1 from public.clients c
      where c.workspace_id = ws and c.deleted_at is null and lower(c.name) = lower(called) and c.id <> but
    );
  end if;
  return exists (
    select 1 from public.clients c
    where c.workspace_id = ws and c.name_folded = folded and c.deleted_at is null and lower(c.name) = lower(called) and c.id <> but
  );
end;
$$;
revoke all on function private.live_client_named(uuid, text, uuid) from public, anon;
grant execute on function private.live_client_named(uuid, text, uuid) to authenticated, service_role;

-- ───────────────────────────── 3. a new name, and a changed one ─────────────────────────────
-- As 20261228001572's, but for what Undo deleted.
create or replace function private.client_name_free()
returns trigger language plpgsql set search_path = '' as $$
declare
  folded text := private.fold(new.name);
  -- Folded, these two letters may differ where the names don't.
  odd boolean := position('å' in lower(new.name)) > 0 or position('i' || chr(775) in lower(new.name)) > 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.workspace_id::text || '/' || pg_catalog.lower(new.name), 0)
  );
  if private.live_client_named(new.workspace_id, new.name, new.id) or exists (
    select 1 from public.clients c
    where c.workspace_id = new.workspace_id and c.deleted_at is not null and (odd or c.name_folded = folded)
      and lower(c.name) = lower(new.name) and c.id <> new.id and not private.undo_deleted(c.id, c.deleted_at)
  ) then
    raise exception 'a client named % already exists', new.name using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

-- ───────────────────────────── 4. a restored client ─────────────────────────────
-- Only a live client stands in its way. Of two deleted ones with one name, either can come back, and then the other can't.
-- P0001, as the other reasons a restore is refused: bulk_restore names the client and restores the rest.
create or replace function private.restored_name_free()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.workspace_id::text || '/' || pg_catalog.lower(new.name), 0)
  );
  if private.live_client_named(new.workspace_id, new.name, new.id) then
    raise exception 'name_taken' using errcode = 'P0001', hint = 'Another client has this name now. Rename that one first.';
  end if;
  return new;
end;
$$;
revoke all on function private.restored_name_free() from public, anon, authenticated;

-- After clients_check_deletion, which says when it's too late to restore at all.
create trigger clients_restored_name_free
  before update of deleted_at on public.clients
  for each row when (old.deleted_at is not null and new.deleted_at is null)
  execute function private.restored_name_free();
