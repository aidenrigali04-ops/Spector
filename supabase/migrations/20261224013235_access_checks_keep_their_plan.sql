-- M3 Messages, Slice 7: the four checks behind every read of a matter or a client keep their plan, so a page that asks
-- about thousands of them stays quick (docs/phases/m3-messages.md).
-- Postgres plans the query in a "language sql" function again for every statement that calls it, and these call each
-- other: a list of 1,000 clients spent most of its time planning the same four queries. In plpgsql each is planned
-- once. The rules are Clients' (M1), word for word: private.live_cover from 20261224003601, private.live_grant and
-- private.can_read_matter from 20261224012310, private.can_read_client from 20261224012910, which has to come first.

-- Without it this would apply, and then nobody could open a client or Messages.
do $$
begin
  if to_regprocedure('private.decided_by(text, uuid)') is null then
    raise exception 'Apply Clients'' merges migration, 20261224012910, before this one.';
  end if;
end;
$$;

-- The cover `who` holds on matter `m` now, if any: started, not expired, not ended. Of two that end together it's
-- always the same one.
create or replace function private.live_cover(m uuid, who uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select c.id
    from public.cover_matters cm
    join public.covers c on c.id = cm.cover_id
    where cm.matter_id = m and c.substitute_id = who and c.ended_at is null
      and c.starts_at <= now() and now() < c.expires_at
    order by c.expires_at desc, c.id
    limit 1
  );
end;
$$;

-- A live share of the matter, or of its client, for this member, made since they last joined the firm.
create or replace function private.live_grant(m uuid, c uuid, who uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.access_grants g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
    where g.grantee_id = who and g.revoked_at is null and g.created_at >= wm.created_at
      and (g.ends_at is null or now() < g.ends_at)
      and (g.matter_id = m or g.client_id = c)
  );
end;
$$;

-- The one read rule: the firm's, the matter's team's, or, for a team matter, an owner's, an admin's, a live cover's or a
-- live share's. Walled matters stay with their team.
create or replace function private.can_read_matter(m uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
        or (x.access = 'team' and private.live_cover(x.id, wm.user_id) is not null)
        or (x.access = 'team' and private.live_grant(x.id, x.client_id, wm.user_id))
      )
  );
end;
$$;

-- A client is seen by whoever can read one of its matters, and by the whole firm while it has none. A merged client has
-- none because they moved, so it's seen by whoever sees the client it went into.
create or replace function private.can_read_client(c uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1
    from public.clients x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = c
      and (
        exists (select 1 from public.matters mm where mm.client_id = x.id and private.can_read_matter(mm.id))
        or (
          not exists (select 1 from public.matters mm where mm.client_id = x.id)
          and (
            not exists (select 1 from public.record_merges r where r.object = 'client' and r.merged_id = x.id)
            or coalesce((select bool_or(private.can_read_matter(mm.id)) from public.matters mm
                         where mm.client_id = private.decided_by('client', x.id)), true)
          )
        )
      )
  );
end;
$$;
