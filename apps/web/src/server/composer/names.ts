import "server-only";
import type { Queryable } from "@spector/db";
import type { ComposerNames } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";
import { wordsOf } from "@/lib/smart/words";
import { seesBillingOn } from "@/server/billing/invoices";
import { calendarPrefsOn } from "@/server/calendar/preferences";
import { docsSearchPattern } from "@/server/docs/queries";
import { rows, tryAsViewer } from "@/server/sql";
import { ROLE_LABELS, type FirmRole } from "@/server/viewer";
import { ORDINARY } from "./ordinary";

/*
 * The names the chat box turns into chips: the firm's people, its clients and their contacts, matters and documents,
 * as the signed-in member sees them, the most recently used first. Row-level security and the matter walls decide, so
 * a name behind a wall is never sent, and neither is the role someone plays on a matter the member can't read.
 */

/** The most of each that is sent to be recognized as it's typed; the @ list searches the rest. */
export const NAME_LIMITS = { people: 250, clients: 200, matters: 200, documents: 150 } as const;
/** The most of each a search answers. */
export const SEARCH_LIMIT = 8;

/** The two roles on the other side of a matter, as the records say them (components/crm/record-parts.tsx). */
const OPPOSED = { adverse_party: "Adverse party", opposing_counsel: "Opposing counsel" } as const;
type OpposedRole = keyof typeof OPPOSED;
type OpposedRow = { role: OpposedRole; matter: string } | null;

/** How a document says it's privileged: in its first lines, and never "not privileged". */
const PRIVILEGED = /(?<!\bnot )(?<!\bnon-?)\b(?:privileged|attorney[-– ]client|(?:attorney )?work product)\b/i;
export const saysPrivileged = (start: string) => PRIVILEGED.test(start);

const opposedSql = (column: "person_id" | "client_id", alias: string) =>
  `(select json_build_object('role', mp.role, 'matter', m.name) from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.${column} = ${alias}.id and mp.removed_at is null and mp.role in ('adverse_party', 'opposing_counsel')
     order by mp.created_at desc limit 1)`;

const opposedOf = (o: OpposedRow) => (o ? { opposed: { role: OPPOSED[o.role], matter: o.matter } } : {});

/** The names, all of them (cut to `NAME_LIMITS`), those that hold `by`'s words, or the records with its ids. */
export async function composerNamesOn(q: Queryable, viewer: { id: string; firm: { id: string } }, by: string | { ids: readonly string[] } | null = null): Promise<{ entries: NameEntry[]; more: boolean }> {
  const firm = viewer.firm.id;
  const pattern = typeof by === "string" ? docsSearchPattern(by) : null;
  const ids = by !== null && typeof by !== "string" ? by.ids : null;
  const limit = (kind: keyof typeof NAME_LIMITS) => (ids ? ids.length : pattern ? SEARCH_LIMIT : NAME_LIMITS[kind]);
  const params = pattern ? [firm, pattern] : ids ? [firm, ids] : [firm];
  /** Which of them: the ones asked for by id, or by words. */
  const those = (id: string, words: string) => (ids ? `and ${id} = any($2::uuid[])` : pattern ? `and ${words}` : "");

  // One at a time: they share the member's one connection.
  const members = await rows<{ id: string; name: string | null; title: string | null; role: string }>(
    q,
    `select m.user_id as id, coalesce(nullif(btrim(p.display_name), ''), p.email) as name, p.title, m.role::text as role
     from public.workspace_members m left join public.profiles p on p.id = m.user_id
     where m.workspace_id = $1 ${those("m.user_id", "private.fold(coalesce(nullif(btrim(p.display_name), ''), p.email, '')) ilike $2")}
     order by 2, 1 limit ${limit("people") + 1}`,
    params,
  );
  const people = await rows<{ id: string; name: string; title: string | null; company: string | null; client_id: string | null; client_name: string | null; opposed: OpposedRow }>(
    q,
    `select p.id, concat_ws(' ', p.first_name, p.last_name) as name, p.title, p.company, c.id as client_id, c.name as client_name,
            ${opposedSql("person_id", "p")} as opposed
     from public.people p left join public.clients c on c.id = p.client_id and c.deleted_at is null
     where p.workspace_id = $1 and p.deleted_at is null ${those("p.id", "p.search_text ilike $2")}
     order by p.last_activity_at desc nulls last, p.updated_at desc, p.id limit ${limit("people") + 1}`,
    params,
  );
  const clients = await rows<{ id: string; name: string; kind: string; opposed: OpposedRow }>(
    q,
    `select c.id, c.name, c.kind::text as kind, ${opposedSql("client_id", "c")} as opposed
     from public.clients c where c.workspace_id = $1 and c.deleted_at is null ${those("c.id", "c.search_text ilike $2")}
     order by c.updated_at desc, c.id limit ${limit("clients") + 1}`,
    params,
  );
  const matters = await rows<{ id: string; number: string; name: string; client_id: string; client_name: string }>(
    q,
    `select m.id, m.number, m.name, m.client_id, c.name as client_name
     from public.matters m join public.clients c on c.id = m.client_id and c.workspace_id = m.workspace_id
     where m.workspace_id = $1 and m.deleted_at is null and c.deleted_at is null
       ${those("m.id", "(m.search_text ilike $2 or c.name_folded ilike $2)")}
     order by m.updated_at desc, m.id limit ${limit("matters") + 1}`,
    params,
  );
  const documents = await rows<{ id: string; title: string; client_id: string; client_name: string; matter_id: string | null; matter_name: string | null; start: string }>(
    q,
    `select d.id, d.title, d.client_id, c.name as client_name, d.matter_id, m.name as matter_name, left(ltrim(d.body_text), 240) as start
     from public.documents d
     join public.clients c on c.id = d.client_id and c.workspace_id = d.workspace_id
     left join public.matters m on m.id = d.matter_id and m.workspace_id = d.workspace_id
     where d.workspace_id = $1 and d.deleted_at is null ${those("d.id", "private.fold(d.title) ilike $2")}
     order by d.updated_at desc, d.id limit ${limit("documents") + 1}`,
    params,
  );

  const cut = <T>(list: T[], kind: keyof typeof NAME_LIMITS) => list.slice(0, limit(kind));
  const contacts = cut(people, "people").slice(0, Math.max(0, limit("people") - (by === null ? members.length : 0)));
  const entries: NameEntry[] = [
    ...cut(members, "people").flatMap((m): NameEntry[] =>
      m.name ? [{ kind: "person", id: m.id, name: m.name, detail: m.title || ROLE_LABELS[m.role as FirmRole] || null, member: true, ...(m.id === viewer.id ? { you: true as const } : {}) }] : [],
    ),
    ...contacts.map((p): NameEntry => {
      const at = p.company || p.client_name;
      return {
        kind: "person",
        id: p.id,
        name: p.name,
        detail: (p.opposed ? `${OPPOSED[p.opposed.role]} · ${p.opposed.matter}` : [p.title, at].filter(Boolean).join(" · ")) || null,
        ...(p.client_id && p.client_name ? { clientId: p.client_id, clientName: p.client_name } : {}),
        ...opposedOf(p.opposed),
      };
    }),
    ...cut(clients, "clients").map((c): NameEntry => ({ kind: "client", id: c.id, name: c.name, detail: null, ...(c.kind === "person" ? { individual: true as const } : {}), ...opposedOf(c.opposed) })),
    ...cut(matters, "matters").map((m): NameEntry => ({ kind: "matter", id: m.id, name: m.name, detail: `${m.number} · ${m.client_name}`, number: m.number, clientId: m.client_id, clientName: m.client_name })),
    ...cut(documents, "documents").map((d): NameEntry => ({
      kind: "document",
      id: d.id,
      name: d.title || "Untitled document",
      detail: d.matter_name ?? d.client_name,
      clientId: d.client_id,
      clientName: d.client_name,
      ...(d.matter_id ? { matterId: d.matter_id } : {}),
      ...(saysPrivileged(d.start) ? { privileged: true as const } : {}),
    })),
  ];
  const more = members.length + people.length > NAME_LIMITS.people || clients.length > NAME_LIMITS.clients || matters.length > NAME_LIMITS.matters || documents.length > NAME_LIMITS.documents;
  return { entries, more: by === null && more };
}

/** The words of these names that people use for other things too. A document is known by its title, never by one word of it. */
export const ordinaryIn = (entries: readonly NameEntry[]): string[] =>
  [...new Set(entries.flatMap((e) => (e.kind === "document" || e.kind === "chat" ? [] : wordsOf(e.name).map((w) => w.fold))))].filter((w) => ORDINARY.has(w));

/** Everything the box needs to know before a word is typed. */
export const composerNames = () =>
  tryAsViewer(async (q, viewer): Promise<ComposerNames> => {
    const { entries, more } = await composerNamesOn(q, viewer);
    const { timeZone } = await calendarPrefsOn(q, viewer);
    // No integration can be connected yet; when one can, its id goes here and "email" gets its logo.
    return { entries, more, ordinary: ordinaryIn(entries), timeZone, connected: [], invoices: await seesBillingOn(q, viewer.firm.id) };
  });

/** The names that hold what's typed after an @. */
export const searchComposerNames = (text: string) => tryAsViewer(async (q, viewer) => ({ entries: (await composerNamesOn(q, viewer, text)).entries }));
