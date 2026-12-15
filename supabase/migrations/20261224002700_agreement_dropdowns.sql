-- Agreements, part 7: a dropdown's choices.
--
-- A dropdown field lists its choices (attrs.choices, tidied by the app: trimmed, each once, at most 25 of up to 80
-- characters). The signer picks one, and signing keeps only one of the choices the agreement was sent with, each
-- read as the page shows it (on one line, trimmed, at most 80 characters), so a body written straight to the table
-- can't hold a choice the page offers and signing refuses. A dropdown with no choices (one placed before they
-- existed, or written without them) is still an answer they type.
--
-- `private.agreement_fields` returns each field's choices too: its return type changes, so it is dropped and made
-- again (the functions that call it are plpgsql or sql, read when they run, so none holds on to the old one).
-- `public.agreement_sign` is 20261224002100's, unchanged but for the dropdown branch.

drop function private.agreement_fields(jsonb);
create function private.agreement_fields(doc jsonb)
returns table (id text, kind text, role text, required boolean, label text, choices jsonb)
language sql immutable set search_path = '' as $$
  select f -> 'attrs' ->> 'id', f -> 'attrs' ->> 'kind', f -> 'attrs' ->> 'role',
         coalesce((f -> 'attrs' ->> 'required')::boolean, true), f -> 'attrs' ->> 'label',
         case when jsonb_typeof(f -> 'attrs' -> 'choices') = 'array' then f -> 'attrs' -> 'choices' end
  from jsonb_path_query(coalesce(doc, '{}'::jsonb), 'strict $.**? (@.type == "agreementField")') f;
$$;
revoke all on function private.agreement_fields(jsonb) from public, anon;
grant execute on function private.agreement_fields(jsonb) to authenticated, service_role;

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
      if v is null or jsonb_typeof(v) <> 'object' or v ->> 'method' not in ('typed', 'drawn')
         or (v ->> 'method' = 'typed' and coalesce(btrim(v ->> 'text'), '') = '')
         or (v ->> 'method' = 'drawn' and coalesce(v ->> 'image', '') = '') then
        if f.required then
          raise exception 'Sign every % field.', f.kind using errcode = 'P0001', hint = 'signing_incomplete';
        end if;
        continue;
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value, method, image)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, left(btrim(v ->> 'text'), 200), v ->> 'method',
              case when v ->> 'method' = 'drawn' then v ->> 'image' end);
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
                                                              'image', v2.image) order by v2.field_id)
                          from public.agreement_field_values v2 where v2.agreement_id = ag.id), '[]'::jsonb))::text, 'UTF8')), 'hex');
    update public.agreements set status = 'completed', completed_at = now(), content_hash = final_hash
    where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'completed', null, jsonb_build_object('hash', final_hash,
      'sent_hash', encode(sha256(convert_to(ag.sent_content::text, 'UTF8')), 'hex')));
    -- Everyone hears it's done; a signer's own link now opens the signed copy.
    insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path)
    select ag.id, ag.workspace_id, x.id, 'completed', x.name, x.email, format('Completed: %s', ag.title),
           format('Everyone has signed %s. A copy is kept with %s.', ag.title,
                  coalesce((select w.name from public.workspaces w where w.id = ag.workspace_id), 'the firm')),
           (select o.link_path from public.agreement_outbox o
            where o.recipient_id = x.id and o.kind = 'request' order by o.created_at desc limit 1)
    from public.agreement_recipients x where x.agreement_id = ag.id;
  elsif ag.signing_order then
    opened := private.agreement_open_links(ag, ag.sent_by);
  end if;
  return jsonb_build_object('status', ag.status, 'opened', opened);
end;
$$;
revoke all on function public.agreement_sign(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.agreement_sign(text, jsonb, boolean, text, text) to authenticated, service_role;
