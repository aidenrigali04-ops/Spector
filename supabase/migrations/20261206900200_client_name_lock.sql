-- Client names: close the race in which two people creating (or renaming to) the same name at the same
-- instant both succeed, because neither sees the other's uncommitted row.
--
-- Why a lock and not a unique index: the wall. The name check is security invoker on purpose: it sees only
-- the clients the person can read, so a client behind a wall neither blocks a new name nor confirms that it
-- exists (matter-access.test.ts, "an attorney off the Ridgeway team creates a client with Ridgeway's
-- name, with no hint"). A firm-wide unique index would refuse that name and so confirm the walled client.
-- Do not replace this with a unique index.
--
-- The trigger now first takes a transaction-scoped advisory lock on (firm, lower(name)), so two such
-- statements run one after the other; under read committed the second's existence query takes a fresh
-- snapshot after the first commits, and sees that row only if the person may read it. The trigger already
-- fires on insert and on update of name or workspace_id. Key: hashtextextended(<firm uuid text> || '/' ||
-- lower(name), 0), a 64-bit hash of an unambiguous string (a uuid's text is always 36 characters); a
-- collision only costs a short wait. Visibility and the error are unchanged.

create or replace function private.client_name_free()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.workspace_id::text || '/' || pg_catalog.lower(new.name), 0)
  );
  if exists (
    select 1 from public.clients c
    where c.workspace_id = new.workspace_id and lower(c.name) = lower(new.name) and c.id <> new.id
  ) then
    raise exception 'a client named % already exists', new.name using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;
