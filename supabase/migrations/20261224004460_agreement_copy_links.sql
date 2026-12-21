-- Agreements, a signed copy for people only copied in. Until now someone outside the firm who was copied on an
-- agreement had no link: the firm printed the copy for outsiders and attached it to an email. Now, when the last
-- person signs, each of them gets a link of their own in the Outbox. It opens that copy (the agreement and who signed
-- it) and nothing else: no signing, no trail, no addresses, nobody else who approved or was copied.
--
-- The link is a token whose hash is kept in its own column, `copy_token_hash`, never in `token_hash`: every signing
-- function finds a recipient by `token_hash` (private.agreement_by_token), so a copy link can't open the signing page,
-- sign, decline or be marked viewed, whatever the page does with it. It lasts as long as a signer's link to the signed
-- copy does: while the agreement is kept. Moving the agreement to the trash closes it; a completed agreement can't be
-- reverted. Agreements already completed get theirs here, so the Outbox has a link for every copy still to pass on.
--
-- `public.agreement_sign` is 20261224003000's but for the completion step's outbox messages.

alter table public.agreement_recipients
  add column copy_token_hash text unique,
  add constraint agreement_recipients_copy_link_cc check (copy_token_hash is null or role = 'cc');
alter table public.agreement_outbox drop constraint agreement_outbox_link_path_check;
alter table public.agreement_outbox add constraint agreement_outbox_link_path_check
  check (link_path is null or link_path ~ '^/(sign|copy)/[0-9a-f]{64}$');

-- A member never writes a copy link: 20261224001000's guard, which keeps `token_hash` the database's, keeps
-- `copy_token_hash` the database's too (cleared on insert, refused on update), so nobody holds a link they chose.
create or replace function private.agreement_recipient_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  ag_id uuid := case when tg_op = 'DELETE' then old.agreement_id else new.agreement_id end;
  st text;
begin
  if auth.uid() is null or current_user not in ('anon', 'authenticated') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select a.status into st from public.agreements a where a.id = ag_id;
  if st is distinct from 'draft' then
    raise exception 'A sent agreement''s recipients can''t be changed. Revert it to a draft first.' using errcode = 'P0001',
      hint = 'agreement_not_draft';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.viewed_at := null;
    new.completed_at := null;
    new.decline_reason := null;
    new.token_hash := null;
    new.copy_token_hash := null;
    new.created_at := now();
  elsif tg_op = 'UPDATE' then
    if new.agreement_id is distinct from old.agreement_id or new.workspace_id is distinct from old.workspace_id then
      raise exception 'A recipient stays on their agreement.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status or new.viewed_at is distinct from old.viewed_at
       or new.completed_at is distinct from old.completed_at or new.decline_reason is distinct from old.decline_reason
       or new.token_hash is distinct from old.token_hash or new.copy_token_hash is distinct from old.copy_token_hash
       or new.created_at is distinct from old.created_at then
      raise exception 'A recipient''s signing state changes only as they sign.' using errcode = '42501';
    end if;
  end if;
  perform private.agreement_touch(ag_id);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Gives each outside person copied on a completed agreement a link to the copy for outsiders, if they have none
-- yet; returns each new link's path by recipient. Someone at the firm reads it in Spector and gets none.
create or replace function private.agreement_issue_copy_links(ag public.agreements)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r record;
  token text;
  links jsonb := '{}'::jsonb;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database issues copy links' using errcode = 'insufficient_privilege';
  end if;
  for r in
    select x.id from public.agreement_recipients x
    where x.agreement_id = ag.id and x.role = 'cc' and x.copy_token_hash is null
      and private.agreement_recipient_member(ag.id, x.email) is null
    order by x.signing_order, x.created_at
  loop
    token := private.agreement_new_token();
    update public.agreement_recipients set copy_token_hash = private.agreement_token_hash(token) where id = r.id;
    links := links || jsonb_build_object(r.id::text, '/copy/' || token);
  end loop;
  return links;
end;
$$;
-- Granted and refused inside, like every function members can reach (rls.test.ts "function grants").
revoke all on function private.agreement_issue_copy_links(public.agreements) from public, anon;
grant execute on function private.agreement_issue_copy_links(public.agreements) to authenticated, service_role;

-- A signer signs (or an approver approves): with consent to sign electronically, and every required field of
-- theirs filled. Dates, names and emails are the database's, not the page's. The last one completes it.
create or replace function public.agreement_sign(
  p_token text, p_values jsonb, p_consent boolean, p_ip text default null, p_user_agent text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_rec public.agreement_recipients;
  hit record;
  ag public.agreements;
  f record;
  v jsonb;
  tz text;
  label text;
  remaining integer;
  opened integer := 0;
  final_hash text;
  copies jsonb;
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  if found_rec.id is null then
    raise exception 'This signing link isn''t valid.' using errcode = 'P0002', hint = 'signing_not_found';
  end if;
  if ag.status not in ('sent', 'viewed') then
    raise exception 'This agreement is %.', ag.status using errcode = 'P0001', hint = 'signing_closed';
  end if;
  if found_rec.role not in ('signer', 'approver') or found_rec.status not in ('sent', 'viewed') then
    raise exception 'You''ve already finished.' using errcode = 'P0001', hint = 'signing_done';
  end if;
  if not private.agreement_turn(ag, found_rec) then
    raise exception 'It isn''t your turn to sign yet.' using errcode = 'P0001', hint = 'signing_not_turn';
  end if;
  if p_consent is not true then
    raise exception 'Agree to sign electronically first.' using errcode = 'P0001', hint = 'signing_consent';
  end if;
  if p_values is not null and jsonb_typeof(p_values) <> 'object' then
    raise exception 'The values aren''t readable.' using errcode = '22023', hint = 'signing_invalid';
  end if;

  select coalesce(w.timezone, 'UTC') into tz from public.workspaces w where w.id = ag.workspace_id;
  label := format('%s (%s)', found_rec.name, found_rec.email);

  for f in select * from private.agreement_fields(ag.sent_content -> 'content') x
           where found_rec.role = 'signer' and x.role = found_rec.role_key
  loop
    v := coalesce(p_values, '{}'::jsonb) -> f.id;
    if f.kind = 'date' then
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, to_char(now() at time zone tz, 'FMMonth FMDD, YYYY'));
    elsif f.kind = 'name' then
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, found_rec.name);
    elsif f.kind = 'email' then
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, found_rec.email);
    elsif f.kind in ('signature', 'initials') then
      if v is null or jsonb_typeof(v) <> 'object' or v ->> 'method' not in ('typed', 'drawn', 'uploaded')
         or (v ->> 'method' = 'typed' and coalesce(btrim(v ->> 'text'), '') = '')
         or (v ->> 'method' in ('drawn', 'uploaded') and coalesce(v ->> 'image', '') = '') then
        if f.required then
          raise exception 'Sign every % field.', f.kind using errcode = 'P0001', hint = 'signing_incomplete';
        end if;
        continue;
      end if;
      -- A typed one is written in one of three hands (the first, unless they chose another).
      if v ->> 'method' = 'typed' and coalesce(v ->> 'style', 'script') not in ('script', 'formal', 'casual') then
        raise exception 'Choose one of the signature styles shown.' using errcode = 'P0001', hint = 'signing_invalid';
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value, method, image, style)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, left(btrim(v ->> 'text'), 200), v ->> 'method',
              case when v ->> 'method' in ('drawn', 'uploaded') then v ->> 'image' end,
              case when v ->> 'method' = 'typed' then coalesce(v ->> 'style', 'script') end);
    elsif f.kind = 'checkbox' then
      if f.required and coalesce(v #>> '{}', 'false') <> 'true' then
        raise exception 'Tick every required box.' using errcode = 'P0001', hint = 'signing_incomplete';
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, case when v #>> '{}' = 'true' then 'true' else 'false' end);
    elsif f.kind = 'dropdown' and exists (
      select 1 from jsonb_array_elements(coalesce(f.choices, '[]'::jsonb)) c
      where jsonb_typeof(c) = 'string' and left(btrim(regexp_replace(c #>> '{}', '\s+', ' ', 'g')), 80) <> '') then
      -- One of its choices, as the page listed them when it was sent; nothing else is kept.
      if coalesce(btrim(v #>> '{}'), '') = '' then
        if f.required then
          raise exception 'Choose an answer in every required dropdown.' using errcode = 'P0001', hint = 'signing_incomplete';
        end if;
        continue;
      end if;
      if not exists (select 1 from jsonb_array_elements(f.choices) c
                     where jsonb_typeof(c) = 'string' and left(btrim(regexp_replace(c #>> '{}', '\s+', ' ', 'g')), 80) = left(btrim(regexp_replace(v #>> '{}', '\s+', ' ', 'g')), 80)) then
        raise exception 'Choose one of the listed answers for %.', coalesce(f.label, 'the dropdown')
          using errcode = 'P0001', hint = 'signing_invalid';
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, left(btrim(regexp_replace(v #>> '{}', '\s+', ' ', 'g')), 80));
    else
      if coalesce(btrim(v #>> '{}'), '') = '' then
        if f.required then
          raise exception 'Fill in every required field.' using errcode = 'P0001', hint = 'signing_incomplete';
        end if;
        continue;
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, left(btrim(v #>> '{}'), 1000));
    end if;
  end loop;

  update public.agreement_recipients
  set status = case when found_rec.role = 'approver' then 'approved' else 'signed' end,
      completed_at = now(), viewed_at = coalesce(viewed_at, now())
  where id = found_rec.id;
  perform private.agreement_log(ag, case when found_rec.role = 'approver' then 'approved' else 'signed' end, found_rec.id,
    jsonb_build_object('consent', true), label, left(p_ip, 64), p_user_agent);

  select count(*) into remaining from public.agreement_recipients x
  where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status not in ('signed', 'approved');
  if remaining = 0 then
    final_hash := encode(sha256(convert_to(jsonb_build_object(
      'sent', ag.sent_content,
      'values', coalesce((select jsonb_agg(jsonb_build_object('field', v2.field_id, 'value', v2.value, 'method', v2.method,
                                                              'image', v2.image, 'style', v2.style) order by v2.field_id)
                          from public.agreement_field_values v2 where v2.agreement_id = ag.id), '[]'::jsonb))::text, 'UTF8')), 'hex');
    update public.agreements set status = 'completed', completed_at = now(), content_hash = final_hash
    where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'completed', null, jsonb_build_object('hash', final_hash,
      'sent_hash', encode(sha256(convert_to(ag.sent_content::text, 'UTF8')), 'hex')));
    -- Everyone hears it's done; a signer's own link now opens the signed copy, and someone outside the firm who was
    -- only copied in gets a link of their own to the copy for outsiders.
    copies := private.agreement_issue_copy_links(ag);
    insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path)
    select ag.id, ag.workspace_id, x.id, 'completed', x.name, x.email, format('Completed: %s', ag.title),
           format('Everyone has signed %s. A copy is kept with %s.', ag.title,
                  coalesce((select w.name from public.workspaces w where w.id = ag.workspace_id), 'the firm')),
           coalesce((select o.link_path from public.agreement_outbox o
                     where o.recipient_id = x.id and o.kind = 'request' order by o.created_at desc limit 1),
                    copies ->> x.id::text)
    from public.agreement_recipients x where x.agreement_id = ag.id;
  elsif ag.signing_order then
    opened := private.agreement_open_links(ag, ag.sent_by);
  end if;
  return jsonb_build_object('status', ag.status, 'opened', opened);
end;
$$;
revoke all on function public.agreement_sign(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.agreement_sign(text, jsonb, boolean, text, text) to authenticated, service_role;

-- What a copy link opens, or null: a completed agreement's copy for people outside the firm, as its signers' links
-- show it (agreement_for_signing). The agreement as sent with what its signers filled in, who signed and when (its
-- signers, and an approver who isn't at the firm), and the two fingerprints. Never an address, a device, the
-- matter, the trail, the firm's own approver or anyone else copied in.
create or replace function public.agreement_copy(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  rec public.agreement_recipients;
  ag public.agreements;
  firm_emails text[];
  named uuid[];
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into rec from public.agreement_recipients r where r.copy_token_hash = private.agreement_token_hash(p_token);
  if rec.id is null then
    return null;
  end if;
  select * into ag from public.agreements a
  where a.id = rec.agreement_id and a.deleted_at is null and a.status = 'completed';
  if ag.id is null then
    return null;
  end if;
  select coalesce(array_agg(lower(p.email)), '{}') into firm_emails
  from public.workspace_members m join public.profiles p on p.id = m.user_id
  where m.workspace_id = ag.workspace_id and p.email is not null;
  select coalesce(array_agg(r.id), '{}') into named
  from public.agreement_recipients r
  where r.agreement_id = ag.id
    and (r.role = 'signer' or (r.role = 'approver' and not lower(r.email) = any (firm_emails)));
  return jsonb_build_object(
    'agreement', jsonb_build_object(
      'id', ag.id, 'title', ag.title, 'status', ag.status, 'sent_at', ag.sent_at, 'completed_at', ag.completed_at,
      'content_hash', ag.content_hash,
      'client_name', (select c.name from public.clients c where c.id = ag.client_id),
      'recipients', coalesce((
        select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'role', r.role, 'role_key', r.role_key,
                                            'status', r.status, 'color', r.color, 'signing_order', r.signing_order,
                                            'viewed_at', r.viewed_at, 'completed_at', r.completed_at,
                                            'decline_reason', r.decline_reason) order by r.signing_order, r.created_at)
        from public.agreement_recipients r where r.id = any (named)), '[]'::jsonb),
      'values', coalesce((
        select jsonb_agg(jsonb_build_object('field_id', v.field_id, 'recipient_id', v.recipient_id, 'kind', v.kind,
                                            'value', v.value, 'method', v.method, 'image', v.image,
                                            'style', v.style, 'at', v.at) order by v.field_id)
        from public.agreement_field_values v where v.agreement_id = ag.id and v.recipient_id = any (named)), '[]'::jsonb),
      -- The fingerprint of the text as sent is read from the completion; nothing else of the trail goes.
      'sent_hash', (select e.details ->> 'sent_hash' from public.agreement_events e
                    where e.agreement_id = ag.id and e.kind = 'completed' order by e.id desc limit 1)),
    'sent', jsonb_build_object('content', ag.sent_content -> 'content', 'variables', ag.sent_content -> 'variables'),
    'firm', (select jsonb_build_object('name', w.name, 'timezone', coalesce(w.timezone, 'UTC'))
             from public.workspaces w where w.id = ag.workspace_id));
end;
$$;
revoke all on function public.agreement_copy(text) from public, anon;
grant execute on function public.agreement_copy(text) to authenticated, service_role;

-- Agreements already completed: each outside person copied in gets their link now, on the copy message the
-- completion queued for them (which kept no link). Whether it was already passed on stays as it was.
do $$
declare
  ag public.agreements;
  links jsonb;
begin
  for ag in
    select a.* from public.agreements a
    where a.status = 'completed' and a.deleted_at is null
      and exists (select 1 from public.agreement_recipients x where x.agreement_id = a.id and x.role = 'cc')
  loop
    links := private.agreement_issue_copy_links(ag);
    update public.agreement_outbox o set link_path = links ->> o.recipient_id::text
    where o.agreement_id = ag.id and o.kind = 'completed' and o.link_path is null and links ? o.recipient_id::text;
  end loop;
end;
$$;
