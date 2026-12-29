import "server-only";
import type { ClientBriefInput } from "@spector/brain";
import type { AiRecordKind, LastContact } from "@spector/core";
import type { SpectorDb } from "@spector/db";
import type { Member } from "@/lib/member";
import { rows } from "../sql";

/*
 * What the Spector brief needs beside the firm's records (server/ai/records.ts): whose page it is, and the last time the
 * firm is known to have reached the client. Read as the person asking, so a call on a matter behind a wall is no contact.
 */

/** Whose brief it is. */
export interface BriefOf {
  object: "client" | "matter";
  id: string;
}

export interface BriefPage {
  clientId: string;
  /** "Matter 2026-0001 Bellhaven contract dispute", "Client Bellhaven Marine Supply": as its records are named. */
  about: string;
  zone: string;
}

/** Null when there's no such client or matter, it's in the trash, or it isn't theirs to open: said alike. */
export async function briefPage(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, of: BriefOf): Promise<BriefPage | null> {
  const [found] = await db.asMember(member.userId, (q) =>
    rows<BriefPage>(
      q,
      of.object === "client"
        ? `select c.id::text as "clientId", 'Client ' || c.name as about, w.timezone as zone
           from public.clients c join public.workspaces w on w.id = c.workspace_id
           where c.workspace_id = $1 and c.id = $2 and c.deleted_at is null`
        : `select m.client_id::text as "clientId", concat_ws(' ', 'Matter', m.number, m.name) as about, w.timezone as zone
           from public.matters m join public.clients c on c.id = m.client_id and c.deleted_at is null join public.workspaces w on w.id = m.workspace_id
           where m.workspace_id = $1 and m.id = $2 and m.deleted_at is null`,
      [member.firmId, of.id],
    ),
  );
  return found ?? null;
}

const KIND: Record<LastContact["kind"], { kind: AiRecordKind; said: string; title: string }> = {
  call: { kind: "note", said: "A call that connected", title: "Call" },
  update: { kind: "update", said: "An update delivered to the client", title: "Client update" },
  release: { kind: "update", said: "A message that reached the client", title: "Message to the client" },
};
const TEXT_MAX = 700;

/**
 * The last contact, as a record the brief can rest on: a call that connected, an update that was delivered, or advice or
 * a message that arrived. For a matter it's counted as its page counts it (`matter_follow_through`): on the matter, or
 * with the client about no matter. For a client it's on any matter the person can open.
 */
export async function lastContact(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, of: BriefOf, page: BriefPage): Promise<{ contact: ClientBriefInput["contact"]; last: LastContact | null }> {
  const [found] = await db.asMember(member.userId, (q) =>
    rows<{ kind: LastContact["kind"]; id: string; matterId: string | null; of: string; at: string; title: string | null; marked: string | null; text: string }>(
      q,
      `select y.*, case when m.id is null then 'Client ' || c.name else concat_ws(' ', 'Matter', m.number, m.name) end as of from (
         select 'call' as kind, a.id::text as id, a.matter_id::text as "matterId", a.occurred_at::text as at, a.occurred_at as moment, a.title, a.marked, left(a.body, ${TEXT_MAX}) as text
         from public.activities a
         where a.workspace_id = $1 and a.kind = 'call' and a.outcome = 'connected' and a.deleted_at is null
           and a.client_id = $2 and ($3::uuid is null or a.matter_id is null or a.matter_id = $3)
         union all
         select 'update', u.id::text, u.matter_id::text, u.delivered_at::text, u.delivered_at, null, null, left(u.body, ${TEXT_MAX})
         from public.client_updates u
         where u.workspace_id = $1 and u.status = 'delivered' and u.deleted_at is null
           and u.client_id = $2 and ($3::uuid is null or u.matter_id is null or u.matter_id = $3)
         union all
         select 'release', r.id::text, r.matter_id::text, h.outcome_at::text, h.outcome_at, null, null, ''
         from public.release_requests r join public.release_handoffs h on h.release_id = r.id and h.workspace_id = r.workspace_id
         join public.matters m on m.id = r.matter_id
         where r.workspace_id = $1 and r.kind in ('advice', 'client_message') and h.outcome = 'confirmed' and h.outcome_at is not null
           and m.client_id = $2 and ($3::uuid is null or r.matter_id = $3)
       ) y join public.clients c on c.id = $2 left join public.matters m on m.id = y."matterId"::uuid
       order by y.moment desc, y.id limit 1`,
      [member.firmId, page.clientId, of.object === "matter" ? of.id : null],
    ),
  );
  if (!found) return { contact: null, last: null };
  const is = KIND[found.kind];
  const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: page.zone }).format(new Date(found.at));
  const at = new Date(found.at).toISOString();
  const href = found.matterId ? `/matters/${found.matterId}${found.kind === "update" ? `#update-${found.id}` : ""}` : `/clients/${page.clientId}`;
  const text = [`${is.said}, ${day}${found.marked ? `, marked ${found.marked}` : ""}.`, found.text.replace(/\s+/g, " ").trim()].filter(Boolean).join(" ");
  return { contact: { day, record: { kind: is.kind, title: `${found.title ?? is.title}, ${day}`, of: found.of, href, text, at } }, last: { at, kind: found.kind } };
}
