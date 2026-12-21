-- Agreements, Slice 24: a signed copy for everyone copied in.
--
-- When the last person signs, each person outside the firm who was copied on the agreement gets a link of their own,
-- in the Outbox with everyone else's completed copy. It opens the copy made for people outside the firm, and nothing
-- else: it can never sign or decline (agreement_sign refuses it by name, and the rest act only on an open agreement),
-- and the page it opens lists only the signers and an approver on the other side, with no trail and no addresses. A
-- colleague at the firm who was copied gets no link: they open the agreement in Spector, if its wall lets them.
--
-- The link lasts as long as a signer's does: for as long as the agreement is kept (deleting it closes every link).
-- Agreements completed before this migration don't get links: their copied people were told to attach the copy.
--
-- `public.agreement_sign` is 20261224003000's but for the completion step and a copied person's link;
-- `public.agreement_for_signing` is 20261224003400's but for a copied person's link.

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
  firm_emails text[];
  copied record;
  token text;
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  if found_rec.id is null then
    raise exception 'This signing link isn''t valid.' using errcode = 'P0002', hint = 'signing_not_found';
  end if;
  if found_rec.role = 'cc' then
    raise exception 'This link opens the signed copy. There''s nothing to sign.' using errcode = 'P0001', hint = 'signing_copy_only';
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
    -- Each outside person who was copied gets a link of their own, which opens the signed copy and nothing else
    -- (agreement_for_signing). Nobody at the firm gets one: they open the agreement in Spector.
    select coalesce(array_agg(lower(p.email)), '{}') into firm_emails
    from public.workspace_members m join public.profiles p on p.id = m.user_id
    where m.workspace_id = ag.workspace_id and p.email is not null;
    for copied in
      select x.id from public.agreement_recipients x
      where x.agreement_id = ag.id and x.role = 'cc' and not lower(x.email) = any (firm_emails)
    loop
      token := private.agreement_new_token();
      update public.agreement_recipients set token_hash = private.agreement_token_hash(token) where id = copied.id;
      insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path)
      select ag.id, ag.workspace_id, x.id, 'completed', x.name, x.email, format('Completed: %s', ag.title),
             format('Everyone has signed %s. A copy is kept with %s.', ag.title,
                    coalesce((select w.name from public.workspaces w where w.id = ag.workspace_id), 'the firm')),
             '/sign/' || token
      from public.agreement_recipients x where x.id = copied.id;
    end loop;
    -- Everyone else hears it's done; a signer's own link now opens the signed copy.
    insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path)
    select ag.id, ag.workspace_id, x.id, 'completed', x.name, x.email, format('Completed: %s', ag.title),
           format('Everyone has signed %s. A copy is kept with %s.', ag.title,
                  coalesce((select w.name from public.workspaces w where w.id = ag.workspace_id), 'the firm')),
           (select o.link_path from public.agreement_outbox o
            where o.recipient_id = x.id and o.kind = 'request' order by o.created_at desc limit 1)
    from public.agreement_recipients x
    where x.agreement_id = ag.id
      and not exists (select 1 from public.agreement_outbox o where o.recipient_id = x.id and o.kind = 'completed');
  elsif ag.signing_order then
    opened := private.agreement_open_links(ag, ag.sent_by);
  end if;
  return jsonb_build_object('status', ag.status, 'opened', opened);
end;
$$;
revoke all on function public.agreement_sign(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.agreement_sign(text, jsonb, boolean, text, text) to authenticated, service_role;

-- What the signing page shows for a token, or null. A copied person's link shows the signed copy, without them.
create or replace function public.agreement_for_signing(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_rec public.agreement_recipients;
  hit record;
  ag public.agreements;
  -- The firm's own people, by the email they were added with: a member walled off the matter is still the firm's.
  firm_emails text[];
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  -- Someone copied in has a link only once everyone has signed, and it opens only the signed copy.
  if found_rec.id is null or (found_rec.role = 'cc' and ag.status <> 'completed') then
    return null;
  end if;
  select coalesce(array_agg(lower(p.email)), '{}') into firm_emails
  from public.workspace_members m join public.profiles p on p.id = m.user_id
  where m.workspace_id = ag.workspace_id and p.email is not null;
  return jsonb_build_object(
    'agreement', jsonb_build_object(
      'id', ag.id, 'title', ag.title, 'status', ag.status, 'sent_at', ag.sent_at, 'expires_at', ag.expires_at,
      'completed_at', ag.completed_at, 'signing_order', ag.signing_order, 'content_hash', ag.content_hash,
      'content', ag.sent_content -> 'content', 'variables', ag.sent_content -> 'variables',
      'message', ag.email_message),
    'firm', (select jsonb_build_object('name', w.name, 'timezone', coalesce(w.timezone, 'UTC'))
             from public.workspaces w where w.id = ag.workspace_id),
    'sender', (select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = ag.sent_by),
    'me', jsonb_build_object('id', found_rec.id, 'name', found_rec.name, 'email', found_rec.email, 'role', found_rec.role,
                             'role_key', found_rec.role_key, 'status', found_rec.status, 'color', found_rec.color,
                             'turn', found_rec.role <> 'cc' and private.agreement_turn(ag, found_rec)),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'role', r.role, 'role_key', r.role_key,
                                          'status', r.status, 'color', r.color, 'signing_order', r.signing_order,
                                          'completed_at', r.completed_at) order by r.signing_order, r.created_at)
      from public.agreement_recipients r
      where r.agreement_id = ag.id
        and ((r.id = found_rec.id and r.role <> 'cc')
             or lower(found_rec.email) = any (firm_emails)
             or r.role = 'signer'
             or (r.role = 'approver' and not lower(r.email) = any (firm_emails)))), '[]'::jsonb),
    'values', coalesce((
      select jsonb_agg(jsonb_build_object('field_id', v.field_id, 'recipient_id', v.recipient_id, 'kind', v.kind,
                                          'value', v.value, 'method', v.method, 'image', v.image,
                                          'style', v.style, 'at', v.at))
      from public.agreement_field_values v where v.agreement_id = ag.id), '[]'::jsonb));
end;
$$;
revoke all on function public.agreement_for_signing(text) from public, anon;
grant execute on function public.agreement_for_signing(text) to authenticated, service_role;
