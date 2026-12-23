-- Docs, slice 6a: the template gallery, by category; any document saved as one of the firm's templates; a firm
-- template made by someone who isn't an admin waits for an admin's approval before anyone else sees or uses it;
-- and Spector's starters with merge fields where the client, the matter, the firm and the lawyer fill in.
-- Merge fields are inline nodes in a template's content (packages/core/src/docs/merge-fields.ts), keyed as the
-- Agreements' variables are: one template library for both (docs/phases/phase-4-templates.md).

-- ───────────────────────────── the gallery's columns ─────────────────────────────
alter table public.document_templates
  add column category text not null default 'other'
    check (category in ('engagement', 'correspondence', 'litigation', 'transactional', 'real_estate', 'other')),
  add column description text not null default '' check (length(description) <= 300),
  add column status text not null default 'approved' check (status in ('pending', 'approved')),
  add column created_by uuid references auth.users (id) on delete set null,
  add column approved_by uuid references auth.users (id) on delete set null,
  add column approved_at timestamptz,
  add column updated_at timestamptz not null default now(),
  -- Spector's starters are always approved; a pending template carries no approval.
  add constraint document_templates_starter_approved_check check (source = 'firm' or status = 'approved'),
  add constraint document_templates_pending_check check (status = 'approved' or (approved_by is null and approved_at is null));
create index document_templates_created_by_idx on public.document_templates (created_by) where created_by is not null;
create index document_templates_approved_by_idx on public.document_templates (approved_by) where approved_by is not null;

-- A pending template is its maker's and the admins' until it's approved: nobody else sees it, so nobody else
-- starts a document from it (document_create reads templates as the caller).
drop policy document_templates_select on public.document_templates;
create policy document_templates_select on public.document_templates for select to authenticated
  using (
    workspace_id is null
    or ((select private.is_workspace_member(workspace_id))
      and (status = 'approved' or created_by = (select auth.uid()) or (select private.is_workspace_admin(workspace_id))))
  );

-- ───────────────────────────── Save as template ─────────────────────────────
-- A document the caller can open becomes one of the firm's templates, as it was last saved. An admin's is approved
-- at once; anyone else's waits. Its images belong to the document and its open suggestions to whoever made them,
-- so a document with either is refused until they're taken out, accepted or rejected.
create or replace function public.document_template_save(doc uuid, name text, category text, description text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  d public.documents;
  clean_name text := btrim(coalesce(name, ''));
  clean_description text := btrim(coalesce(description, ''));
  admin boolean;
  created uuid;
begin
  if who is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into d from public.documents x where x.id = doc and x.deleted_at is null;
  if not found or not private.document_visible_to(who, doc) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if length(clean_name) not between 1 and 120 or length(clean_description) > 300 or category is null
     or category not in ('engagement', 'correspondence', 'litigation', 'transactional', 'real_estate', 'other') then
    raise exception 'invalid' using errcode = '22023';
  end if;
  if jsonb_path_exists(d.content, '$.** ? (@.type == "image")') then
    raise exception 'has_images' using errcode = '22023';
  end if;
  if jsonb_path_exists(d.content, '$.**.marks ? (@.type == "insertion" || @.type == "deletion" || @.type == "modification")') then
    raise exception 'has_suggestions' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.document_templates t where t.workspace_id = d.workspace_id and lower(t.name) = lower(clean_name)
  ) then
    raise exception 'name_taken' using errcode = '23505';
  end if;
  admin := private.is_workspace_admin(d.workspace_id);
  insert into public.document_templates
    (workspace_id, name, source, content, body_text, category, description, status, created_by, approved_by, approved_at)
  values (d.workspace_id, clean_name, 'firm', d.content, d.body_text, category, clean_description,
    case when admin then 'approved' else 'pending' end, who,
    case when admin then who end, case when admin then now() end)
  returning id into created;
  return created;
end;
$$;

-- ───────────────────────────── approval and removal ─────────────────────────────
-- A firm template the caller may see but not act on is refused as forbidden; one they may not see is not found.
create or replace function private.document_template_for(tpl uuid, maker_may boolean)
returns public.document_templates language plpgsql stable security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  t public.document_templates;
begin
  select * into t from public.document_templates x where x.id = tpl and x.workspace_id is not null;
  if not found or who is null or not private.is_workspace_member(t.workspace_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if private.is_workspace_admin(t.workspace_id) or (maker_may and t.created_by = who) then
    return t;
  end if;
  if t.status = 'approved' or t.created_by = who then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  raise exception 'not_found' using errcode = 'P0002';
end;
$$;
revoke all on function private.document_template_for(uuid, boolean) from public, anon;
grant execute on function private.document_template_for(uuid, boolean) to authenticated, service_role;

-- An admin approves a waiting template; then everyone in the firm sees it and can start from it.
create or replace function public.document_template_approve(tpl uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.document_templates := private.document_template_for(tpl, false);
begin
  if t.status = 'approved' then
    return;
  end if;
  update public.document_templates x
  set status = 'approved', approved_by = (select auth.uid()), approved_at = now(), updated_at = now()
  where x.id = t.id;
end;
$$;

-- Its maker or an admin removes a firm template. Documents made from it keep their text.
create or replace function public.document_template_remove(tpl uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.document_templates := private.document_template_for(tpl, true);
begin
  delete from public.document_templates x where x.id = t.id;
end;
$$;

revoke all on function public.document_template_save(uuid, text, text, text) from public, anon;
revoke all on function public.document_template_approve(uuid) from public, anon;
revoke all on function public.document_template_remove(uuid) from public, anon;
grant execute on function public.document_template_save(uuid, text, text, text) to anon, authenticated, service_role;
grant execute on function public.document_template_approve(uuid) to anon, authenticated, service_role;
grant execute on function public.document_template_remove(uuid) to anon, authenticated, service_role;

-- ───────────────────────────── Spector's starters ─────────────────────────────
-- Their categories and descriptions, and their text with merge fields (STARTER_TEMPLATES in
-- packages/db/seed/docs.ts, which packages/db/test/seed-docs.test.ts compares with these rows).
update public.document_templates set category = 'transactional',
  description = 'Both sides keep each other''s confidential information private.'
  where id = 'd0c57a27-0000-4000-8000-000000000001';
update public.document_templates set category = 'engagement',
  description = 'Scope, fees and terms for a new client or matter.'
  where id = 'd0c57a27-0000-4000-8000-000000000002';
update public.document_templates set category = 'correspondence',
  description = 'Demands payment or performance before suit.'
  where id = 'd0c57a27-0000-4000-8000-000000000003';
update public.document_templates set category = 'litigation',
  description = 'Moves to dismiss a complaint, with the standard and argument.'
  where id = 'd0c57a27-0000-4000-8000-000000000004';
update public.document_templates set category = 'real_estate',
  description = 'Changes the term, rent or other terms of a lease.'
  where id = 'd0c57a27-0000-4000-8000-000000000005';
update public.document_templates set
  content = '{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Mutual NDA"}]},{"type":"paragraph","content":[{"type":"text","text":"This Mutual Non-Disclosure Agreement (the \"Agreement\") is entered into as of "},{"type":"mergeField","attrs":{"key":"Agreement.Date"}},{"type":"text","text":" between "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" and "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" (each a \"Party\"), in connection with a possible commercial relationship between them concerning "},{"type":"mergeField","attrs":{"key":"Matter.Name"}},{"type":"text","text":"."}]},{"type":"paragraph","content":[{"type":"text","text":"Each Party expects to share confidential information with the other so that both can evaluate that relationship. Each wishes to protect what it shares, and the Parties agree as follows."}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Definitions"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"\"Confidential Information\" means all non-public information that one Party (the \"Discloser\") gives the other (the \"Recipient\"), in any form, that is marked confidential or that a reasonable person would understand to be confidential from its nature and the circumstances of disclosure, including business plans, pricing, customer lists, source code, designs and financial statements."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Confidential Information does not include information that the Recipient can show is or becomes public through no act or omission of the Recipient, was lawfully known to the Recipient before disclosure, is lawfully received from a third party free of any duty of confidentiality, or is developed independently without use of the Discloser''s information."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"\"Representatives\" means a Party''s officers, employees, attorneys, accountants and professional advisers who need to know Confidential Information for the Purpose and who are bound by duties of confidentiality at least as protective as those in this Agreement."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"\"Purpose\" means the Parties'' evaluation and negotiation of a possible transaction relating to "},{"type":"mergeField","attrs":{"key":"Matter.Name"}},{"type":"text","text":", and no other use."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Obligations of the Recipient"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will use the Discloser''s Confidential Information only for the Purpose and will not disclose it to anyone other than its Representatives, each of whom it will direct to comply with this Agreement and for whose breach it remains responsible."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will protect Confidential Information with at least the care it uses for its own information of similar importance, and in no event less than reasonable care."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will tell the Discloser promptly in writing on learning of any unauthorized use or disclosure, and will cooperate to regain possession of the information and to prevent further misuse."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If the law or a court order requires the Recipient to disclose Confidential Information, it will give the Discloser prompt notice, where the law allows, so that the Discloser may seek a protective order, and will disclose only the portion that it is legally required to disclose."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will not reverse engineer any software, sample or prototype it receives, and will make copies of Confidential Information only as the Purpose requires, each copy keeping the Discloser''s proprietary legends."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Term and return of information"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Agreement applies to Confidential Information disclosed during "},{"type":"mergeField","attrs":{"key":"Terms.Term"}},{"type":"text","text":" from the date above. Each Party''s obligations continue for three years after the last disclosure, and for any trade secret for as long as it remains a trade secret under applicable law."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Either Party may end further disclosures on thirty days'' written notice to the other. Ending disclosures does not end the Recipient''s duties for information already received."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Within "},{"type":"mergeField","attrs":{"key":"Terms.Days"}},{"type":"text","text":" days after the Discloser asks in writing, the Recipient will return or destroy the Discloser''s Confidential Information and confirm that it has done so in writing, except that it may keep copies that the law requires it to keep and copies held in routine electronic backups, which stay subject to this Agreement."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"All Confidential Information remains the property of the Discloser. Nothing in this Agreement grants the Recipient any license or other right in it, and the Discloser makes no warranty about its accuracy or completeness."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"General terms"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules, and the state and federal courts located in New York County have exclusive jurisdiction over any dispute arising from it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each Party agrees that a breach of this Agreement may cause the Discloser irreparable harm for which money damages would be an inadequate remedy, and that the Discloser may seek an injunction without posting a bond, in addition to any other remedy."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Neither Party is obliged to disclose any particular information or to enter into any transaction with the other, and each may end its discussions at any time."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Agreement is the Parties'' entire agreement about its subject and replaces earlier discussions on it. It may be changed only in a writing signed by both Parties, and may be signed in counterparts, including by electronic signature."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Signed by the Parties'' authorized representatives as of the date above."}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":": Signature ____________________  Name ____________________  Title ____________________"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":": Signature ____________________  Name ____________________  Title ____________________"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Name"},"marks":[{"type":"bold"}]}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Firm.Name"}}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Email"}}]},{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}]}'::jsonb,
  body_text = 'Mutual NDA
This Mutual Non-Disclosure Agreement (the "Agreement") is entered into as of [Date] between [Client name] and [Other party] (each a "Party"), in connection with a possible commercial relationship between them concerning [Matter name].
Each Party expects to share confidential information with the other so that both can evaluate that relationship. Each wishes to protect what it shares, and the Parties agree as follows.
Definitions
"Confidential Information" means all non-public information that one Party (the "Discloser") gives the other (the "Recipient"), in any form, that is marked confidential or that a reasonable person would understand to be confidential from its nature and the circumstances of disclosure, including business plans, pricing, customer lists, source code, designs and financial statements.
Confidential Information does not include information that the Recipient can show is or becomes public through no act or omission of the Recipient, was lawfully known to the Recipient before disclosure, is lawfully received from a third party free of any duty of confidentiality, or is developed independently without use of the Discloser''s information.
"Representatives" means a Party''s officers, employees, attorneys, accountants and professional advisers who need to know Confidential Information for the Purpose and who are bound by duties of confidentiality at least as protective as those in this Agreement.
"Purpose" means the Parties'' evaluation and negotiation of a possible transaction relating to [Matter name], and no other use.
Obligations of the Recipient
The Recipient will use the Discloser''s Confidential Information only for the Purpose and will not disclose it to anyone other than its Representatives, each of whom it will direct to comply with this Agreement and for whose breach it remains responsible.
The Recipient will protect Confidential Information with at least the care it uses for its own information of similar importance, and in no event less than reasonable care.
The Recipient will tell the Discloser promptly in writing on learning of any unauthorized use or disclosure, and will cooperate to regain possession of the information and to prevent further misuse.
If the law or a court order requires the Recipient to disclose Confidential Information, it will give the Discloser prompt notice, where the law allows, so that the Discloser may seek a protective order, and will disclose only the portion that it is legally required to disclose.
The Recipient will not reverse engineer any software, sample or prototype it receives, and will make copies of Confidential Information only as the Purpose requires, each copy keeping the Discloser''s proprietary legends.
Term and return of information
This Agreement applies to Confidential Information disclosed during [Term] from the date above. Each Party''s obligations continue for three years after the last disclosure, and for any trade secret for as long as it remains a trade secret under applicable law.
Either Party may end further disclosures on thirty days'' written notice to the other. Ending disclosures does not end the Recipient''s duties for information already received.
Within [Days] days after the Discloser asks in writing, the Recipient will return or destroy the Discloser''s Confidential Information and confirm that it has done so in writing, except that it may keep copies that the law requires it to keep and copies held in routine electronic backups, which stay subject to this Agreement.
All Confidential Information remains the property of the Discloser. Nothing in this Agreement grants the Recipient any license or other right in it, and the Discloser makes no warranty about its accuracy or completeness.
General terms
This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules, and the state and federal courts located in New York County have exclusive jurisdiction over any dispute arising from it.
Each Party agrees that a breach of this Agreement may cause the Discloser irreparable harm for which money damages would be an inadequate remedy, and that the Discloser may seek an injunction without posting a bond, in addition to any other remedy.
Neither Party is obliged to disclose any particular information or to enter into any transaction with the other, and each may end its discussions at any time.
This Agreement is the Parties'' entire agreement about its subject and replaces earlier discussions on it. It may be changed only in a writing signed by both Parties, and may be signed in counterparts, including by electronic signature.
Signed by the Parties'' authorized representatives as of the date above.
[Client name]: Signature ____________________  Name ____________________  Title ____________________
[Other party]: Signature ____________________  Name ____________________  Title ____________________
[Responsible lawyer]
[Firm name]
[Lawyer email]
(212) 555-0100'
  where id = 'd0c57a27-0000-4000-8000-000000000001';
update public.document_templates set
  content = '{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Engagement letter"}]},{"type":"paragraph","content":[{"type":"text","text":"Dear "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":":"}]},{"type":"paragraph","content":[{"type":"text","text":"Thank you for choosing "},{"type":"mergeField","attrs":{"key":"Firm.Name"}},{"type":"text","text":". This letter confirms the terms on which we will represent you in "},{"type":"mergeField","attrs":{"key":"Matter.Name"}},{"type":"text","text":". Please read it carefully, sign where indicated and return it to us. Our work begins when we have your signed copy and the retainer described below."}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Scope of the engagement"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We will represent you in "},{"type":"mergeField","attrs":{"key":"Matter.Name"}},{"type":"text","text":" (the \"Matter\"). Our engagement is limited to the Matter. It does not include appeals, tax advice, or any other matter unless we agree to it in writing."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Name"}},{"type":"text","text":" will be primarily responsible for your Matter. Other lawyers and paralegals of the firm may assist when that serves you well and keeps fees reasonable."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We will keep you reasonably informed, answer your questions promptly and consult you on significant decisions. The decision whether to settle, and on what terms, is always yours."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We cannot guarantee any outcome. Anything we say about the likely result is our professional opinion only and is not a promise."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You agree to give us complete and accurate information, to respond promptly to our requests, and to tell us right away of any change in your address, contact details or the facts."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Fees, retainer and billing"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Our fees are based on the time we spend, at the hourly rates in effect when the work is done. "},{"type":"mergeField","attrs":{"key":"Lawyer.Name"}},{"type":"text","text":"''s rate is $525 an hour, associates'' rates are $375 and paralegals'' are $185, and time is recorded in tenths of an hour."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We ask for an advance retainer of "},{"type":"mergeField","attrs":{"key":"Terms.Amount"}},{"type":"text","text":". We hold it in our attorney trust account and apply it to our invoices, and we will ask you to replenish it when it falls below one third of its original amount."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Expenses such as court filing fees, transcripts, couriers and experts are billed at our cost. We will ask for your approval before incurring any single expense above $1,000."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We invoice monthly, itemized by date, timekeeper and task, and invoices are payable within thirty days. Please raise any question about an invoice within thirty days of receiving it so that we can resolve it promptly."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If we disagree about a fee, you may have the right to arbitration under Part 137 of the Rules of the Chief Administrator of the Courts of the State of New York. We will give you the details on request."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Ending the engagement and your file"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You may end our engagement at any time by written notice. You remain responsible for fees and expenses incurred up to that date."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We may withdraw as the Rules of Professional Conduct allow, for example if our invoices go unpaid or you insist on a course we consider improper. We would give you reasonable notice and take steps to protect your interests."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Unless we agree otherwise, our engagement ends when we have completed the work described above and sent our final invoice."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We keep your file for seven years after the Matter closes and may then destroy it without further notice, unless you ask us for it first."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Email is convenient but not perfectly secure. Please tell us if you would like us to use another method for sensitive documents."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"If these terms are acceptable, please sign below and return a copy to us with the retainer."}]},{"type":"paragraph","content":[{"type":"text","text":"Agreed and accepted: "},{"type":"mergeField","attrs":{"key":"Client.Name"}}]},{"type":"paragraph","content":[{"type":"text","text":"By ____________________  Date ____________________"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Name"},"marks":[{"type":"bold"}]}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Firm.Name"}}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Email"}}]},{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}]}'::jsonb,
  body_text = 'Engagement letter
Dear [Client name]:
Thank you for choosing [Firm name]. This letter confirms the terms on which we will represent you in [Matter name]. Please read it carefully, sign where indicated and return it to us. Our work begins when we have your signed copy and the retainer described below.
Scope of the engagement
We will represent you in [Matter name] (the "Matter"). Our engagement is limited to the Matter. It does not include appeals, tax advice, or any other matter unless we agree to it in writing.
[Responsible lawyer] will be primarily responsible for your Matter. Other lawyers and paralegals of the firm may assist when that serves you well and keeps fees reasonable.
We will keep you reasonably informed, answer your questions promptly and consult you on significant decisions. The decision whether to settle, and on what terms, is always yours.
We cannot guarantee any outcome. Anything we say about the likely result is our professional opinion only and is not a promise.
You agree to give us complete and accurate information, to respond promptly to our requests, and to tell us right away of any change in your address, contact details or the facts.
Fees, retainer and billing
Our fees are based on the time we spend, at the hourly rates in effect when the work is done. [Responsible lawyer]''s rate is $525 an hour, associates'' rates are $375 and paralegals'' are $185, and time is recorded in tenths of an hour.
We ask for an advance retainer of [Amount]. We hold it in our attorney trust account and apply it to our invoices, and we will ask you to replenish it when it falls below one third of its original amount.
Expenses such as court filing fees, transcripts, couriers and experts are billed at our cost. We will ask for your approval before incurring any single expense above $1,000.
We invoice monthly, itemized by date, timekeeper and task, and invoices are payable within thirty days. Please raise any question about an invoice within thirty days of receiving it so that we can resolve it promptly.
If we disagree about a fee, you may have the right to arbitration under Part 137 of the Rules of the Chief Administrator of the Courts of the State of New York. We will give you the details on request.
Ending the engagement and your file
You may end our engagement at any time by written notice. You remain responsible for fees and expenses incurred up to that date.
We may withdraw as the Rules of Professional Conduct allow, for example if our invoices go unpaid or you insist on a course we consider improper. We would give you reasonable notice and take steps to protect your interests.
Unless we agree otherwise, our engagement ends when we have completed the work described above and sent our final invoice.
We keep your file for seven years after the Matter closes and may then destroy it without further notice, unless you ask us for it first.
Email is convenient but not perfectly secure. Please tell us if you would like us to use another method for sensitive documents.
If these terms are acceptable, please sign below and return a copy to us with the retainer.
Agreed and accepted: [Client name]
By ____________________  Date ____________________
[Responsible lawyer]
[Firm name]
[Lawyer email]
(212) 555-0100'
  where id = 'd0c57a27-0000-4000-8000-000000000002';
update public.document_templates set
  content = '{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Demand letter"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Agreement.Date"}}]},{"type":"paragraph","content":[{"type":"text","text":"VIA EMAIL AND OVERNIGHT COURIER"}]},{"type":"paragraph","content":[{"type":"text","text":"Re: "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" and "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":": "},{"type":"mergeField","attrs":{"key":"Matter.Name"}}]},{"type":"paragraph","content":[{"type":"text","text":"Dear Sir or Madam:"}]},{"type":"paragraph","content":[{"type":"text","text":"This firm represents "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" in the matter above. We write to demand that "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" pay the amount described below, and cure the breaches we describe, within "},{"type":"mergeField","attrs":{"key":"Terms.Days"}},{"type":"text","text":" days of the date of this letter."}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"The facts"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" agreed in writing to provide goods and services to "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" on the terms of the parties'' agreement, and "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" has performed every material obligation it undertook."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" accepted delivery and the benefit of that performance, and did not object to the quality or timing of any of it before the invoices became overdue."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Despite repeated written and oral requests, including emails from "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":"''s accounting staff, "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" has not paid the outstanding invoices, which total "},{"type":"mergeField","attrs":{"key":"Terms.Amount"}},{"type":"text","text":" before interest and costs."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"On two occasions "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":"''s representatives acknowledged the debt and promised payment. No payment followed."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Interest on the overdue amount runs under the agreement and under CPLR 5004 at the statutory rate of nine percent a year."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Our client''s claims"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":"''s failure to pay is a breach of contract. "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" is entitled to the unpaid balance, interest and, where the agreement provides for it, the reasonable attorneys'' fees and costs it incurs to collect."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"In the alternative, "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" has been unjustly enriched by keeping the benefit of "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":"''s performance without paying for it, and in equity and good conscience it should not be allowed to do so."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":"''s conduct may support further claims, and "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" reserves all of them."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This letter is not a complete statement of the facts or of "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":"''s claims, and nothing in it waives any right or remedy, all of which are reserved."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"What "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" requires"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Within "},{"type":"mergeField","attrs":{"key":"Terms.Days"}},{"type":"text","text":" days of the date of this letter, pay "},{"type":"mergeField","attrs":{"key":"Terms.Amount"}},{"type":"text","text":" by wire transfer. We will send wire instructions on request, which you should confirm by telephone before sending funds."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Preserve all documents, emails, text messages and other records about the agreement, "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":"''s performance and the invoices, including those on personal devices and accounts. Destroying them after you receive this letter may lead to sanctions."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Direct all communications about this matter to the undersigned, and do not contact "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" or its staff directly."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If we do not receive payment in full, we are authorized to begin an action without further notice and to seek all available relief."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" would prefer to resolve this without litigation. If you or your counsel would like to talk, please call us at (212) 555-0100."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Very truly yours,"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Name"},"marks":[{"type":"bold"}]}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Firm.Name"}}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Email"}}]},{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}]}'::jsonb,
  body_text = 'Demand letter
[Date]
VIA EMAIL AND OVERNIGHT COURIER
Re: [Client name] and [Other party]: [Matter name]
Dear Sir or Madam:
This firm represents [Client name] in the matter above. We write to demand that [Other party] pay the amount described below, and cure the breaches we describe, within [Days] days of the date of this letter.
The facts
[Client name] agreed in writing to provide goods and services to [Other party] on the terms of the parties'' agreement, and [Client name] has performed every material obligation it undertook.
[Other party] accepted delivery and the benefit of that performance, and did not object to the quality or timing of any of it before the invoices became overdue.
Despite repeated written and oral requests, including emails from [Client name]''s accounting staff, [Other party] has not paid the outstanding invoices, which total [Amount] before interest and costs.
On two occasions [Other party]''s representatives acknowledged the debt and promised payment. No payment followed.
Interest on the overdue amount runs under the agreement and under CPLR 5004 at the statutory rate of nine percent a year.
Our client''s claims
[Other party]''s failure to pay is a breach of contract. [Client name] is entitled to the unpaid balance, interest and, where the agreement provides for it, the reasonable attorneys'' fees and costs it incurs to collect.
In the alternative, [Other party] has been unjustly enriched by keeping the benefit of [Client name]''s performance without paying for it, and in equity and good conscience it should not be allowed to do so.
[Other party]''s conduct may support further claims, and [Client name] reserves all of them.
This letter is not a complete statement of the facts or of [Client name]''s claims, and nothing in it waives any right or remedy, all of which are reserved.
What [Client name] requires
Within [Days] days of the date of this letter, pay [Amount] by wire transfer. We will send wire instructions on request, which you should confirm by telephone before sending funds.
Preserve all documents, emails, text messages and other records about the agreement, [Client name]''s performance and the invoices, including those on personal devices and accounts. Destroying them after you receive this letter may lead to sanctions.
Direct all communications about this matter to the undersigned, and do not contact [Client name] or its staff directly.
If we do not receive payment in full, we are authorized to begin an action without further notice and to seek all available relief.
[Client name] would prefer to resolve this without litigation. If you or your counsel would like to talk, please call us at (212) 555-0100.
Very truly yours,
[Responsible lawyer]
[Firm name]
[Lawyer email]
(212) 555-0100'
  where id = 'd0c57a27-0000-4000-8000-000000000003';
update public.document_templates set
  content = '{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Motion to dismiss"}]},{"type":"paragraph","content":[{"type":"text","text":"SUPREME COURT OF THE STATE OF NEW YORK, COUNTY OF NEW YORK"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Matter.Name"}},{"type":"text","text":": Memorandum of law in support of the motion to dismiss the complaint"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":", by its attorneys "},{"type":"mergeField","attrs":{"key":"Firm.Name"}},{"type":"text","text":", moves under CPLR 3211(a)(1) and (a)(7) for an order dismissing the complaint of "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" for failure to state a cause of action, and for such other relief as the court finds just."}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Preliminary statement"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The complaint pleads conclusions, not facts. On this motion the court accepts the facts alleged as true and gives the plaintiff every favorable inference, but allegations that are bare legal conclusions, or that documentary evidence flatly contradicts, are not entitled to that consideration. Leon v. Martinez, 84 N.Y.2d 83, 87-88 (1994)."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The first cause of action, for breach of contract, does not identify a single provision of the agreement that "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" is said to have breached."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The remaining causes of action restate the contract claim in other words and are barred because a written agreement governs the subject."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Background"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The facts below come from the complaint and the agreement attached to it, and are assumed true for this motion only."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The agreement contains an integration clause, a limit on each party''s liability and a requirement that a party claiming breach give written notice and thirty days to cure."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The complaint alleges no written notice and no opportunity to cure, and it alleges no loss that the agreement does not exclude."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Argument"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point I. The contract claim fails. A claim for breach of contract requires an agreement, the plaintiff''s own performance, the defendant''s breach and resulting damages, and the complaint pleads the last three only in conclusory terms."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point II. The tort claims are duplicative. A tort claim that merely restates a claim for breach of contract, without a duty independent of the contract, is not viable."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point III. The documentary evidence conclusively refutes the claims. The agreement''s notice-and-cure clause is a condition of suit that the plaintiff did not satisfy, and CPLR 3211(a)(1) requires dismissal."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point IV. The unjust enrichment claim is barred, because a valid written contract governs the subject matter of the dispute and the plaintiff may not recover in quasi-contract for it."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Conclusion"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"For these reasons "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" respectfully requests that the court dismiss the complaint in its entirety, with prejudice, and grant such other relief as is just."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Dated: New York, New York, "},{"type":"mergeField","attrs":{"key":"Agreement.Date"}}]},{"type":"paragraph","content":[{"type":"text","text":"Respectfully submitted,"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Name"},"marks":[{"type":"bold"}]}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Firm.Name"}}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Email"}}]},{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}]}'::jsonb,
  body_text = 'Motion to dismiss
SUPREME COURT OF THE STATE OF NEW YORK, COUNTY OF NEW YORK
[Matter name]: Memorandum of law in support of the motion to dismiss the complaint
[Client name], by its attorneys [Firm name], moves under CPLR 3211(a)(1) and (a)(7) for an order dismissing the complaint of [Other party] for failure to state a cause of action, and for such other relief as the court finds just.
Preliminary statement
The complaint pleads conclusions, not facts. On this motion the court accepts the facts alleged as true and gives the plaintiff every favorable inference, but allegations that are bare legal conclusions, or that documentary evidence flatly contradicts, are not entitled to that consideration. Leon v. Martinez, 84 N.Y.2d 83, 87-88 (1994).
The first cause of action, for breach of contract, does not identify a single provision of the agreement that [Client name] is said to have breached.
The remaining causes of action restate the contract claim in other words and are barred because a written agreement governs the subject.
Background
The facts below come from the complaint and the agreement attached to it, and are assumed true for this motion only.
The agreement contains an integration clause, a limit on each party''s liability and a requirement that a party claiming breach give written notice and thirty days to cure.
The complaint alleges no written notice and no opportunity to cure, and it alleges no loss that the agreement does not exclude.
Argument
Point I. The contract claim fails. A claim for breach of contract requires an agreement, the plaintiff''s own performance, the defendant''s breach and resulting damages, and the complaint pleads the last three only in conclusory terms.
Point II. The tort claims are duplicative. A tort claim that merely restates a claim for breach of contract, without a duty independent of the contract, is not viable.
Point III. The documentary evidence conclusively refutes the claims. The agreement''s notice-and-cure clause is a condition of suit that the plaintiff did not satisfy, and CPLR 3211(a)(1) requires dismissal.
Point IV. The unjust enrichment claim is barred, because a valid written contract governs the subject matter of the dispute and the plaintiff may not recover in quasi-contract for it.
Conclusion
For these reasons [Client name] respectfully requests that the court dismiss the complaint in its entirety, with prejudice, and grant such other relief as is just.
Dated: New York, New York, [Date]
Respectfully submitted,
[Responsible lawyer]
[Firm name]
[Lawyer email]
(212) 555-0100'
  where id = 'd0c57a27-0000-4000-8000-000000000004';
update public.document_templates set
  content = '{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Lease amendment"}]},{"type":"paragraph","content":[{"type":"text","text":"FIRST AMENDMENT TO LEASE"}]},{"type":"paragraph","content":[{"type":"text","text":"This First Amendment to Lease (the \"Amendment\") is made as of "},{"type":"mergeField","attrs":{"key":"Agreement.Date"}},{"type":"text","text":" between "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":" (\"Landlord\") and "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":" (\"Tenant\"), and amends the lease between them for the premises described in "},{"type":"mergeField","attrs":{"key":"Matter.Name"}},{"type":"text","text":" (the \"Lease\"). Capitalized terms not defined here have the meanings the Lease gives them."}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Term and rent"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Term is extended for "},{"type":"mergeField","attrs":{"key":"Terms.Term"}},{"type":"text","text":" (the \"Extension Term\") beginning on the day after the current expiration date, on the terms of the Lease as amended by this Amendment."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Base Rent during the Extension Term is "},{"type":"mergeField","attrs":{"key":"Terms.Amount"}},{"type":"text","text":" per month, increasing by three percent on each anniversary of the first day of the Extension Term."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord grants Tenant one month of abated Base Rent at the start of the Extension Term, provided Tenant is not then in default beyond any notice and cure period."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord will keep holding Tenant''s security deposit on the terms of the Lease and of Section 7-103 of the New York General Obligations Law."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tenant''s share of operating expenses and real estate taxes continues as the Lease provides, except that annual increases in controllable operating expenses will not exceed five percent over the prior year."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Premises and use"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord''s approval of Tenant''s alterations will not be unreasonably withheld, conditioned or delayed, and an alteration is deemed approved if Landlord does not respond within fifteen business days after a complete request."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The permitted use remains general office use and now includes ancillary storage and a pantry for Tenant''s staff."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord will finish its planned work on the building lobby and elevators within ninety days, and if it does not, Tenant will receive a day-for-day credit against Base Rent."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Before marketing any adjacent space on Tenant''s floor to others, Landlord will offer it to Tenant, who will have fifteen business days to accept on the terms offered."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months'' written notice and payment of the unamortized cost of Landlord''s allowance and commission."}]}]}]},{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"General provisions"}]},{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Except as this Amendment changes it, the Lease is unchanged and remains in full force. If the Lease and this Amendment conflict, this Amendment controls."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each party confirms that it has authority to sign this Amendment, and Landlord confirms that any consent its mortgagee requires has been obtained."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each party states that it dealt with no broker about this Amendment other than one it has named to the other in writing, and will indemnify the other against any other broker''s claim."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord confirms that the Lease is in effect, that rent is paid through the month in which this Amendment is signed, and that it knows of no default by Tenant."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Amendment is governed by New York law and may be signed in counterparts, including by electronic signature."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Landlord: "},{"type":"mergeField","attrs":{"key":"Counterparty.Name"}},{"type":"text","text":"  By ____________________  Date ____________________"}]},{"type":"paragraph","content":[{"type":"text","text":"Tenant: "},{"type":"mergeField","attrs":{"key":"Client.Name"}},{"type":"text","text":"  By ____________________  Date ____________________"}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Name"},"marks":[{"type":"bold"}]}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Firm.Name"}}]},{"type":"paragraph","content":[{"type":"mergeField","attrs":{"key":"Lawyer.Email"}}]},{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}]}'::jsonb,
  body_text = 'Lease amendment
FIRST AMENDMENT TO LEASE
This First Amendment to Lease (the "Amendment") is made as of [Date] between [Other party] ("Landlord") and [Client name] ("Tenant"), and amends the lease between them for the premises described in [Matter name] (the "Lease"). Capitalized terms not defined here have the meanings the Lease gives them.
Term and rent
The Term is extended for [Term] (the "Extension Term") beginning on the day after the current expiration date, on the terms of the Lease as amended by this Amendment.
Base Rent during the Extension Term is [Amount] per month, increasing by three percent on each anniversary of the first day of the Extension Term.
Landlord grants Tenant one month of abated Base Rent at the start of the Extension Term, provided Tenant is not then in default beyond any notice and cure period.
Landlord will keep holding Tenant''s security deposit on the terms of the Lease and of Section 7-103 of the New York General Obligations Law.
Tenant''s share of operating expenses and real estate taxes continues as the Lease provides, except that annual increases in controllable operating expenses will not exceed five percent over the prior year.
Premises and use
Landlord''s approval of Tenant''s alterations will not be unreasonably withheld, conditioned or delayed, and an alteration is deemed approved if Landlord does not respond within fifteen business days after a complete request.
The permitted use remains general office use and now includes ancillary storage and a pantry for Tenant''s staff.
Landlord will finish its planned work on the building lobby and elevators within ninety days, and if it does not, Tenant will receive a day-for-day credit against Base Rent.
Before marketing any adjacent space on Tenant''s floor to others, Landlord will offer it to Tenant, who will have fifteen business days to accept on the terms offered.
Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months'' written notice and payment of the unamortized cost of Landlord''s allowance and commission.
General provisions
Except as this Amendment changes it, the Lease is unchanged and remains in full force. If the Lease and this Amendment conflict, this Amendment controls.
Each party confirms that it has authority to sign this Amendment, and Landlord confirms that any consent its mortgagee requires has been obtained.
Each party states that it dealt with no broker about this Amendment other than one it has named to the other in writing, and will indemnify the other against any other broker''s claim.
Landlord confirms that the Lease is in effect, that rent is paid through the month in which this Amendment is signed, and that it knows of no default by Tenant.
This Amendment is governed by New York law and may be signed in counterparts, including by electronic signature.
Landlord: [Other party]  By ____________________  Date ____________________
Tenant: [Client name]  By ____________________  Date ____________________
[Responsible lawyer]
[Firm name]
[Lawyer email]
(212) 555-0100'
  where id = 'd0c57a27-0000-4000-8000-000000000005';
