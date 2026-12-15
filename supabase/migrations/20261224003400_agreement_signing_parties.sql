-- What a signing link tells the person holding it about everyone else on the agreement: who signs, and nothing of
-- how the firm handles it. A colleague asked to approve it, and anyone copied on it, stays the firm's business; an
-- approver on the other side (the client's own counsel, say) is named as a signer is. Someone at the firm, signing
-- or approving in Spector, sees everyone.
--
-- `public.agreement_for_signing` is 20261224003000's but for whom `recipients` lists.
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
  if found_rec.id is null then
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
                             'turn', private.agreement_turn(ag, found_rec)),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'role', r.role, 'role_key', r.role_key,
                                          'status', r.status, 'color', r.color, 'signing_order', r.signing_order,
                                          'completed_at', r.completed_at) order by r.signing_order, r.created_at)
      from public.agreement_recipients r
      where r.agreement_id = ag.id
        and (r.id = found_rec.id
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

-- Spector's own starters ask a client to say they consent to a conflict, or that they've read a contingency fee
-- agreement and have a copy. Written without a mark, a box is one they may leave empty; these are ones they must
-- tick to sign ("!"). Agreements already made keep the text they have, and a lawyer can make a box optional again.
update public.agreement_templates set body = replace(body, '[[checkbox:client:', '[[checkbox!:client:')
where workspace_id is null and source = 'spector' and body like '%[[checkbox:client:%';
update public.agreement_clauses set body = replace(body, '[[checkbox:client:', '[[checkbox!:client:')
where workspace_id is null and source = 'spector' and body like '%[[checkbox:client:%';
