import "server-only";
import type { FollowUpInput } from "@spector/brain";
import { REQUIRABLE_PROPERTIES, CONFLICTS_STATUSES, daysInStage, ENGAGEMENT_STATUSES, isStalled, type AiRecord, type ConflictsStatus, type EngagementStatus, type RequirableProperty } from "@spector/core";
import type { SpectorDb } from "@spector/db";
import { PARTY_ROLE } from "@/components/crm/record-words";
import { firstName } from "@/components/portal/names";
import type { Member } from "@/lib/member";
import { row, rows } from "../sql";
import type { PartyRole } from "./conflicts";

/*
 * What a follow-up email and a next step need beside the firm's records (server/ai/records.ts): who the email is for and
 * the latest that happened with them, and where a stalled matter stands. Read as the person asking, so what's behind a
 * wall for them is in neither.
 */

type Reader = Pick<Member, "userId" | "firmId">;

const dayIn = (zone: string) => (at: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: zone }).format(new Date(at));
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

export interface FollowUpOf {
  object: "client" | "person";
  id: string;
}

export interface FollowUpPage {
  clientId: string;
  to: FollowUpInput["to"];
  zone: string;
}

/** Null when there's no such client or person, someone is at no client, or it isn't theirs to open: said alike. */
export async function followUpPage(db: SpectorDb, member: Reader, of: FollowUpOf): Promise<FollowUpPage | null> {
  const found = await db.asMember(member.userId, (q) =>
    row<{ clientId: string; client: string; person: string | null; first: string | null; kind: string; zone: string }>(
      q,
      of.object === "client"
        ? `select c.id::text as "clientId", c.name as client, null as person, null as first, c.kind::text as kind, w.timezone as zone
           from public.clients c join public.workspaces w on w.id = c.workspace_id
           where c.workspace_id = $1 and c.id = $2 and c.deleted_at is null`
        : `select c.id::text as "clientId", c.name as client, concat_ws(' ', p.first_name, p.last_name) as person, p.first_name as first, c.kind::text as kind, w.timezone as zone
           from public.people p join public.clients c on c.id = p.client_id and c.deleted_at is null join public.workspaces w on w.id = p.workspace_id
           where p.workspace_id = $1 and p.id = $2 and p.deleted_at is null`,
      [member.firmId, of.id],
    ),
  );
  if (!found) return null;
  const { clientId, client, person, first, kind, zone } = found;
  return {
    clientId,
    zone,
    to: person ? { name: person, first: first?.trim() || null, at: client } : { name: client, first: kind === "person" ? firstName(client) : null, at: null },
  };
}

const KINDS = { call: "Call", meeting: "Meeting", note: "Note" } as const;
const OUTCOMES: Record<string, string> = { connected: "they spoke", left_voicemail: "left a voicemail", no_answer: "nobody answered", busy: "the line was busy", wrong_number: "it was the wrong number" };

export interface Latest {
  /** What it was, for the model. */
  given: FollowUpInput["latest"];
  /** "The call on December 12, 2026", for the person. */
  said: string;
  /** The matter it was on: what else is read is that matter's. */
  matterId: string | null;
}

/**
 * The latest call, meeting or note on their page, and of the client's matters when it's the client's. A pinned note says
 * how things are and not what happened. One marked as an offer, medical or strategy is never written to a client from.
 * `newerMarked` is whether such a one came after. A contact can have a part in another client's matter, and what
 * happened there is no part of this client's email, so only their own client's counts.
 */
export async function latestActivity(db: SpectorDb, member: Reader, of: FollowUpOf, page: Pick<FollowUpPage, "clientId" | "zone">): Promise<{ latest: Latest | null; newerMarked: boolean }> {
  const found = await db.asMember(member.userId, (q) =>
    rows<{ kind: keyof typeof KINDS; at: string; title: string | null; body: string; outcome: string | null; direction: string | null; marked: boolean; with: string | null; theirs: boolean | null; roles: PartyRole[] | null; by: string | null; matterId: string | null; matter: string | null }>(
      q,
      `with its as (
         select a.*, a.marked is not null as kept_in from public.activities a
         where a.workspace_id = $1 and a.deleted_at is null and a.occurred_at <= now() and not exists (select 1 from public.record_pins pin where pin.activity_id = a.id)
           and ${of.object === "person" ? "a.person_id = $2" : "(a.client_id = $2 or a.matter_id is not null)"}
           and (a.client_id is null or a.client_id = $3)
           and (a.matter_id is null or exists (select 1 from public.matters m where m.id = a.matter_id and m.client_id = $3 and m.deleted_at is null))
       ), each as (select distinct on (kept_in) * from its order by kept_in, occurred_at desc, id)
       select e.kind::text as kind, e.occurred_at::text as at, e.title, e.body, e.outcome, e.direction, e.kept_in as marked,
              nullif(concat_ws(' ', p.first_name, p.last_name), '') as "with", p.client_id is not distinct from $3 as theirs,
              (select json_agg(mp.role order by mp.role) from public.matter_parties mp where mp.matter_id = e.matter_id and mp.person_id = e.person_id and mp.removed_at is null) as roles,
              (select who.display_name from public.profiles who where who.id = e.created_by) as "by",
              m.id::text as "matterId", concat_ws(' ', 'Matter', m.number, m.name) as matter
       from each e left join public.people p on p.id = e.person_id left join public.matters m on m.id = e.matter_id`,
      [member.firmId, of.id, page.clientId],
    ),
  );
  const last = found.find((a) => !a.marked);
  const marked = found.find((a) => a.marked);
  const newerMarked = Boolean(marked && (!last || Date.parse(marked.at) > Date.parse(last.at)));
  if (!last) return { latest: null, newerMarked };
  const day = dayIn(page.zone)(last.at);
  const how = last.kind === "call" ? [last.direction === "inbound" ? "they called the firm" : last.direction === "outbound" ? "the firm called them" : null, last.outcome && OUTCOMES[last.outcome]].filter(Boolean).join(", and ") : "";
  return {
    newerMarked,
    latest: {
      matterId: last.matterId,
      said: `The ${last.kind} on ${day}`,
      given: {
        details: [`${KINDS[last.kind]}${last.title ? `, “${flat(last.title)}”` : ""}, ${day}${how ? `: ${how}` : ""}.`, last.with && `With ${last.with}, ${last.theirs ? "of the client" : "who is not with the client"}${last.roles ? `: ${last.roles.map((role) => PARTY_ROLE[role].toLowerCase()).join(" and ")} on the matter` : ""}.`, last.matterId && `On ${last.matter}.`, last.by && `Written down by ${last.by}.`].filter(Boolean).join(" "),
        text: last.body,
      },
    },
  };
}

/** How the firm has written to this client: the latest updates that went out, for their tone. One that's held or a draft never went. */
export async function earlierUpdates(db: SpectorDb, member: Reader, page: FollowUpPage): Promise<AiRecord[]> {
  const day = dayIn(page.zone);
  const found = await db.asMember(member.userId, (q) =>
    rows<{ id: string; matterId: string | null; matter: string | null; client: string; at: string; body: string }>(
      q,
      `select u.id::text as id, u.matter_id::text as "matterId", concat_ws(' ', 'Matter', m.number, m.name) as matter, c.name as client, coalesce(u.delivered_at, u.sent_at)::text as at, left(u.body, 1200) as body
       from public.client_updates u join public.clients c on c.id = u.client_id left join public.matters m on m.id = u.matter_id
       where u.workspace_id = $1 and u.client_id = $2 and u.deleted_at is null and u.status in ('sent', 'delivered') and coalesce(u.delivered_at, u.sent_at) is not null
       order by coalesce(u.delivered_at, u.sent_at) desc, u.id limit 2`,
      [member.firmId, page.clientId],
    ),
  );
  return found.map((u) => ({
    kind: "update",
    title: `Client update, ${day(u.at)}`,
    of: u.matterId ? u.matter! : `Client ${u.client}`,
    href: u.matterId ? `/matters/${u.matterId}#update-${u.id}` : `/clients/${page.clientId}`,
    text: flat(u.body),
    at: u.at,
  }));
}

/* ───────────────────────────── a stalled matter ───────────────────────────── */

export interface StalledMatter {
  clientId: string;
  about: string;
  /** Where it stands, as the record a reason can rest on. */
  standing: AiRecord;
  stalled: boolean;
}

interface StageRow {
  id: string;
  name: string;
  kind: string;
  limit: number | null;
  required: RequirableProperty[];
}
const LABELS = Object.fromEntries(REQUIRABLE_PROPERTIES.map((p) => [p.value, p.label])) as Record<RequirableProperty, string>;
const labelOf = <T extends string>(all: readonly { value: T; label: string }[], value: T) => all.find((s) => s.value === value)?.label ?? value;

/** Null when there's no such matter, it's in the trash, or it isn't theirs to open: said alike. */
export async function stalledMatter(db: SpectorDb, member: Reader, id: string, now = new Date()): Promise<StalledMatter | null> {
  const found = await db.asMember(member.userId, async (q) => {
    const m = await row<{ clientId: string; about: string; status: string; zone: string; conflicts: ConflictsStatus; engagement: EngagementStatus; pipeline: string; pipelineId: string; stageId: string; entered: string } & Record<RequirableProperty, string | null>>(
      q,
      // Once open, the stage that counts is its practice area's; before that, intake's. As on its page.
      `select m.client_id::text as "clientId", concat_ws(' ', 'Matter', m.number, m.name) as about, m.status::text as status, w.timezone as zone,
              m.conflicts_status::text as conflicts, m.engagement_status::text as engagement, p.name as pipeline, p.id::text as "pipelineId", s.id::text as "stageId",
              (case when m.work_stage_id is not null then m.work_entered_at else m.intake_entered_at end)::text as entered,
              m.practice_area, m.jurisdiction, m.fee_terms::text as fee_terms, m.lead_id::text as lead_id, m.originating_id::text as originating_id
       from public.matters m join public.clients c on c.id = m.client_id and c.deleted_at is null join public.workspaces w on w.id = m.workspace_id
       join public.pipeline_stages s on s.id = coalesce(m.work_stage_id, m.intake_stage_id) join public.pipelines p on p.id = s.pipeline_id
       where m.workspace_id = $1 and m.id = $2 and m.deleted_at is null`,
      [member.firmId, id],
    );
    if (!m) return null;
    const stages = await rows<StageRow>(q, `select id::text as id, name, kind::text as kind, stalled_after_days as "limit", required from public.pipeline_stages where pipeline_id = $1 order by position`, [m.pipelineId]);
    return { m, stages };
  });
  if (!found) return null;
  const { m, stages } = found;
  const at = stages.findIndex((s) => s.id === m.stageId);
  const stage = stages[at]!;
  const next = stages[at + 1];
  const days = daysInStage(m.entered, now, m.zone);
  const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const needs = next
    ? [
        ...next.required.filter((p) => !m[p]?.trim()).map((p) => `${LABELS[p]} is empty`),
        ...(next.kind === "open" && m.conflicts !== "cleared" ? [`the conflict check is ${labelOf(CONFLICTS_STATUSES, m.conflicts).toLowerCase()}, not cleared`] : []),
        ...(next.kind === "open" && m.engagement !== "signed" ? [`the engagement letter is ${labelOf(ENGAGEMENT_STATUSES, m.engagement).toLowerCase()}`] : []),
      ]
    : [];
  return {
    clientId: m.clientId,
    about: m.about,
    stalled: m.status !== "closed" && isStalled(m.entered, stage.limit, now, m.zone),
    standing: {
      kind: "matter",
      title: `Stage: ${stage.name}`,
      of: m.about,
      href: `/matters/${id}`,
      text: [
        `In ${stage.name} (${m.pipeline}) for ${plural(days)}, since ${dayIn(m.zone)(m.entered)}.`,
        stage.limit === null ? null : `Matters stall there after ${plural(stage.limit)}.`,
        next ? `The next stage is ${next.name}.` : "It's the last stage there.",
        needs.length ? `Before it can move there: ${needs.join("; ")}.` : null,
      ]
        .filter(Boolean)
        .join(" "),
    },
  };
}
