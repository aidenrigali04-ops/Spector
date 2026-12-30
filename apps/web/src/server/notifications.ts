import "server-only";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { agreementsHref } from "@spector/core/agreements";
import type { UnaskedWhy } from "@/lib/agreement-retainers";
import { INTEGRATIONS } from "@/components/integrations/integrations";
import { closingHref, type CheckKind } from "@/lib/closing";
import { toolPath } from "@/lib/integrations/return";
import { HOME_PATH } from "@/lib/site-routing";
import { firmMembers } from "@/server/crm/members";
import { hasShareLevel } from "@/server/crm/view-only";
import { asViewer, rows } from "@/server/sql";

/*
 * The signed-in person's notices in this firm, as the rail's Notifications shows them (Slice 7, Task 41).
 * Row-level security keeps each to its recipient and to records they can still see. The rows one change
 * made (same kind, same person, same moment: a bulk change) read as one notice, its group; tasks group
 * whatever records they're on, so one change that hands out tasks is one notice. A deadline's reminder (M2,
 * Slice 3) groups by its deadline: the job reminds about many at one moment, and each is its own notice. An
 * invitation and a guest's answer (Slice 4a) group by their event the same way. How an agreement ended (Agreements,
 * slice 20) comes from whoever signed last or declined, a client most often, or from no one when it expired. A
 * mention in a document's comment (M4, Slice 4b) is its own notice, by the comment, and opens the document there. What
 * a client sent for something they were asked for (client portal, Slice 4) is one by the request, from the client. So is
 * someone asking for access to a matter, and the answer (firm setup, Slice 4b): a declined one has no record, and no one
 * behind it. A package's approval is one by the package, and a check on a matter's closing names the check. A matter shared
 * with them, or a client's, is one by the share, and a cover by the cover: it names whom it's for or who covers, and no
 * matter. A disputed payment (M5, Slice 4d) is one by the dispute when it opens and one when the bank decides, from no
 * one. A matter's fee budget (Slice 5c) is one at 80% and one when it is all used, from no one. So is a retainer that an
 * agreement was to ask for and couldn't (Agreements, Slice 29), and a connected tool whose changes have stopped coming in.
 * An answer to an invitation to the firm goes to whoever sent it.
 */

export type OutcomeKind = "agreement_signed" | "agreement_declined" | "agreement_expired";
export type NoticeKind = "mention" | "assigned" | "team" | "task" | "activity" | "stage" | "deadline" | "deadline_review" | "invite" | "rsvp" | "sign" | "approval" | "conflicts" | "comment" | "request" | "request_answer" | "bar_check" | "client_reply" | "inquiry" | "access_request" | "access_answer" | "release" | "closing_check" | "share" | "cover" | "dispute" | "budget" | "retainer_unasked" | "tool_stopped" | "invite_joined" | "invite_declined" | OutcomeKind;
export type NoticeObject = "client" | "person" | "matter";

/** A notice's group: what marking it and paging past it name, instead of every row it stands for. */
export interface NoticeKey {
  kind: NoticeKind;
  /**
   * The kind of record; the event's id for a deadline's reminder, an invitation or an answer; the comment's for a
   * mention in a document's comment; the request's for what a client sent, or for access; the inquiry's for a form sent;
   * the package's for its approval; the share's; the cover's; the dispute's; null for tasks.
   */
  object: NoticeObject | string | null;
  actor: string | null;
  at: string;
}

export interface Notice {
  key: NoticeKey;
  kind: NoticeKind;
  /** How many records it's about: more than one for a bulk change. */
  count: number;
  object: NoticeObject | null;
  recordId: string | null;
  /** The record's name now; null for a bulk change. */
  recordName: string | null;
  /** Who did it, by the name they have now. */
  actorName: string;
  /** The note, call or meeting, by its first line. */
  activity: { kind: "note" | "call" | "meeting"; excerpt: string } | null;
  task: { title: string } | null;
  /**
   * A deadline's reminder: the deadline by its title now, and how many days were left when it was sent. Also a
   * disagreement over its date (Slice 7a). `unconfirmed` while a critical deadline waits for its second check.
   */
  deadline: { title: string; daysLeft: number; unconfirmed: boolean } | null;
  /**
   * An invitation, or a guest's answer (M2, Slice 4a): the event by its title now, the answer, and their note now. An
   * answer to one occurrence of a series (Slice 4b) names it by its key, the occurrence's original start, and its day
   * on the firm's clock.
   */
  event: { title: string; answer: "yes" | "no" | "maybe" | null; note: string | null; occurrence: string | null; day: string | null } | null;
  /** The stage a followed matter moved to, as it was named then. */
  stage: string | null;
  /**
   * The agreement it's their turn to sign or approve, who signed or approved just before them, when someone did,
   * and which of the two that was.
   */
  agreement: { title: string; role: "signer" | "approver"; after: string | null; afterApproved: boolean } | null;
  /** An approval to send: the agreement, and whether they're asked to approve it or someone decided on it. */
  approval: { title: string; outcome: "asked" | "approved" | "changes" } | null;
  /**
   * How an agreement ended: who signed last or declined (nobody, when it expired), whether they approve it rather than
   * sign it, and the reason they gave for declining.
   */
  ending: { title: string; by: string | null; approver: boolean; reason: string | null } | null;
  /**
   * A request that came through the person's published page, by who sent it, or a student's answer to their invitation:
   * how it stands now, and the time picked.
   */
  request: { from: string; kind: "consultation" | "interview"; status: "new" | "accepted" | "declined" | "done"; time: string | null } | null;
  /** What Spector's staff found when they checked a bar admission: its state, and their note when it didn't match. */
  bar: { state: string; verified: boolean; note: string | null } | null;
  /** A mention in a document's comment: the document by its title now, and the comment's first line. */
  comment: { document: string; excerpt: string } | null;
  /**
   * What a client did about something they were asked for in the portal, by the name the firm has for them: what it was,
   * whether files or an answer were wanted, and their own words, if any.
   */
  reply: { from: string; what: string; wants: "file" | "answer"; kind: "files" | "answer" | "none" | "help"; words: string | null } | null;
  /**
   * Someone sent the firm's intake form, by the name they gave, or answered one the firm `sent` them: what they wrote, and
   * the consultation they booked since, while it's on.
   */
  inquiry: { from: string; sent: boolean; about: string; booked: { at: string; timeZone: string } | null } | null;
  /** Someone asking for access to a matter, with why, or the answer to the reader's own request, with why they'd asked and the last day of what they were given. */
  access: { answer: "approved" | "declined" | null; why: string | null; until: string | null; /** They could view the matter, and asked to work on it. */ toWork?: boolean; /** Approved to view it. */ toView?: boolean } | null;
  /** A package that needs approval before it leaves the firm, or the answer, with what whoever asked or decided wrote. */
  release: { title: string; outcome: "asked" | "approved" | "changes"; note: string | null } | null;
  /** The check on a matter's closing they were given. */
  closing: { check: CheckKind } | null;
  /** A share of a matter, or of a client's matters, and its last day on the firm's clock: null when it lasts until it's ended. */
  share: { until: string | null; toView?: boolean; /** One they had, to work on or to view, was changed to this. */ changed?: boolean } | null;
  /**
   * A cover, of a colleague by the reader or of the reader by a colleague: that colleague's name, or null when the cover
   * is from them; its first day, when it hadn't started yet, and its last, on the firm's clock; and what they were told
   * with it.
   */
  cover: { covering: boolean; colleague: string | null; from: string | null; until: string | null; note: string | null } | null;
  /**
   * A payment a client's bank took back to look into, and what it decided: the invoice, how much, and the last day to
   * answer. The invoice's fields are null when the reader can't see billing any more.
   */
  dispute: { state: "opened" | "won" | "lost"; invoice: string | null; cents: number | null; respondBy: string | null } | null;
  /** How much of a matter's fee budget is used: from 80%, or all of it. */
  budget: { mark: 80 | 100 } | null;
  /** Why the client wasn't asked for the retainer set up with their agreement. */
  unasked?: UnaskedWhy;
  /** Who joined the firm, or declined to: their name, or only the email they were invited by. */
  invitee?: string;
  /** The connected tool whose changes have stopped coming in. */
  tool?: { id: string; name: string };
  /** When it happened, exactly. */
  at: string;
  read: boolean;
  href: string;
}

/** Notices a panel shows at once; older ones come a page at a time. */
export const NOTICE_PAGE = 30;
/** How far back the panel and its count look. Older notices are left for the retention job (OPEN-ITEMS). */
const WINDOW = "interval '90 days'";
const EXCERPT = 140;

export const NoticeKeySchema = z.object({
  // Any kind: it's only compared, and one this server doesn't know is marked read like the rest.
  kind: z.custom<NoticeKind>((kind) => typeof kind === "string" && /^[a-z_]{1,40}$/.test(kind)),
  object: z.union([z.enum(["client", "person", "matter"]), z.uuid()]).nullable(),
  actor: z.uuid().nullable(),
  at: z.iso.datetime({ offset: true }),
});

/** The cursor for the page after a notice, as the route hands it out. */
export function cursorOf(key: NoticeKey): string {
  return Buffer.from(JSON.stringify(key)).toString("base64url");
}

/** The notice a cursor names, or null when it isn't one of ours. */
export function keyOfCursor(cursor: string): NoticeKey | null {
  try {
    const parsed = NoticeKeySchema.safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/*
 * The group a row belongs to, and the panel's order: newest first, then by kind, record kind and person, so
 * that groups made at one moment have an order too. Every row of a group shares these, so a row comes after a
 * group exactly when its group does. A client's reply, an inquiry, a request for access, a package, a share and a cover
 * are read out of the whole row: until 20261224012760, 20261228000140, 20261228000910, 20261228001010 and
 * 20261228001018 are applied, `notifications` has no column for them, and no such row. Nor a dispute, until Slice 4d's.
 */
const GROUP_OBJECT = "(case when n.kind = 'task' then null when n.kind in ('deadline', 'deadline_review', 'invite', 'rsvp') then n.event_id::text when n.kind = 'comment' then n.document_comment_id::text when n.kind in ('request', 'request_answer') then n.request_id::text when n.kind = 'bar_check' then n.admission_id::text when n.kind = 'client_reply' then to_jsonb(n) ->> 'portal_request_id' when n.kind = 'inquiry' then to_jsonb(n) ->> 'inquiry_id' when n.kind in ('access_request', 'access_answer') then to_jsonb(n) ->> 'access_request_id' when n.kind = 'release' then to_jsonb(n) ->> 'release_id' when n.kind = 'share' then to_jsonb(n) ->> 'access_grant_id' when n.kind = 'cover' then to_jsonb(n) ->> 'cover_id' when n.kind = 'dispute' then to_jsonb(n) ->> 'dispute_id' else n.object end)";
const ORDER = `n.created_at desc, n.kind, coalesce(${GROUP_OBJECT}, ''), coalesce(n.actor_id::text, '')`;

/** Rows in the window, of groups after the one whose key is at $p…$p+3 (all four null: from the start). */
function afterSql(p: number): string {
  return `n.created_at > now() - ${WINDOW} and ($${p}::timestamptz is null or n.created_at < $${p}::timestamptz
    or (n.created_at = $${p}::timestamptz and (n.kind, coalesce(${GROUP_OBJECT}, ''), coalesce(n.actor_id::text, ''))
      > ($${p + 1}::text, coalesce($${p + 2}::text, ''), coalesce($${p + 3}::text, ''))))`;
}
const afterParams = (key: NoticeKey | null) => [key?.at ?? null, key?.kind ?? null, key?.object ?? null, key?.actor ?? null];

/** Rows of a group named at $p…$p+3. */
function groupSql(p: number): string {
  return `n.kind = $${p}::text and ${GROUP_OBJECT} is not distinct from $${p + 1}::text
    and n.actor_id is not distinct from $${p + 2}::uuid and n.created_at = $${p + 3}::timestamptz`;
}
const groupParams = (key: NoticeKey) => [key.kind, key.object, key.actor, key.at];

type Row = {
  kind: NoticeKind;
  /** The group's object, as its key names it. */
  grp: string | null;
  object: NoticeObject | null;
  record_id: string | null;
  actor_id: string | null;
  at: string;
  count: number;
  read: boolean;
  detail: string | null;
  record_name: string | null;
  activity_kind: "note" | "call" | "meeting" | null;
  activity_title: string | null;
  body: string | null;
  task_title: string | null;
  event_id: string | null;
  event_title: string | null;
  due: string | null;
  days_left: number | null;
  review_state: "pending" | "disagree" | null;
  note: string | null;
  occurrence: string | null;
  /** The occurrence's day on the firm's clock. */
  occurrence_day: string | null;
  exception: boolean | null;
  agreement_id: string | null;
  agreement_title: string | null;
  agreement_role: "signer" | "approver" | null;
  after_approved: boolean;
  ended_role: string | null;
  ended_reason: string | null;
  request_kind: "consultation" | "interview" | null;
  request_status: "new" | "accepted" | "declined" | "done" | null;
  request_time: string | null;
  bar_status: string | null;
  bar_note: string | null;
  comment_body: string | null;
  comment_thread: string | null;
  document_id: string | null;
  document_title: string | null;
  inquiry_from: string | null;
  inquiry_about: string | null;
  inquiry_source: string | null;
  booked_at: string | null;
  booked_zone: string | null;
  access_why: string | null;
  asked_status: string | null;
  to_work: boolean;
  share_level: "member" | "viewer" | null;
  share_was: "member" | "viewer" | null;
  release_title: string | null;
  release_note: string | null;
  share_until: string | null;
  cover_substitute: string | null;
  cover_principal: string | null;
  cover_from: string | null;
  cover_until: string | null;
  cover_note: string | null;
};

/** How each ending reads as a status: where several at once (a sweep's expiries) open. */
const ENDED_AS = { agreement_signed: "completed", agreement_declined: "declined", agreement_expired: "expired" } as const;
const isEnding = (kind: NoticeKind): kind is OutcomeKind => kind in ENDED_AS;

const RECORD_PATH: Record<NoticeObject, string> = { client: "/clients", person: "/clients/people", matter: "/matters" };

/**
 * Where a notice goes: its record; My tasks for a task. A bulk change opens the list: the person's own when
 * it gave them the records, the plain one otherwise (until there's a list of the records you follow). What a client
 * sent opens its matter at what it's `waiting` for.
 */
function hrefOf(r: Row, waiting?: string, invoice?: string): string {
  if (r.kind === "task") return "/clients/tasks";
  // A comment's mention opens its document with its thread active.
  if (r.kind === "comment") return r.document_id ? `/docs/${r.document_id}?comment=${r.comment_thread}` : "/docs";
  // A deadline's reminder, an invitation and an answer open the event's week with its card open; an answer to one
  // occurrence, that occurrence's.
  if (r.kind === "rsvp" && r.event_id && r.occurrence && r.occurrence_day) {
    return `/calendar?date=${r.occurrence_day}&event=${r.event_id}&at=${encodeURIComponent(r.occurrence)}`;
  }
  if (r.kind === "deadline" || r.kind === "deadline_review" || r.kind === "invite" || r.kind === "rsvp") return r.event_id && r.due ? `/calendar?date=${r.due}&event=${r.event_id}` : "/calendar";
  if (r.kind === "request" || r.kind === "request_answer") return "/settings/profile/requests";
  if (r.kind === "bar_check") return "/settings/profile";
  // Answered where every request waits; approved, the matter it opened.
  if (r.kind === "access_request" || (r.kind === "access_answer" && !r.record_id)) return "/settings/access";
  // The outbox at the package, and the page the check is settled on.
  if (r.kind === "release" && r.record_id) return `/matters/${r.record_id}/outbox#release-${r.grp}`;
  if (r.kind === "closing_check" && r.record_id) return closingHref(r.record_id);
  if (r.kind === "cover") return "/settings/cover";
  if (r.kind === "invite_joined" || r.kind === "invite_declined") return "/settings/members?view=roles";
  if (r.kind === "tool_stopped") return toolPath(HOME_PATH, r.detail ?? "all");
  if (r.kind === "retainer_unasked") return r.count === 1 && r.agreement_id ? `/agreements/${r.agreement_id}` : "/invoices/retainers";
  if (r.kind === "dispute") return invoice ? `/invoices/${invoice}` : "/invoices/payments";
  if (r.kind === "sign") return r.count === 1 && r.agreement_id ? `/agreements/${r.agreement_id}` : "/agreements?owner=turn";
  if (r.kind === "approval") return r.count === 1 && r.agreement_id ? `/agreements/${r.agreement_id}` : "/agreements";
  if (isEnding(r.kind)) return r.count === 1 && r.agreement_id ? `/agreements/${r.agreement_id}` : agreementsHref({ status: ENDED_AS[r.kind], owner: "me" });
  if (r.count > 1) {
    if (!r.object) return "/clients";
    return r.kind === "assigned" && r.object !== "person" ? `${RECORD_PATH[r.object]}?view=mine` : RECORD_PATH[r.object];
  }
  if (!r.object || !r.record_id) return "/clients";
  return `${RECORD_PATH[r.object]}/${r.record_id}${waiting ? `#waiting-${waiting}` : ""}`;
}

const toolOf = (id: string | null): Notice["tool"] => ({ id: id ?? "all", name: INTEGRATIONS.find((t) => t.id === id)?.name ?? "a connected tool" });

/** Were their answer gone, it would still say who, and open the matter. */
function replyOf(r: Row, said: ReplyRow | undefined): Notice["reply"] {
  if (r.kind !== "client_reply") return null;
  const { what, wants, kind, words } = said ?? { what: "something they were asked for", wants: "answer", kind: "answer", words: null };
  return { from: r.detail ?? "A client", what, wants, kind, words: words && excerptOf(words, null) };
}

function coverOf(r: Row, me: string, nameOf: Map<string, string>): NonNullable<Notice["cover"]> {
  const covering = r.cover_principal !== me;
  const colleague = covering ? r.cover_principal : r.cover_substitute;
  return {
    covering,
    colleague: colleague === r.actor_id ? null : ((colleague && nameOf.get(colleague)) ?? "a former member"),
    from: r.cover_from,
    until: r.cover_until,
    note: r.cover_note && excerptOf(r.cover_note, null),
  };
}

type ReplyRow = Omit<NonNullable<Notice["reply"]>, "from"> & { id: string; at: string; item: string };

/** What a client did, for each notice of it: the first thing they said on that request from the notice's moment on. */
function repliesFor(q: Queryable, found: readonly Row[]): Promise<ReplyRow[]> {
  const asked = found.filter((r) => r.kind === "client_reply").map((r) => ({ id: r.grp, at: r.at }));
  if (!asked.length) return Promise.resolve([]);
  return rows<ReplyRow>(
    q,
    `select k.id, to_jsonb(k.at) #>> '{}' as at, p.item_id as item, r.what, r.wants, said.kind, said.body as words
     from jsonb_to_recordset($1::jsonb) as k(id uuid, at timestamptz)
     join public.portal_requests r on r.id = k.id
     join public.waiting_item_parts p on p.id = r.part_id
     cross join lateral (
       select n.kind, n.body from public.portal_request_notes n
       where n.request_id = r.id and n.kind in ('files', 'answer', 'none', 'help') and n.at >= k.at
       order by n.at, n.id limit 1
     ) said`,
    [JSON.stringify(asked)],
  );
}

type DisputeRow = { id: string; invoice_id: string; number: string | null; cents: number; respond_by: string };

/** The disputes the notices are about, as far as the reader sees billing. */
function disputesFor(q: Queryable, found: readonly Row[]): Promise<DisputeRow[]> {
  const ids = [...new Set(found.filter((r) => r.kind === "dispute").map((r) => r.grp))];
  if (!ids.length) return Promise.resolve([]);
  return rows<DisputeRow>(
    q,
    `select d.id::text as id, d.invoice_id::text as invoice_id, i.number, d.amount_cents::float8 as cents, d.respond_by::text as respond_by
     from public.payment_disputes d join public.invoices i on i.id = d.invoice_id where d.id = any($1::uuid[])`,
    [ids],
  );
}

/** A note's first line with words in it, or its title: what a notice quotes. */
function excerptOf(body: string | null, title: string | null): string {
  const line = (body ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? title?.trim() ?? "";
  return line.length > EXCERPT ? `${line.slice(0, EXCERPT - 1).trimEnd()}…` : line;
}

/** A page of notices, newest first: all of them, or those with something unread; `after` a notice, for the page after it. */
export async function inbox({ unread, after = null, limit = NOTICE_PAGE }: { unread: boolean; after?: NoticeKey | null; limit?: number }): Promise<Notice[]> {
  const [[found, replies, disputes, me], members] = await Promise.all([
    asViewer(async (q, viewer) => {
      const level = await hasShareLevel(q);
      const found = await rows<Row>(
        q,
        `with page as (
           select n.kind, ${GROUP_OBJECT} as grp, n.actor_id, n.created_at,
             case when n.kind = 'task' then null else (array_agg(n.object))[1] end as object,
             count(*)::int as count,
             bool_and(n.read_at is not null) as read,
             (array_agg(n.record_id))[1] as record_id,
             (array_agg(n.activity_id))[1] as activity_id,
             (array_agg(n.task_id))[1] as task_id,
             (array_agg(n.event_id))[1] as event_id,
             (array_agg(n.days_left))[1] as days_left,
             (array_agg(n.detail))[1] as detail,
             (array_agg(n.occurrence))[1] as occurrence,
             (array_agg(n.agreement_id))[1] as agreement_id,
             (array_agg(n.request_id))[1] as request_id,
             (array_agg(n.admission_id))[1] as admission_id,
             (array_agg(n.document_comment_id))[1] as document_comment_id
           from public.notifications n
           where n.workspace_id = $1 and ${afterSql(4)}
           group by n.kind, ${GROUP_OBJECT}, n.actor_id, n.created_at
           having not $2::boolean or bool_or(n.read_at is null)
           order by ${ORDER}
           limit $3
         ), named as materialized (
           -- What a notice is about, as an id: made from text in the join itself, each lookup would read its whole table.
           select page.*,
             case when kind in ('access_request', 'access_answer') then grp::uuid end as access_request_id,
             case when kind = 'inquiry' then grp::uuid end as inquiry_id,
             case when kind = 'release' then grp::uuid end as release_id,
             case when kind = 'share' then grp::uuid end as share_id,
             case when kind = 'cover' then grp::uuid end as cover_id
           from page
         )
         select g.kind, g.grp, g.object, g.record_id, g.actor_id, to_jsonb(g.created_at) #>> '{}' as at, g.count, g.read, g.detail,
           case when g.count = 1 then coalesce(c.name, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), m.name) end as record_name,
           a.kind::text as activity_kind, a.title as activity_title, a.body, t.title as task_title,
           g.event_id, e.title as event_title, g.days_left, case when g.occurrence is null then eg.note else oa.note end as note, g.occurrence,
           case when g.occurrence ~ '^\d{4}-\d{2}-\d{2}$' then g.occurrence
                when g.occurrence is not null then to_char((g.occurrence::timestamptz at time zone w.timezone)::date, 'YYYY-MM-DD') end as occurrence_day,
           e.series_id is not null as exception,
           case when e.kind = 'deadline' and e.critical and e.done_at is null then nullif(public.deadline_review(e) ->> 'state', 'confirmed') end as review_state,
           to_char(case when e.kind = 'deadline' then private.deadline_due(e) when e.all_day then e.start_date
                        else (e.starts_at at time zone w.timezone)::date end, 'YYYY-MM-DD') as due,
           g.agreement_id, ag.title as agreement_title,
           (select r.role from public.agreement_recipients r join public.profiles me on me.id = auth.uid()
            where r.agreement_id = ag.id and lower(r.email) = lower(me.email) and r.role in ('signer', 'approver')
            order by r.signing_order, r.created_at limit 1) as agreement_role,
           coalesce(g.count = 1 and exists (select 1 from public.agreement_recipients r
             where r.agreement_id = ag.id and r.name = g.detail and r.status = 'approved'), false) as after_approved,
           ended.role as ended_role, ended.reason as ended_reason,
           pq.kind as request_kind, pq.status as request_status, to_jsonb(pq.chosen_time) #>> '{}' as request_time,
           ba.status as bar_status, ba.note as bar_note,
           dc.body as comment_body, coalesce(dc.thread_id, dc.id) as comment_thread, d.id as document_id, d.title as document_title,
           iq.name as inquiry_from, iq.summary as inquiry_about, to_jsonb(iq) ->> 'source' as inquiry_source, to_jsonb(be.starts_at) #>> '{}' as booked_at, be.time_zone as booked_zone,
           ar.note as access_why, ar.status as asked_status, ${level ? "coalesce(ar.to_work, false)" : "false"} as to_work,
           given.level as share_level,
           -- What this share took the place of, in the same breath: one of the same record, to the same person.
           (select was.level from public.access_grants was
            where was.grantee_id = given.grantee_id and was.revoked_at = given.created_at and (was.matter_id = given.matter_id or was.client_id = given.client_id)
            limit 1) as share_was,
           package.title as release_title, case when g.detail = 'asked' and package.requested_at = g.created_at then package.request_note
             when g.detail <> 'asked' and package.decided_at = g.created_at then package.decision_note end as release_note,
           -- The last day, whether it ends as that day does or as the next one starts.
           to_char(((given.ends_at - interval '1 second') at time zone firm.timezone)::date, 'YYYY-MM-DD') as share_until,
           cover.substitute_id as cover_substitute, cover.principal_id as cover_principal, cover.note as cover_note,
           case when cover.starts_at > g.created_at then to_char((cover.starts_at at time zone firm.timezone)::date, 'YYYY-MM-DD') end as cover_from,
           to_char(((cover.expires_at - interval '1 second') at time zone firm.timezone)::date, 'YYYY-MM-DD') as cover_until
         from named g
         left join public.clients c on g.object = 'client' and c.id = g.record_id
         left join public.people p on g.object = 'person' and p.id = g.record_id
         left join public.matters m on g.object = 'matter' and m.id = g.record_id
         left join public.activities a on a.id = g.activity_id
         left join public.tasks t on t.id = g.task_id
         left join public.events e on e.id = g.event_id
         left join public.workspaces w on w.id = e.workspace_id
         left join public.event_guests eg on g.kind = 'rsvp' and eg.event_id = g.event_id and eg.user_id = g.actor_id
         left join public.event_occurrence_answers oa on g.kind = 'rsvp' and oa.event_id = g.event_id and oa.user_id = g.actor_id and oa.occurrence = g.occurrence
         left join public.agreements ag on ag.id = g.agreement_id
         left join public.profile_requests pq on pq.id = g.request_id
         left join public.bar_admissions ba on ba.id = g.admission_id
         left join public.document_comments dc on dc.id = g.document_comment_id
         left join public.documents d on d.id = dc.document_id
         left join public.intake_inquiries iq on iq.id = g.inquiry_id
         left join public.events be on be.id = iq.event_id and be.deleted_at is null
         left join public.access_requests ar on ar.id = g.access_request_id
         left join public.workspaces firm on firm.id = $1
         left join public.release_requests package on package.id = g.release_id
         -- Not coalesce(): Postgres would ask of every share in the firm whether this person may read it before it looks for this one.
         left join public.access_grants given on given.id = case when g.share_id is null then ar.grant_id else g.share_id end
         left join public.covers cover on cover.id = g.cover_id
         -- The step that ended it, on the trail at the same moment: who, as what, and why.
         left join lateral (
           select case when v.kind = 'approved' then 'approver' else r.role end as role, v.details ->> 'reason' as reason
           from public.agreement_events v left join public.agreement_recipients r on r.id = v.recipient_id
           where g.kind in ('agreement_signed', 'agreement_declined') and v.agreement_id = g.agreement_id and v.at = g.created_at
             and v.kind in ('signed', 'approved', 'declined')
           order by v.id desc limit 1
         ) ended on true
         order by g.created_at desc, g.kind, coalesce(g.grp, ''), coalesce(g.actor_id::text, '')`,
        [viewer.firm.id, unread, limit, ...afterParams(after)],
      );
      return [found, await repliesFor(q, found), await disputesFor(q, found), viewer.id] as const;
    }),
    firmMembers(),
  ]);
  const replyTo = (r: Row) => (r.kind === "client_reply" ? replies.find((x) => x.id === r.grp && x.at === r.at) : undefined);
  const disputeOf = (r: Row) => (r.kind === "dispute" ? disputes.find((x) => x.id === r.grp) : undefined);
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  return found.map((r) => ({
    key: { kind: r.kind, object: r.grp, actor: r.actor_id, at: r.at },
    kind: r.kind,
    count: r.count,
    object: r.object,
    recordId: r.count === 1 ? r.record_id : null,
    recordName: r.record_name,
    actorName: (r.actor_id && nameOf.get(r.actor_id)) || "Former member",
    activity: r.activity_kind ? { kind: r.activity_kind, excerpt: excerptOf(r.body, r.activity_title) } : null,
    task: r.task_title ? { title: r.task_title } : null,
    deadline:
      r.kind === "deadline" || r.kind === "deadline_review"
        ? { title: r.event_title ?? "A deadline", daysLeft: r.days_left ?? 0, unconfirmed: r.review_state !== null }
        : null,
    event:
      r.kind === "invite" || r.kind === "rsvp"
        ? {
            title: r.event_title ?? "an event",
            answer: r.kind === "rsvp" ? (r.detail as "yes" | "no" | "maybe" | null) : null,
            note: r.kind === "rsvp" ? r.note : null,
            occurrence: r.kind === "rsvp" ? r.occurrence : null,
            // An answer to one occurrence names its day: the one it was to, or a changed occurrence's own.
            day: r.kind === "rsvp" ? (r.occurrence_day ?? (r.exception ? r.due : null)) : null,
          }
        : null,
    stage: r.kind === "stage" ? r.detail : null,
    agreement:
      r.kind === "sign" && r.agreement_title
        ? { title: r.agreement_title, role: r.agreement_role ?? "signer", after: r.count === 1 ? r.detail : null, afterApproved: r.after_approved }
        : null,
    approval:
      r.kind === "approval" && r.agreement_title
        ? {
            title: r.agreement_title,
            outcome:
              r.detail === "approved" ? "approved" : r.detail === "changes" ? "changes" : "asked",
          }
        : null,
    ending: isEnding(r.kind)
      ? { title: r.agreement_title ?? "An agreement", by: r.detail, approver: r.ended_role === "approver", reason: r.ended_reason }
      : null,
    request:
      r.request_kind && r.request_status
        ? { from: r.detail ?? "Someone", kind: r.request_kind, status: r.request_status, time: r.request_time }
        : null,
    bar: r.kind === "bar_check" ? { state: r.detail ?? "", verified: r.bar_status === "verified", note: r.bar_note } : null,
    comment:
      r.kind === "comment"
        ? { document: r.document_title ?? "a document", excerpt: excerptOf(r.comment_body, null) }
        : null,
    reply: replyOf(r, replyTo(r)),
    inquiry:
      r.kind === "inquiry"
        ? {
            from: r.inquiry_from ?? "Someone",
            sent: r.inquiry_source === "sent",
            about: excerptOf(r.inquiry_about, null),
            booked: r.booked_at && r.booked_zone ? { at: r.booked_at, timeZone: r.booked_zone } : null,
          }
        : null,
    access:
      r.kind === "access_request" || r.kind === "access_answer"
        ? {
            // Somebody who could view it is told which matter was declined: it's theirs to read.
            answer: r.kind === "access_request" ? null : r.record_id && !(r.to_work && r.asked_status === "declined") ? "approved" : "declined",
            toWork: r.to_work,
            toView: r.share_level === "viewer",
            why: r.access_why && excerptOf(r.access_why, null),
            until: r.kind === "access_answer" && r.record_id ? r.share_until : null,
          }
        : null,
    release:
      r.kind === "release"
        ? { title: r.release_title ?? "a package", outcome: r.detail as "asked" | "approved" | "changes", note: r.release_note && excerptOf(r.release_note, null) }
        : null,
    closing: r.kind === "closing_check" ? { check: r.detail as CheckKind } : null,
    share: r.kind === "share" ? { until: r.share_until, toView: r.share_level === "viewer", changed: r.share_was !== null && r.share_was !== r.share_level } : null,
    cover: r.kind === "cover" ? coverOf(r, me, nameOf) : null,
    dispute:
      r.kind === "dispute"
        ? {
            state: r.detail as "opened" | "won" | "lost",
            invoice: disputeOf(r)?.number ?? null,
            cents: disputeOf(r)?.cents ?? null,
            respondBy: disputeOf(r)?.respond_by ?? null,
          }
        : null,
    budget: r.kind === "budget" ? { mark: r.detail === "100" ? 100 : 80 } : null,
    unasked: r.kind === "retainer_unasked" ? ((r.detail as UnaskedWhy | null) ?? "other") : undefined,
    invitee: r.kind === "invite_joined" || r.kind === "invite_declined" ? (r.detail ?? undefined) : undefined,
    tool: r.kind === "tool_stopped" ? toolOf(r.detail) : undefined,
    at: r.at,
    read: r.read,
    href: hrefOf(r, replyTo(r)?.item, disputeOf(r)?.invoice_id),
  }));
}

/** How many notices have something unread, counted as the panel shows them (a bulk change is one). */
export async function unreadCount(): Promise<number> {
  return asViewer(async (q, viewer) => {
    const [found] = await rows<{ n: number }>(
      q,
      `select count(*)::int as n from (
         select 1 from public.notifications n
         where n.workspace_id = $1 and n.read_at is null and n.created_at > now() - ${WINDOW}
         group by n.kind, ${GROUP_OBJECT}, n.actor_id, n.created_at
       ) g`,
      [viewer.firm.id],
    );
    return found?.n ?? 0;
  });
}

/** Marks every row of one notice read or unread. Row-level security keeps it to the person's own. */
export function markNotice(q: Queryable, firm: string, key: NoticeKey, read: boolean) {
  return q.query(
    `update public.notifications n set read_at = ${read ? "now()" : "null"}
     where n.workspace_id = $1 and n.read_at is ${read ? "null" : "not null"} and ${groupSql(2)}`,
    [firm, ...groupParams(key)],
  );
}

/**
 * Mark all as read: the notices the person was shown, and every one in the pages after them (`after`, the last
 * one shown, when there were more). One that arrived since, newer than the last shown, stays unread.
 */
export function markAllNotices(q: Queryable, firm: string, shown: NoticeKey[], after: NoticeKey | null) {
  return q.query(
    `update public.notifications n set read_at = now()
     where n.workspace_id = $1 and n.read_at is null
       and (exists (
              select 1 from jsonb_to_recordset($2::jsonb) as k(kind text, object text, actor uuid, at timestamptz)
              where n.kind = k.kind and ${GROUP_OBJECT} is not distinct from k.object
                and n.actor_id is not distinct from k.actor and n.created_at = k.at)
            or ($3::timestamptz is not null and ${afterSql(3)}))`,
    [firm, JSON.stringify(shown), ...afterParams(after)],
  );
}

export interface NotificationPreferences {
  mentions: boolean;
  assignments: boolean;
  follows: boolean;
  agreements: boolean;
  requests: boolean;
}

/** What the signed-in person hears about: everything until they turn something off. */
export async function notificationPreferences(): Promise<NotificationPreferences> {
  return asViewer(async (q, viewer) => {
    const [found] = await rows<NotificationPreferences>(
      q,
      "select mentions, assignments, follows, agreements, requests from public.notification_preferences where workspace_id = $1 and user_id = auth.uid()",
      [viewer.firm.id],
    );
    return found ?? { mentions: true, assignments: true, follows: true, agreements: true, requests: true };
  });
}
