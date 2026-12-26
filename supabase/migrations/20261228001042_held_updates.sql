-- M1 Clients and matters: an update that was held for review, and two people who add a party at once.
--
-- 1. An update to a client that somebody held for an attorney's review goes out only when an attorney, an admin or the
--    owner sends it, also after it went back to draft, which anyone who can open it may still do to change it. It
--    remembers that it was held (held_at, which only the database writes).
-- 2. Two people who add a party to the same matter at the same moment no longer shut each other out: one waits for the
--    other. Adding a party holds its matter in place, and the trigger that puts its conflict check on hold asked for
--    more than that needs.

-- The table it changes, at once: it lets go and tries again while somebody holds it, and stops after a while with nothing changed.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.client_updates in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'This table is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

alter table public.client_updates add column held_at timestamptz;

-- 20261224012660's, with held_at.
create or replace function private.check_update_move()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'held', 'sent') then
      raise exception 'An update starts as a draft, held for review, or sent.' using errcode = '23514';
    end if;
    new.approved_by := null;
    new.approved_at := null;
    new.delivered_at := null;
    new.failed_reason := null;
    new.held_at := case when new.status = 'held' then now() end;
    new.sent_at := case when new.status = 'sent' then least(coalesce(new.sent_at, now()), now()) end;
    return new;
  end if;

  if old.status not in ('draft', 'held')
     and (new.body is distinct from old.body or new.channel is distinct from old.channel
          or new.matter_id is distinct from old.matter_id
          -- On a matter it's always that matter's client (client_from_matter); on the client alone it moves only as a
          -- merge moves the client.
          or (new.client_id is distinct from old.client_id and new.matter_id is null and not exists (
                select 1 from public.record_merges r
                where r.object = 'client' and r.merged_id = old.client_id and r.kept_id = new.client_id))) then
    raise exception 'A sent update can''t be changed.' using errcode = '23514';
  end if;

  -- When somebody first held it for review: what every later move goes by, back to draft and on.
  new.held_at := coalesce(old.held_at, case when 'held' in (old.status, new.status) then now() end);
  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status in ('held', 'sent'))
      or (old.status = 'held' and new.status in ('draft', 'sent'))
      or (old.status = 'sent' and new.status in ('delivered', 'failed'))
      or (old.status = 'failed' and new.status = 'sent')
    ) then
      raise exception 'An update can''t go from % to %.', old.status, new.status using errcode = '23514';
    end if;
    if new.status = 'sent' and (old.status = 'held' or (old.status = 'draft' and old.held_at is not null)) then
      if not private.can_review_in_firm(old.workspace_id) then
        raise exception '%', case old.status when 'held' then 'Only an attorney can approve a held update.'
          else 'This update was held for review, so an attorney has to approve it.' end using errcode = '42501';
      end if;
      new.approved_by := me;
      new.approved_at := now();
    elsif new.status <> 'sent' then
      new.approved_by := old.approved_by;
      new.approved_at := old.approved_at;
    end if;
    if new.status = 'sent' then
      new.sent_at := now();
      new.failed_reason := null;
      new.delivered_at := null;
    elsif new.status = 'delivered' then
      -- A delivery confirmed later may be dated when it happened, never before it was sent or in the future.
      new.delivered_at := least(greatest(coalesce(new.delivered_at, now()), old.sent_at), now());
      new.sent_at := old.sent_at;
    elsif new.status = 'failed' then
      new.sent_at := old.sent_at;
      new.delivered_at := null;
    else
      new.sent_at := null;
    end if;
  else
    -- No status change: the dates and approval stay as the moves set them.
    new.sent_at := old.sent_at;
    new.delivered_at := old.delivered_at;
    new.failed_reason := old.failed_reason;
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- 20261224003910's, whose lock on the matter kept out everyone who had just added a row to it. This one keeps out only
-- whoever changes the matter too.
do $$
declare
  was text := pg_get_functiondef('private.reopen_conflicts()'::regprocedure);
  now_is text := replace(was, 'and t.deleted_at is null for update;', 'and t.deleted_at is null for no key update;');
begin
  if now_is = was then
    raise exception 'private.reopen_conflicts() isn''t the function this expects';
  end if;
  execute now_is;
end;
$$;
