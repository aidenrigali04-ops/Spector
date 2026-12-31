import "server-only";
import {
  agreementText,
  BLANK_ROLES,
  blankAgreement,
  checkAgreementBody,
  esignExclusions,
  fieldsIn,
  blankProblem,
  blanksLeft,
  feeTableGaps,
  hasWords,
  insertField,
  insertMarkup,
  replaceInBody,
  timesInBody,
  isAgreementStatus,
  markupToDoc,
  missingVariables,
  NO_WORDS,
  ownParty,
  planMove,
  planRemove,
  rearrange,
  recordVariables,
  sectionsLike,
  sectionsNamed,
  sectionsOf,
  variableInfo,
  variablesIn,
  type AgreementField,
  type AgreementsQuery,
  type AgreementStatus,
  type Exclusion,
  type FieldKind,
  type PMDoc,
  type RecipientRole,
  type RecipientStatus,
  type Section,
  type SignatureMethod,
  type SignatureStyle,
  type VariableValues,
} from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { call, row, rows } from "../sql";
import type { FirmRole } from "../viewer";
import { setAgreementRetainerOn } from "./retainers";

/*
 * Agreements, read and written as the signed-in member: row-level security and the matter walls decide what they
 * see, and the database refuses what they may not do (edit a sent agreement, move a status, file behind a wall).
 * Each function takes the transaction and the reader, so the action runner, the pages and the tests share them.
 */

export interface AgreementReader {
  id: string;
  name: string;
  email: string;
  role: FirmRole;
  firm: { id: string; name: string; timezone: string };
}

/** Owners, admins and attorneys send, remind and void; paralegals and staff prepare. As the database says. */
export const canSend = (role: FirmRole) => role === "owner" || role === "admin" || role === "attorney";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Something the reader asked for that isn't there for them: missing, removed, another firm's or walled. */
export class AgreementNotFound extends Error {
  constructor(what = "agreement") {
    super(`${what} not found`);
  }
}

export interface IndexRecipient {
  id: string;
  name: string;
  email: string;
  role: RecipientRole;
  status: RecipientStatus;
  signing_order: number;
  color: number;
}

export interface AgreementRow {
  id: string;
  title: string;
  status: AgreementStatus;
  client_id: string;
  client_name: string;
  matter_id: string | null;
  matter_number: string | null;
  matter_title: string | null;
  owner_id: string;
  owner_name: string | null;
  value_cents: number | null;
  currency: string;
  expires_at: string | null;
  sent_at: string | null;
  completed_at: string | null;
  created_at: string;
  recipients: IndexRecipient[];
  last_event_kind: string | null;
  last_event_at: string | null;
  last_event_actor: string | null;
  last_activity_at: string;
  /** It's the reader's to sign or approve now (private.agreement_can_act), or a draft waiting on their approval. */
  my_turn: boolean;
  /** A draft's approval to send, while it holds it back: waiting on the reader, on someone else, or changes asked for. */
  approval_hold: "mine" | "pending" | "changes" | null;
}

export type StatusCounts = Record<AgreementStatus | "all", number>;

const ORDER: Record<AgreementsQuery["sort"], string> = {
  activity: "last_activity_at desc, id",
  title: "lower(title), id",
  created: "created_at desc, id",
  value: "value_cents desc nulls last, last_activity_at desc, id",
};

/**
 * Whether the reader (by email, at parameter `emailParam`) can sign or approve an agreement right now: the
 * database's own rule, private.agreement_can_act, so every page, list and count says the same as signing does.
 */
const readerCanAct = (agreementId: string, emailParam: number) =>
  `exists (select 1 from public.agreement_recipients r join public.agreements ag on ag.id = r.agreement_id
           where r.agreement_id = ${agreementId} and lower(r.email) = lower($${emailParam})
             and private.agreement_can_act(ag, r))`;

/** Whether a draft waits on the reader (by user id, at parameter `idParam`) to approve it before it's sent. */
const readerApproves = (agreementId: string, idParam: number) =>
  `exists (select 1 from public.agreement_approvals x join public.agreements ag on ag.id = x.agreement_id
           where x.agreement_id = ${agreementId} and x.status = 'pending' and ag.status = 'draft' and x.approver_id = $${idParam}
             and exists (select 1 from public.workspace_members m
                         where m.workspace_id = ag.workspace_id and m.user_id = x.approver_id and m.role::text in ('owner', 'admin', 'attorney')))`;

// The same, asked only where the status allows it: on a desk of thousands, most agreements are over.
const waitsToSign = (index: string, emailParam: number) => `(${index}.status in ('sent', 'viewed') and ${readerCanAct(`${index}.id`, emailParam)})`;
const waitsToApprove = (index: string, idParam: number) => `(${index}.status = 'draft' and ${readerApproves(`${index}.id`, idParam)})`;

/**
 * The agreements `where` picks out of the index, as the list and the desk show them. `where` names its parameters
 * from $1; the reader's own (their email and id) are added after them.
 */
export async function agreementRowsOn(
  q: Queryable,
  reader: AgreementReader,
  { where, params, order, limit }: { where: string; params: unknown[]; order: string; limit: number },
): Promise<AgreementRow[]> {
  const email = params.length + 1;
  const me = params.length + 2;
  return rows<AgreementRow>(
    q,
    `select id, title, status, client_id, client_name, matter_id, matter_number, matter_title, owner_id, owner_name,
       value_cents, currency, expires_at, sent_at, completed_at, created_at, recipients,
       last_event_kind, last_event_at, last_event_actor, last_activity_at,
       ${waitsToSign("agreement_index", email)} or ${waitsToApprove("agreement_index", me)} as my_turn,
       (select case when x.status = 'pending' and x.approver_id = $${me} and ${readerApproves("agreement_index.id", me)} then 'mine' else x.status end
        from public.agreement_approvals x
        where x.agreement_id = agreement_index.id and agreement_index.status = 'draft' and x.status in ('pending', 'changes')) as approval_hold
     from public.agreement_index where ${where} order by ${order} limit $${me + 1}`,
    [...params, reader.email, reader.id, limit],
  );
}

/** The home's list and its status counts. The counts follow the search, owner and client, not the status. */
export async function listAgreementsOn(
  q: Queryable,
  reader: AgreementReader,
  query: AgreementsQuery,
  limit = 200,
  order = ORDER[query.sort],
): Promise<{ agreements: AgreementRow[]; counts: StatusCounts; more: boolean }> {
  const where = ["workspace_id = $1", "deleted_at is null"];
  const params: unknown[] = [reader.firm.id];
  if (query.q) {
    params.push(`%${query.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const like = `$${params.length}`;
    where.push(
      `(search_text like private.fold(${like}) or lower(client_name) like ${like} or lower(matter_title) like ${like} or lower(matter_number) like ${like})`,
    );
  }
  if (query.owner === "me") {
    // Theirs: they made it (or it was handed to them), sent it, or sign or approve it.
    params.push(reader.id, reader.email);
    const [me, email] = [`$${params.length - 1}`, `$${params.length}`];
    where.push(
      `(owner_id = ${me}
        or exists (select 1 from public.agreements ag where ag.id = agreement_index.id and ag.sent_by = ${me})
        or exists (select 1 from public.agreement_recipients r
                   where r.agreement_id = agreement_index.id and r.role <> 'cc' and lower(r.email) = lower(${email})))`,
    );
  }
  if (query.owner === "turn") {
    // Waiting on them: to sign or approve now, to approve before it's sent, or sent back to them to change (to whoever
    // asked, while they're at the firm; then to its owner).
    params.push(reader.email, reader.id);
    const me = params.length;
    where.push(
      `(${waitsToSign("agreement_index", me - 1)} or ${waitsToApprove("agreement_index", me)}
        or (status = 'draft' and exists (select 1 from public.agreement_approvals x
              where x.agreement_id = agreement_index.id and x.status = 'changes' and $${me} = coalesce(
                (select m.user_id from public.workspace_members m where m.workspace_id = x.workspace_id and m.user_id = x.requested_by),
                agreement_index.owner_id))))`,
    );
  }
  if (query.client) {
    params.push(query.client);
    where.push(`client_id = $${params.length}`);
  }
  if (query.matter) {
    params.push(query.matter);
    where.push(`matter_id = $${params.length}`);
  }
  const base = where.join(" and ");
  const counted = await rows<{ status: string; n: number }>(
    q,
    `select status, count(*)::int as n from public.agreement_index where ${base} group by status`,
    params,
  );
  const counts = { all: 0, draft: 0, sent: 0, viewed: 0, completed: 0, declined: 0, expired: 0, voided: 0 } as StatusCounts;
  for (const c of counted) {
    if (isAgreementStatus(c.status)) {
      counts[c.status] = c.n;
      counts.all += c.n;
    }
  }
  const listParams = [...params];
  let filtered = base;
  if (query.status !== "all") {
    listParams.push(query.status);
    filtered += ` and status = $${listParams.length}`;
  }
  const found = await agreementRowsOn(q, reader, { where: filtered, params: listParams, order, limit: limit + 1 });
  return { agreements: found.slice(0, limit), counts, more: found.length > limit };
}

export interface AgreementTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  roles: { key: string; label: string; kind: RecipientRole }[];
  source: "firm" | "spector";
  updated_at: string;
  updated_by_name: string | null;
  /** The first lines, for the gallery's card. */
  preview: string[];
}

/** A line of nothing but fields and variables not yet filled in. */
export const ONLY_BLANKS = /^(\[[^\]]*\]\s*)+$/;

export async function listAgreementTemplatesOn(q: Queryable, reader: AgreementReader): Promise<AgreementTemplate[]> {
  const found = await rows<Omit<AgreementTemplate, "preview"> & { body: string; content: PMDoc | null }>(
    q,
    `select t.id, t.name, t.category, t.description, t.roles, t.source, t.body, t.content, t.updated_at,
       coalesce(nullif(p.display_name, ''), p.email) as updated_by_name
     from public.agreement_templates t left join public.profiles p on p.id = t.updated_by
     where t.workspace_id is null or t.workspace_id = $1 order by t.source = 'spector', t.name, t.id`,
    [reader.firm.id],
  );
  return found.map(({ body, content, ...t }) => ({
    ...t,
    // Lines that are only a blank to fill ("[Client.Address]") say nothing on a small page.
    preview: agreementText(content ?? markupToDoc(body))
      .split("\n")
      .filter((line) => line.trim() && !ONLY_BLANKS.test(line.trim()))
      .slice(0, 8),
  }));
}

export interface ClientForAgreement {
  client: { id: string; name: string };
  matters: { id: string; number: string; title: string; closed: boolean }[];
  /** The client's people with an email: who can sign for them. */
  people: { id: string; name: string; email: string; title: string | null }[];
}

/** What New agreement needs once a client is picked: its matters the reader works on, and the people who can sign for it. */
export async function clientForAgreementOn(q: Queryable, reader: AgreementReader, clientId: string): Promise<ClientForAgreement | null> {
  if (!UUID.test(clientId)) return null;
  const client = await row<{ id: string; name: string }>(
    q,
    "select id, name from public.clients where workspace_id = $1 and id = $2 and deleted_at is null",
    [reader.firm.id, clientId],
  );
  if (!client) return null;
  const [matters, people] = await Promise.all([
    rows<ClientForAgreement["matters"][number]>(
      q,
      `select id, number, name as title, status = 'closed' as closed from public.matters
       where workspace_id = $1 and client_id = $2 and deleted_at is null and not private.views_matter_only(id)
       order by status = 'closed', number, id`,
      [reader.firm.id, clientId],
    ),
    rows<ClientForAgreement["people"][number]>(
      q,
      `select id, trim(first_name || coalesce(' ' || last_name, '')) as name, email, title from public.people
       where workspace_id = $1 and client_id = $2 and deleted_at is null and email is not null
       order by created_at, id`,
      [reader.firm.id, clientId],
    ),
  ]);
  return { client, matters, people };
}

export interface AgreementEvent {
  id: number;
  kind: string;
  at: string;
  actor_label: string | null;
  recipient_id: string | null;
  ip: string | null;
  user_agent: string | null;
  details: Record<string, unknown>;
}

export interface AgreementDetail extends Omit<AgreementRow, "last_event_kind" | "last_event_at" | "last_event_actor" | "approval_hold"> {
  content: PMDoc;
  variables: VariableValues;
  body_text: string;
  revision: number;
  /** The text's version, as the editor's saves name it: values and recipients changing don't change it. */
  body_version: string;
  signing_order: boolean;
  remind_every_days: number | null;
  email_subject: string | null;
  email_message: string | null;
  template_id: string | null;
  template_name: string | null;
  updated_at: string;
  deleted_at: string | null;
  events: AgreementEvent[];
  recipients: (IndexRecipient & {
    role_key: string | null;
    person_id: string | null;
    viewed_at: string | null;
    completed_at: string | null;
    decline_reason: string | null;
    /** Someone at the firm: they sign in Spector, from this page, and nothing is passed on to them. */
    in_app: boolean;
    /** They can sign or approve right now: their link is open and it's their turn (private.agreement_can_act). */
    turn: boolean;
    /** Their link asks for an access code before it opens (never the code itself). */
    access_code: boolean;
  })[];
  /** The reader's own place on it, when they sign or approve it. */
  me: MyPlace | null;
  /** The text's fingerprint: the sent text's once it's out, the signed copy's once complete. */
  content_hash: string | null;
  voided_at: string | null;
  void_reason: string | null;
  voided_by_name: string | null;
  /** What signers filled in, by field. */
  values: FieldValue[];
  /** The messages sent for it, newest first: the signing links to pass on. */
  outbox: OutboxMessage[];
  /** Worked out from the body: what's still empty, the fields and who fills them, and what looks excluded. */
  missing: string[];
  usedVariables: string[];
  fields: AgreementField[];
  exclusions: Exclusion[];
  canSend: boolean;
  /** Where its approval to send stands: who was asked, their answer, and whether it's still as approved. */
  approval: ApprovalState;
  /** For a draft, the lawyers the reader could ask to approve it (never themselves); none once it's sent. */
  approvers: Approver[];
}

/** Where an agreement's approval to send stands (public.agreement_approval_state), and what the reader may do. */
export interface ApprovalState {
  /** Null when nobody has asked; then it sends without one. */
  status: "pending" | "approved" | "changes" | null;
  requested_by: string | null;
  requested_by_name: string | null;
  approver_id: string | null;
  approver_name: string | null;
  note: string | null;
  decision_note: string | null;
  requested_at: string | null;
  decided_at: string | null;
  /** Approved, and still as it was approved: its text, values and who it goes to. */
  current: boolean;
  /** Waiting on someone who is still a lawyer who can open it; if not, it waits for a withdrawal. */
  approver_can_decide: boolean;
  /** The agreement as it stands: what an approval now would be of, so nobody approves a version they didn't see. */
  fingerprint: string | null;
  /** The reader is the one asked, and it's waiting on them. */
  mine: boolean;
  /** The reader may take the request back: they asked, or they're an owner or admin. */
  can_withdraw: boolean;
}

/** A lawyer who could approve an agreement. */
export interface Approver {
  user_id: string;
  name: string;
  role: FirmRole;
}

const NO_APPROVAL: ApprovalState = {
  status: null,
  requested_by: null,
  requested_by_name: null,
  approver_id: null,
  approver_name: null,
  note: null,
  decision_note: null,
  requested_at: null,
  decided_at: null,
  current: false,
  approver_can_decide: false,
  fingerprint: null,
  mine: false,
  can_withdraw: false,
};

/** An agreement's approval state for the reader; nobody-asked when it isn't theirs to see. */
export async function approvalStateOn(
  q: Queryable,
  reader: AgreementReader,
  agreementId: string,
): Promise<ApprovalState> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  const raw = await call<Partial<ApprovalState> | null>(q, "public.agreement_approval_state($1)", [
    agreementId,
  ]);
  if (!raw) return NO_APPROVAL;
  const state = { ...NO_APPROVAL, ...raw };
  return {
    ...state,
    mine: state.status === "pending" && state.approver_id === reader.id && state.approver_can_decide,
    can_withdraw:
      state.status === "pending" &&
      (state.requested_by === reader.id || reader.role === "owner" || reader.role === "admin"),
  };
}

/** The lawyers who could approve an agreement for the reader: those who can open it, never the reader. */
export async function listApproversOn(
  q: Queryable,
  _reader: AgreementReader,
  agreementId: string,
): Promise<Approver[]> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  return rows<Approver>(q, "select user_id, name, role from public.agreement_approvers($1)", [
    agreementId,
  ]);
}

/** Asks a lawyer to approve a draft before it's sent (public.request_agreement_approval says who can't be asked). */
export async function requestApprovalOn(
  q: Queryable,
  _reader: AgreementReader,
  input: { agreement_id: string; approver_id: string; note?: string | null },
): Promise<{ status: "pending"; approver_id: string; approver_name: string }> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  if (!UUID.test(input.approver_id))
    throw Object.assign(new Error("Only a lawyer who can open this agreement approves it."), {
      hint: "approval_approver",
    });
  return call(q, "public.request_agreement_approval($1, $2, $3)", [
    input.agreement_id,
    input.approver_id,
    input.note ?? null,
  ]);
}

/** The approver's answer: approve it, or ask for changes (saying what), of the version they saw when given. */
export async function decideApprovalOn(
  q: Queryable,
  _reader: AgreementReader,
  input: {
    agreement_id: string;
    approve: boolean;
    note?: string | null;
    fingerprint?: string | null;
  },
): Promise<{ status: "approved" | "changes"; fingerprint: string }> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  return call(q, "public.decide_agreement_approval($1, $2, $3, $4)", [
    input.agreement_id,
    input.approve,
    input.note ?? null,
    input.fingerprint ?? null,
  ]);
}

/** Takes back a request still waiting: the agreement is as if nobody had asked. */
export async function withdrawApprovalOn(
  q: Queryable,
  _reader: AgreementReader,
  agreementId: string,
): Promise<{ status: "approved" | "changes" | null }> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  return call(q, "public.withdraw_agreement_approval($1)", [agreementId]);
}

/** The reader's own place on an agreement they sign or approve. */
export interface MyPlace {
  recipient_id: string;
  role: "signer" | "approver";
  status: RecipientStatus;
  /** It's out and waiting on them now: their link is open. */
  turn: boolean;
  /** Their own signing page, once their link has opened. */
  link_path: string | null;
  /** Who signs before them and hasn't yet. */
  ahead: string[];
  /** Who signs after them, whose links open once they've signed. */
  after: string[];
  /** Who else's link is open with theirs, signing at the same time: empty until it's their turn. */
  alongside: string[];
}

/** The reader's place among an agreement's signers: the first row that's theirs by email, in signing order. */
export function myPlaceIn(
  a: Pick<AgreementDetail, "signing_order" | "recipients">,
  email: string,
  links: { recipient_id: string; link_path: string }[],
): MyPlace | null {
  const signers = a.recipients.filter((r) => r.role !== "cc");
  const mine = signers.find((r) => r.email.toLowerCase() === email.toLowerCase());
  if (!mine || mine.role === "cc") return null;
  const link = links.find((l) => l.recipient_id === mine.id)?.link_path ?? null;
  const unsigned = (r: (typeof signers)[number]) => r.status === "pending" || r.status === "sent" || r.status === "viewed";
  // Ahead and after only mean something in order: in any order, everyone signs at once.
  const inOrder = a.signing_order;
  // The database's rule (private.agreement_can_act), as signing itself applies it.
  const turn = mine.turn && link !== null;
  return {
    recipient_id: mine.id,
    role: mine.role,
    status: mine.status,
    turn,
    link_path: link,
    ahead: inOrder ? signers.filter((r) => r.id !== mine.id && r.signing_order < mine.signing_order && unsigned(r)).map((r) => r.name) : [],
    after: inOrder ? signers.filter((r) => r.id !== mine.id && r.signing_order > mine.signing_order && r.status === "pending").map((r) => r.name) : [],
    // Only while it's the reader's turn: before it, whoever is signing now is ahead of them, not alongside.
    alongside: turn ? signers.filter((r) => r.id !== mine.id && r.turn).map((r) => r.name) : [],
  };
}

/** One agreement with everything its page and the chat need, or null when the reader can't see it. */
export async function getAgreementOn(q: Queryable, reader: AgreementReader, id: string): Promise<AgreementDetail | null> {
  if (!UUID.test(id)) return null;
  const a = await row<
    Omit<AgreementDetail, "events" | "recipients" | "values" | "outbox" | "missing" | "usedVariables" | "fields" | "exclusions" | "canSend" | "me" | "approval" | "approvers">
  >(
    q,
    `select i.id, i.title, i.status, i.client_id, i.client_name, i.matter_id, i.matter_number, i.matter_title,
       i.owner_id, i.owner_name, i.value_cents, i.currency, i.expires_at, i.sent_at, i.completed_at, i.created_at,
       i.last_activity_at, a.content, a.variables, a.body_text, a.revision, md5(a.content::text) as body_version, a.signing_order, a.remind_every_days,
       a.email_subject, a.email_message, a.template_id, t.name as template_name, a.updated_at, a.deleted_at, a.content_hash,
       a.voided_at, a.void_reason, coalesce(nullif(vp.display_name, ''), vp.email) as voided_by_name
     from public.agreement_index i
     join public.agreements a on a.id = i.id
     left join public.agreement_templates t on t.id = a.template_id
     left join public.profiles vp on vp.id = a.voided_by
     where i.workspace_id = $1 and i.id = $2`,
    [reader.firm.id, id],
  );
  if (!a) return null;
  const sent = a.status !== "draft";
  const [recipients, events, values, outbox, myLinks, approval, approvers] = await Promise.all([
    rows<AgreementDetail["recipients"][number]>(
      q,
      `select r.id, r.name, r.email, r.role, r.status, r.signing_order, r.color, r.role_key, r.person_id, r.viewed_at, r.completed_at,
         r.decline_reason,
         r.id in (select private.agreement_in_app_recipients($1)) as in_app,
         r.id in (select private.agreement_coded_recipients($1)) as access_code,
         private.agreement_can_act(ag, r) as turn
       from public.agreement_recipients r join public.agreements ag on ag.id = r.agreement_id
       where r.agreement_id = $1 order by r.signing_order, r.created_at, r.id`,
      [id],
    ),
    rows<AgreementEvent>(
      q,
      `select id, kind, at, actor_label, recipient_id, ip, user_agent, details from public.agreement_events
       where agreement_id = $1 order by at, id`,
      [id],
    ),
    sent ? fieldValuesOn(q, id) : Promise.resolve([]),
    sent ? listOutboxOn(q, reader, { agreement_id: id, waiting_only: false, limit: 100 }) : Promise.resolve([]),
    // The reader's own links, however long the outbox: kept for them as they were made.
    sent
      ? rows<{ recipient_id: string; link_path: string }>(
          q,
          `select distinct on (o.recipient_id) o.recipient_id, o.link_path from public.agreement_outbox o
           join public.agreement_recipients r on r.id = o.recipient_id
           where o.agreement_id = $1 and o.kind = 'request' and o.link_path is not null and lower(r.email) = lower($2)
           order by o.recipient_id, o.created_at desc`,
          [id, reader.email],
        )
      : Promise.resolve([]),
    approvalStateOn(q, reader, id),
    sent || a.deleted_at ? Promise.resolve([]) : listApproversOn(q, reader, id),
  ]);
  return {
    ...a,
    recipients,
    events,
    values,
    outbox,
    me: myPlaceIn({ signing_order: a.signing_order, recipients }, reader.email, myLinks),
    missing: missingVariables(a.content, a.variables),
    usedVariables: variablesIn(a.content),
    fields: fieldsIn(a.content),
    exclusions: esignExclusions(a.title, agreementText(a.content, a.variables)),
    canSend: canSend(reader.role),
    approval,
    approvers,
  };
}

export interface CreateAgreementInput {
  /** Null for a blank one. */
  template_id: string | null;
  client_id: string;
  matter_id: string | null;
  title?: string;
  contact_person_id?: string;
}

/**
 * A draft from a template (or a blank page with lines to sign on), filed under the client (and matter): the record's
 * variables filled in, the client's contact signing as the client's party and the responsible lawyer as the firm's.
 * A walled or missing client, matter or contact is "not found", whichever it is.
 */
export async function createAgreementOn(q: Queryable, reader: AgreementReader, input: CreateAgreementInput): Promise<string> {
  const template = input.template_id
    ? await row<{ id: string | null; name: string; body: string; content: PMDoc | null; roles: AgreementTemplate["roles"] }>(
        q,
        "select id, name, body, content, roles from public.agreement_templates where id = $1 and (workspace_id is null or workspace_id = $2)",
        [input.template_id, reader.firm.id],
      )
    : { id: null, name: "Agreement", body: "", content: blankAgreement(), roles: BLANK_ROLES };
  if (!template) throw new AgreementNotFound("template");
  const client = await row<{ id: string; name: string; address: string | null; responsible_id: string | null }>(
    q,
    "select id, name, address, responsible_id from public.clients where workspace_id = $1 and id = $2 and deleted_at is null",
    [reader.firm.id, input.client_id],
  );
  if (!client) throw new AgreementNotFound("client");
  const matter = input.matter_id
    ? await row<{ id: string; number: string; name: string; lead_id: string | null }>(
        q,
        "select id, number, name, lead_id from public.matters where workspace_id = $1 and id = $2 and client_id = $3 and deleted_at is null",
        [reader.firm.id, input.matter_id, client.id],
      )
    : null;
  if (input.matter_id && !matter) throw new AgreementNotFound("matter");
  const contact = await row<{ id: string; name: string; email: string }>(
    q,
    `select id, trim(first_name || coalesce(' ' || last_name, '')) as name, email from public.people
     where workspace_id = $1 and client_id = $2 and deleted_at is null and email is not null
       and ($3::uuid is null or id = $3) order by created_at, id limit 1`,
    [reader.firm.id, client.id, input.contact_person_id ?? null],
  );
  if (input.contact_person_id && !contact) throw new AgreementNotFound("contact");
  // The lawyer who leads it: the matter's, else the client's; the reader only if they're a lawyer themselves.
  const lawyerId = matter?.lead_id ?? client.responsible_id ?? (canSend(reader.role) ? reader.id : null);
  const lawyer = await row<{ id: string; name: string; email: string | null }>(
    q,
    "select id, coalesce(nullif(display_name, ''), email) as name, email from public.profiles where id = $1",
    [lawyerId],
  );

  const variables = recordVariables({
    clientName: client.name,
    clientAddress: client.address,
    contactName: contact?.name,
    contactEmail: contact?.email,
    matterName: matter?.name,
    matterNumber: matter?.number,
    firmName: reader.firm.name,
    lawyerName: lawyer?.name,
    lawyerEmail: lawyer?.email,
    today: new Date(),
    timeZone: reader.firm.timezone,
  });
  // A firm template is the editor's document; a starter is markup.
  const content = template.content ?? markupToDoc(template.body);
  const title = input.title?.trim() || `${template.name} · ${matter?.name ?? client.name}`;
  const created = await row<{ id: string }>(
    q,
    `insert into public.agreements (workspace_id, client_id, matter_id, title, content, body_text, variables, template_id)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8) returning id`,
    [reader.firm.id, client.id, matter?.id ?? null, title, JSON.stringify(content), agreementText(content, variables), JSON.stringify(variables), template.id],
  );
  const agreementId = created!.id;

  // Each of the template's parties, in signing order, as far as the record names them.
  let order = 0;
  for (const role of template.roles) {
    order += 1;
    const who =
      role.key === "firm"
        ? lawyer?.email
          ? { name: lawyer.name, email: lawyer.email, person: null }
          : null
        : contact && (role.key === "client" || role.key === "party_a")
          ? { name: contact.name, email: contact.email, person: contact.id }
          : null;
    if (!who) continue;
    await q.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, person_id, name, email, role, role_key, signing_order, color)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [agreementId, reader.firm.id, who.person, who.name, who.email, role.kind ?? "signer", role.key, order, (order - 1) % 8],
    );
  }
  return agreementId;
}

/** Sets or clears a draft's variables, and rewrites its plain text to match. */
export async function setAgreementVariablesOn(
  q: Queryable,
  reader: AgreementReader,
  agreementId: string,
  values: VariableValues,
  expected: VariableValues = {},
): Promise<VariableValues> {
  const a = await row<{ content: PMDoc; variables: VariableValues }>(
    q,
    // Locked, so two people filling different values at once both land.
    "select content, variables from public.agreements where workspace_id = $1 and id = $2 and deleted_at is null for update",
    [reader.firm.id, agreementId],
  );
  if (!a) throw new AgreementNotFound();
  const other = Object.entries(expected).find(([k, v]) => (a.variables[k] ?? "").trim() !== v.trim());
  if (other) throw new AgreementInvalid(`${variableInfo(other[0]).label} has been changed since. It was left as it is now${Object.keys(values).length > 1 ? ", and nothing else was changed" : ""}.`);
  const next: VariableValues = { ...a.variables };
  for (const [k, v] of Object.entries(values)) {
    if (v.trim()) next[k] = v.trim();
    else delete next[k];
  }
  await q.query("update public.agreements set variables = $3::jsonb, body_text = $4 where workspace_id = $1 and id = $2", [
    reader.firm.id,
    agreementId,
    JSON.stringify(next),
    agreementText(a.content, next),
  ]);
  return next;
}

export async function renameAgreementOn(q: Queryable, reader: AgreementReader, agreementId: string, title: string): Promise<void> {
  const r = await q.query("update public.agreements set title = $3 where workspace_id = $1 and id = $2 and deleted_at is null", [
    reader.firm.id,
    agreementId,
    title,
  ]);
  if (r.affectedRows === 0) throw new AgreementNotFound();
}

export interface NewRecipient {
  name: string;
  email: string;
  role: RecipientRole;
  role_key: string | null;
  person_id: string | null;
}

/**
 * Adds a recipient after the last one, in the next colour. A signer always signs as someone: with no party named, they
 * get one of their own, or no field could ever be theirs.
 */
export async function addRecipientOn(q: Queryable, reader: AgreementReader, agreementId: string, r: NewRecipient): Promise<{ recipient_id: string; party: string | null }> {
  const a = await row<{ next: number; n: number; taken: string[] }>(
    q,
    `select coalesce(max(r.signing_order), 0) + 1 as next, count(r.id)::int as n,
       coalesce(array_agg(r.role_key) filter (where r.role = 'signer' and r.role_key is not null), '{}') as taken
     from public.agreements a left join public.agreement_recipients r on r.agreement_id = a.id
     where a.workspace_id = $1 and a.id = $2 and a.deleted_at is null group by a.id`,
    [reader.firm.id, agreementId],
  );
  if (!a) throw new AgreementNotFound();
  const party = r.role_key ?? (r.role === "signer" ? ownParty(a.taken) : null);
  const created = await row<{ id: string }>(
    q,
    `insert into public.agreement_recipients (agreement_id, workspace_id, person_id, name, email, role, role_key, signing_order, color)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [agreementId, reader.firm.id, r.person_id, r.name.trim(), r.email.trim(), r.role, party, a.next, a.n % 8],
  );
  return { recipient_id: created!.id, party };
}

/** Signing order on (one after another) or off (all at once), for a draft. */
export async function setSigningOrderOn(q: Queryable, reader: AgreementReader, agreementId: string, on: boolean): Promise<void> {
  await draftBodyFor(q, reader, agreementId);
  await q.query("update public.agreements set signing_order = $3 where workspace_id = $1 and id = $2", [reader.firm.id, agreementId, on]);
}

/** Moves a draft's recipient to a place in the order (1 is first); the others close up around it. */
export async function moveRecipientOn(q: Queryable, reader: AgreementReader, agreementId: string, recipientId: string, position: number): Promise<void> {
  await draftBodyFor(q, reader, agreementId);
  const all = await rows<{ id: string }>(
    q,
    "select id from public.agreement_recipients where workspace_id = $1 and agreement_id = $2 order by signing_order, created_at, id",
    [reader.firm.id, agreementId],
  );
  const from = all.findIndex((r) => r.id === recipientId);
  if (from < 0) throw new AgreementNotFound("recipient");
  const order = all.map((r) => r.id);
  order.splice(from, 1);
  order.splice(Math.min(position, order.length + 1) - 1, 0, recipientId);
  await q.query(
    `update public.agreement_recipients r set signing_order = o.n
       from unnest($3::uuid[]) with ordinality as o(id, n)
      where r.workspace_id = $1 and r.agreement_id = $2 and r.id = o.id and r.signing_order <> o.n`,
    [reader.firm.id, agreementId, order],
  );
}

export async function removeRecipientOn(q: Queryable, reader: AgreementReader, agreementId: string, recipientId: string): Promise<void> {
  const r = await q.query("delete from public.agreement_recipients where workspace_id = $1 and agreement_id = $2 and id = $3", [
    reader.firm.id,
    agreementId,
    recipientId,
  ]);
  if (r.affectedRows === 0) throw new AgreementNotFound("recipient");
}

export async function deleteAgreementOn(q: Queryable, reader: AgreementReader, agreementId: string): Promise<void> {
  const r = await q.query(
    "update public.agreements set deleted_at = now() where workspace_id = $1 and id = $2 and deleted_at is null",
    [reader.firm.id, agreementId],
  );
  if (r.affectedRows === 0) throw new AgreementNotFound();
}

export async function restoreAgreementOn(q: Queryable, reader: AgreementReader, agreementId: string): Promise<void> {
  const r = await q.query(
    "update public.agreements set deleted_at = null where workspace_id = $1 and id = $2 and deleted_at is not null",
    [reader.firm.id, agreementId],
  );
  if (r.affectedRows === 0) throw new AgreementNotFound();
}

/** A save of a draft's text that names a version someone else has changed since. */
export class AgreementStale extends Error {
  constructor() {
    super("This agreement's text changed since you opened it.");
  }
}

/** A change the agreement can't take, in words the caller can show. */
export class AgreementInvalid extends Error {}

/** The database's own refusal for a sent agreement, raised before it's asked, so every path words it the same. */
const notDraft = () => Object.assign(new Error("agreement is not a draft"), { hint: "agreement_not_draft" });

/** A draft's text and values, locked for the change about to be written. */
export async function draftBodyFor(q: Queryable, reader: AgreementReader, agreementId: string) {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  const a = await row<{ status: string; content: PMDoc; variables: VariableValues; version: string }>(
    q,
    `select status, content, variables, md5(content::text) as version
       from public.agreements where workspace_id = $1 and id = $2 and deleted_at is null for update`,
    [reader.firm.id, agreementId],
  );
  if (!a) throw new AgreementNotFound();
  if (a.status !== "draft") throw notDraft();
  return a;
}

export async function writeBody(q: Queryable, reader: AgreementReader, agreementId: string, doc: unknown, variables: VariableValues) {
  const checked = checkAgreementBody(doc);
  if (!checked.ok) throw new AgreementInvalid(checked.reason);
  const saved = await row<{ version: string }>(
    q,
    `update public.agreements set content = $3::jsonb, body_text = $4
      where workspace_id = $1 and id = $2 returning md5(content::text) as version`,
    [reader.firm.id, agreementId, JSON.stringify(checked.doc), agreementText(checked.doc, variables)],
  );
  if (!saved) throw new AgreementNotFound();
  return { version: saved.version, fields: fieldsIn(checked.doc).length };
}

/** The editor's save: the whole text, refused as stale if it changed since the version the editor names. */
export async function saveAgreementBodyOn(q: Queryable, reader: AgreementReader, agreementId: string, content: unknown, base: string) {
  const a = await draftBodyFor(q, reader, agreementId);
  if (a.version !== base) throw new AgreementStale();
  return writeBody(q, reader, agreementId, content, a.variables);
}

/** The chat's draft: the whole text from markup, as templates are written. */
export async function writeAgreementBodyOn(q: Queryable, reader: AgreementReader, agreementId: string, markup: string) {
  const a = await draftBodyFor(q, reader, agreementId);
  return writeBody(q, reader, agreementId, markupToDoc(markup), a.variables);
}

/** A passage added after the block that says `after`, or at the end. */
export async function addAgreementTextOn(q: Queryable, reader: AgreementReader, agreementId: string, markup: string, after?: string) {
  const a = await draftBodyFor(q, reader, agreementId);
  const next = insertMarkup(a.content, markup, after);
  if (!next.found) throw new AgreementInvalid(`No paragraph or heading says “${after}”.`);
  return writeBody(q, reader, agreementId, next.doc, a.variables);
}

/** Words of the text replaced where one run holds them once, or taken out. */
export async function replaceAgreementTextOn(q: Queryable, reader: AgreementReader, agreementId: string, find: string, replace: string) {
  const a = await draftBodyFor(q, reader, agreementId);
  const next = replaceInBody(a.content, find, replace);
  if (!next) {
    const times = timesInBody(a.content, find);
    throw new AgreementInvalid(times > 1 ? `The text says “${find.slice(0, 120)}” ${times} times. Use more of the sentence, so it's there once.` : `No sentence of the text says “${find.slice(0, 120)}”. Words a variable fills in are changed in the variable.`);
  }
  return writeBody(q, reader, agreementId, next, a.variables);
}

/** The one section someone named, or why there isn't one. */
function sectionCalled(doc: PMDoc, name: string, values: VariableValues): Section {
  const [found, ...others] = sectionsNamed(doc, name, values);
  const listed = (sections: Section[]) => sections.map((s) => `“${s.title}”`).join(", ");
  if (!found) {
    // A heading that only says the name isn't taken for it: moving or removing the wrong section is worse than asking.
    const like = sectionsLike(doc, name, values);
    const all = sectionsOf(doc, values);
    throw new AgreementInvalid(`No section is called “${name}”. ${like.length > 0 ? `Closest: ${listed(like)}.` : all.length > 0 ? `Its sections: ${listed(all)}.` : "The text has no headings."}`);
  }
  if (others.length > 0) throw new AgreementInvalid(`More than one section is called “${name}”: ${listed([found, ...others])}. Use its number, or rename one first.`);
  return found;
}

/** A section moved before or after another, as dragging it on the page does: renumbered, with what to check. */
export async function moveSectionOn(
  q: Queryable,
  reader: AgreementReader,
  agreementId: string,
  move: { section: string; before?: string; after?: string },
) {
  const a = await draftBodyFor(q, reader, agreementId);
  const section = sectionCalled(a.content, move.section, a.variables);
  const other = sectionCalled(a.content, (move.before ?? move.after)!, a.variables);
  const spot = move.before !== undefined ? other.from : other.to;
  if (spot === section.from || spot === section.to) throw new AgreementInvalid(`“${section.title}” is already there.`);
  const plan = planMove(a.content, { from: section.from, to: section.to, section }, spot);
  if (!plan) throw new AgreementInvalid(`“${section.title}” can't go there: a section goes between sections of its own size, never inside a smaller one or itself, and stays on its side of the signatures.`);
  const saved = await writeBody(q, reader, agreementId, rearrange(a.content, plan), a.variables);
  return { ...saved, section: section.title, renumbered: plan.edits.length, check: plan.mentions, uncounted: plan.uncounted };
}

export async function removeSectionOn(q: Queryable, reader: AgreementReader, agreementId: string, name: string) {
  const a = await draftBodyFor(q, reader, agreementId);
  const section = sectionCalled(a.content, name, a.variables);
  const plan = planRemove(a.content, { from: section.from, to: section.to, section });
  const saved = await writeBody(q, reader, agreementId, rearrange(a.content, plan), a.variables);
  return { ...saved, section: section.title, renumbered: plan.edits.length, check: plan.mentions, uncounted: plan.uncounted };
}

/** A field on its own line for a party, after the block that says `after`, or at the end. */
export async function addAgreementFieldOn(
  q: Queryable,
  reader: AgreementReader,
  agreementId: string,
  field: { kind: FieldKind; party: string; label?: string; required?: boolean; after?: string; choices?: string[] },
) {
  const a = await draftBodyFor(q, reader, agreementId);
  const next = insertField(
    a.content,
    { kind: field.kind, role: field.party, label: field.label ?? null, required: field.required, choices: field.choices ?? null },
    field.after,
  );
  if (!next.found) throw new AgreementInvalid(`No paragraph or heading says “${field.after}”.`);
  return writeBody(q, reader, agreementId, next.doc, a.variables);
}

export interface FieldValue {
  field_id: string;
  recipient_id: string;
  kind: FieldKind;
  value: string | null;
  method: SignatureMethod | null;
  image: string | null;
  /** A typed signature's hand; null for one made before there was a choice (script). */
  style: SignatureStyle | null;
  at: string;
}

async function fieldValuesOn(q: Queryable, agreementId: string): Promise<FieldValue[]> {
  return rows<FieldValue>(
    q,
    "select field_id, recipient_id, kind, value, method, image, style, at from public.agreement_field_values where agreement_id = $1",
    [agreementId],
  );
}

export interface SendInput {
  agreement_id: string;
  subject?: string;
  message?: string;
  expires_in_days: number;
  remind_every_days: number | null;
  /** The lawyer sending it signs first: the others' links open once they have. */
  sign_first?: boolean;
  /** Asked of the client once everyone has signed; none for nothing, whatever an earlier sending asked for. */
  retainer?: { amount_cents: number; due_in_days: number } | null;
}

export interface SendResult {
  status: AgreementStatus;
  /** How many signing links opened: everyone's, or the first in order's. */
  opened: number;
  hash: string;
  expires_at: string;
  /** With sign_first, the lawyer's own signing page ('/sign/<token>'). */
  sign_path?: string;
}

/**
 * Sends a ready draft for signature. The database freezes the text, opens the signing links and fills the outbox;
 * it refuses a non-lawyer, a sent agreement, and a draft that isn't ready (saying what isn't).
 */
export async function sendAgreementOn(q: Queryable, reader: AgreementReader, input: SendInput): Promise<SendResult> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  // Nobody signs a blank page, one with a blank Spector left in its text, or a fee table with something left to fill in. Everything else that can stop it, the database says.
  // Held until it's sent, so what goes out is what was read here.
  const draft = await row<{ content: PMDoc; variables: VariableValues }>(
    q,
    "select content, variables from public.agreements where id = $1 and workspace_id = $2 and deleted_at is null and status = 'draft' for update",
    [input.agreement_id, reader.firm.id],
  );
  const blank = draft && blanksLeft(draft.content)[0];
  const unready = draft ? (hasWords(draft.content) ? (blank ? blankProblem(blank) : feeTableGaps(draft.content, draft.variables)[0]) : NO_WORDS) : undefined;
  if (unready) throw Object.assign(new Error(unready), { hint: "agreement_not_ready" });
  // A lawyer's alone: anyone else is refused below, in the words for it.
  if (draft && canSend(reader.role)) await setAgreementRetainerOn(q, input.agreement_id, input.retainer ?? null);
  return call<SendResult>(q, "public.send_agreement($1, $2, $3, $4, $5, $6)", [
    input.agreement_id,
    input.subject ?? null,
    input.message ?? null,
    input.expires_in_days,
    input.remind_every_days,
    input.sign_first ?? false,
  ]);
}

export interface MySigningLink {
  /** '/sign/<token>': the member's own signing page. */
  link_path: string;
  recipient_id: string;
  role: "signer" | "approver";
}

/**
 * The signed-in member's own signing page for an agreement they sign, when it's their turn. The database refuses,
 * saying why, when they aren't on it, it isn't their turn (naming who's first), they've signed, or it isn't open.
 */
export async function mySigningLinkOn(q: Queryable, _reader: AgreementReader, agreementId: string): Promise<MySigningLink> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  return call<MySigningLink>(q, "public.agreement_sign_in_app($1)", [agreementId]);
}

export type OutboxKind = "request" | "reminder" | "completed" | "declined" | "voided" | "reassigned";

export interface OutboxMessage {
  id: string;
  agreement_id: string;
  agreement_title: string;
  client_name: string;
  recipient_id: string | null;
  kind: OutboxKind;
  to_name: string;
  to_email: string;
  subject: string;
  body: string;
  /** '/sign/<token>': the app's address goes in front. Only for a message with a link. */
  link_path: string | null;
  created_at: string;
  handled_at: string | null;
  handled_how: "copied" | "mailed" | "marked" | "in_app" | null;
  handled_by_name: string | null;
}

/** The messages the firm passes on (there's no email service): waiting ones, or all, newest first. */
export async function listOutboxOn(
  q: Queryable,
  reader: AgreementReader,
  query: { agreement_id?: string; waiting_only: boolean; limit: number },
): Promise<OutboxMessage[]> {
  if (query.agreement_id && !UUID.test(query.agreement_id)) return [];
  return rows<OutboxMessage>(
    q,
    `select o.id, o.agreement_id, a.title as agreement_title, c.name as client_name, o.recipient_id, o.kind,
       o.to_name, o.to_email, o.subject, o.body,
       -- A colleague's own link to sign in Spector is theirs alone: nobody else is shown it.
       case when o.handled_how = 'in_app' and o.handled_by is distinct from auth.uid() then null else o.link_path end as link_path,
       o.created_at, o.handled_at, o.handled_how,
       coalesce(nullif(p.display_name, ''), p.email) as handled_by_name
     from public.agreement_outbox o
     join public.agreements a on a.id = o.agreement_id and a.workspace_id = o.workspace_id and a.deleted_at is null
     join public.clients c on c.id = a.client_id
     left join public.profiles p on p.id = o.handled_by
     where o.workspace_id = $1 and ($2::uuid is null or o.agreement_id = $2) and (not $3 or o.handled_at is null)
     order by o.created_at desc, o.id limit $4`,
    [reader.firm.id, query.agreement_id ?? null, query.waiting_only, query.limit],
  );
}

/** How many messages the reader can see are still to be sent on: the outbox's count on the home. */
export async function waitingInOutboxOn(q: Queryable, reader: AgreementReader): Promise<number> {
  const r = await row<{ n: number }>(
    q,
    `select count(*)::int as n from public.agreement_outbox o
     join public.agreements a on a.id = o.agreement_id and a.workspace_id = o.workspace_id and a.deleted_at is null
     where o.workspace_id = $1 and o.handled_at is null`,
    [reader.firm.id],
  );
  return r?.n ?? 0;
}

/** Says how a message went on: its link copied, opened in a mail app, or marked sent by hand. */
export async function markOutboxHandledOn(q: Queryable, _reader: AgreementReader, messageId: string, how: "copied" | "mailed" | "marked") {
  if (!UUID.test(messageId)) throw new AgreementNotFound("message");
  await q.query("select public.agreement_outbox_handled($1, $2)", [messageId, how]);
}

/** Reminds whoever the agreement is waiting on, now: a reminder for each in the outbox, carrying their link. */
export async function remindAgreementOn(q: Queryable, _reader: AgreementReader, agreementId: string): Promise<{ reminded: number }> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  return { reminded: await call<number>(q, "public.remind_agreement($1)", [agreementId]) };
}

/** Withdraws an agreement out for signature, saying why: its links stop signing, and whoever had one is told. */
export async function voidAgreementOn(q: Queryable, _reader: AgreementReader, agreementId: string, reason: string): Promise<void> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  await q.query("select public.void_agreement($1, $2)", [agreementId, reason]);
}

/** What became of a changed recipient's link: sent now, kept (the same person), when their turn comes, or none (a CC). */
export type ChangedLink = "new" | "kept" | "later" | "none";
export interface ChangedRecipient {
  recipient_id: string;
  link: ChangedLink;
  /** Someone at the firm: they sign in Spector, so there's no link to pass on. */
  in_app: boolean;
}

/**
 * Puts someone else in a recipient's place on an agreement out for signature, signatures already given kept: the
 * old link stops working and the new person gets their own (public.change_agreement_recipient says how).
 */
export async function changeRecipientOn(
  q: Queryable,
  _reader: AgreementReader,
  input: { agreement_id: string; recipient_id: string; name: string; email: string; person_id: string | null; reason: string | null },
): Promise<ChangedRecipient> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  if (!UUID.test(input.recipient_id)) throw new AgreementNotFound("recipient");
  return call<ChangedRecipient>(q, "public.change_agreement_recipient($1, $2, $3, $4, $5, $6)", [
    input.agreement_id,
    input.recipient_id,
    input.name,
    input.email,
    input.person_id,
    input.reason,
  ]);
}

/** A sitting to sign in person: the page to open on this device, and when it stops opening. */
export interface InPersonSitting {
  path: string;
  expires_at: string;
  recipient_id: string;
}

/**
 * Opens an agreement on this device for a client signing in person: a link of its own for two hours, for the one
 * whose turn it is (public.agreement_start_in_person says who can't).
 */
export async function startInPersonOn(
  q: Queryable,
  _reader: AgreementReader,
  input: { agreement_id: string; recipient_id: string },
): Promise<InPersonSitting> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  if (!UUID.test(input.recipient_id)) throw new AgreementNotFound("recipient");
  return call<InPersonSitting>(q, "public.agreement_start_in_person($1, $2)", [input.agreement_id, input.recipient_id]);
}

/** Sets, changes or (with null) removes a recipient's access code; the code is never read back. */
export async function setAccessCodeOn(
  q: Queryable,
  _reader: AgreementReader,
  input: { agreement_id: string; recipient_id: string; code: string | null },
): Promise<{ recipient_id: string; access_code: boolean }> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  if (!UUID.test(input.recipient_id)) throw new AgreementNotFound("recipient");
  return call(q, "public.set_agreement_access_code($1, $2, $3)", [input.agreement_id, input.recipient_id, input.code]);
}

/** Takes an agreement back to a draft: what was signed is cleared and every link stops working. */
export async function revertAgreementOn(q: Queryable, _reader: AgreementReader, agreementId: string): Promise<void> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  await q.query("select public.revert_agreement($1)", [agreementId]);
}

/**
 * What a page load does before it reads, with no scheduler to do it: agreements past their date expire, and due
 * reminders go in the outbox. Run in its own transaction (`sweepAgreements` in run.ts), so a failure or a held lock
 * never touches the page's own reads.
 */
export async function sweepAgreementsOn(q: Queryable): Promise<{ expired: number; reminded: number }> {
  return call<{ expired: number; reminded: number }>(q, "public.agreement_sweep()");
}

/**
 * A new draft from any agreement the reader can see, sent or not: its text, values and recipients (none of them
 * signed), filed under the same client and matter. The way to change a completed agreement.
 */
export async function duplicateAgreementOn(q: Queryable, reader: AgreementReader, agreementId: string, title?: string): Promise<string> {
  if (!UUID.test(agreementId)) throw new AgreementNotFound();
  const copy = await row<{ id: string }>(
    q,
    `insert into public.agreements (workspace_id, client_id, matter_id, title, content, body_text, variables, template_id,
       value_cents, currency, signing_order, remind_every_days, email_subject, email_message)
     select a.workspace_id, a.client_id, a.matter_id, left(coalesce(nullif(btrim($3), ''), 'Copy of ' || a.title), 200),
       a.content, a.body_text, a.variables, a.template_id, a.value_cents, a.currency, a.signing_order, a.remind_every_days,
       a.email_subject, a.email_message
     from public.agreements a where a.workspace_id = $1 and a.id = $2 and a.deleted_at is null
     returning id`,
    [reader.firm.id, agreementId, title ?? null],
  );
  if (!copy) throw new AgreementNotFound();
  await q.query(
    `insert into public.agreement_recipients (agreement_id, workspace_id, person_id, name, email, role, role_key, signing_order, color)
     select $1, r.workspace_id, r.person_id, r.name, r.email, r.role, r.role_key, r.signing_order, r.color
     from public.agreement_recipients r where r.agreement_id = $2 order by r.signing_order, r.created_at`,
    [copy.id, agreementId],
  );
  return copy.id;
}

/** What the signed copy draws of an agreement: enough for the copy made from a link, which has no member to read as. */
export interface CopyAgreement
  extends Pick<
    AgreementDetail,
    | "id"
    | "title"
    | "status"
    | "client_name"
    | "matter_number"
    | "matter_title"
    | "sent_at"
    | "completed_at"
    | "voided_at"
    | "voided_by_name"
    | "content_hash"
    | "values"
    | "events"
  > {
  recipients: (Pick<
    AgreementDetail["recipients"][number],
    "id" | "name" | "role" | "role_key" | "status" | "color" | "viewed_at" | "completed_at" | "decline_reason"
  > & { email?: string })[];
}

export interface CopyData {
  agreement: CopyAgreement;
  /** The text and values as they were sent: what was signed, whatever the agreement holds now. */
  sent: { content: PMDoc; variables: VariableValues };
  firm: string;
  /** For someone outside the firm: who signed and when, without how the firm handled it. */
  outside: boolean;
}

export interface SignedCopy extends CopyData {
  agreement: AgreementDetail;
}

/** An agreement as it went out, with everything its certificate shows; null when it hasn't been sent or can't be seen. */
export async function signedCopyOn(q: Queryable, reader: AgreementReader, id: string): Promise<SignedCopy | null> {
  const agreement = await getAgreementOn(q, reader, id);
  if (!agreement || agreement.status === "draft") return null;
  const sent = await row<{ sent_content: SignedCopy["sent"] | null }>(q, "select sent_content from public.agreements where id = $1", [id]);
  if (!sent?.sent_content) return null;
  return { agreement, sent: sent.sent_content, firm: reader.firm.name, outside: false };
}

/**
 * A completed agreement's signed copy for someone outside the firm, as their signing link would show it
 * (agreement_for_signing): its signers, and an approver on the other side. The firm's own approver, whoever else was
 * copied in, the matter, and the trail (every void, change and reminder, with its reasons) stay the firm's.
 */
export async function outsideCopyOn(q: Queryable, reader: AgreementReader, id: string): Promise<SignedCopy | null> {
  const copy = await signedCopyOn(q, reader, id);
  if (copy?.agreement.status !== "completed") return null;
  const firm = await rows<{ email: string }>(
    q,
    `select lower(p.email) as email from public.workspace_members m join public.profiles p on p.id = m.user_id
      where m.workspace_id = $1 and p.email is not null`,
    [reader.firm.id],
  );
  const inFirm = new Set(firm.map((m) => m.email));
  const a = copy.agreement;
  const recipients = a.recipients.filter((r) => r.role === "signer" || (r.role === "approver" && !inFirm.has(r.email.toLowerCase())));
  const named = new Set(recipients.map((r) => r.id));
  return {
    ...copy,
    outside: true,
    agreement: {
      ...a,
      matter_id: null,
      matter_number: null,
      matter_title: null,
      recipients,
      values: a.values.filter((v) => named.has(v.recipient_id)),
      // The fingerprint of the text as sent is read from the last of these; nothing else of the trail goes.
      events: a.events.filter((e) => e.kind === "completed").slice(-1),
      outbox: [],
      approvers: [],
    },
  };
}
