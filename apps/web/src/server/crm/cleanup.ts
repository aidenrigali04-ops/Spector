import "server-only";
import type { CleanupFacts, CleanupInput, CleanupRead } from "@spector/brain";
import {
  alikeCompanies,
  alikePairs,
  alikePeople,
  CLEANUP_MAX,
  companyKeys,
  fold,
  personKeys,
  type Alike,
  type Cleanup,
  type CleanupItem,
  type CleanupRecord,
} from "@spector/core";
import type { SpectorDb } from "@spector/db";
import { aiFeatureOn } from "@/lib/ai-features";
import type { Member } from "@/lib/member";
import { clientsWhoDeclinedAi, peopleOfClientsWhoDeclinedAi, textsNamingWhoDeclinedAi } from "@/server/ai/consent";
import { rows } from "@/server/sql";
import { viewedAmong } from "./view-only";

/*
 * What Cleanup reads (M1, Slice 6): the firm's clients and people whose names look alike, companies written another way
 * than their client's name, and job titles of people with no role, read as whoever asked. Left out: a client who
 * declined AI use, their people and any record that names them, whoever this person can only look at, what Manage
 * duplicates lists already, and what the firm said is fine. A few of each go to Spector at once (packages/brain/src/features/clients/cleanup.ts).
 */

/** Whether the data quality list can look for more to clean up. */
export const canCleanUp = (): boolean => aiFeatureOn(process.env, "clients-cleanup");

/** Records read, of each kind: the first by name. A firm with more finds the rest once these are tidy. */
const SCAN = 5000;

interface ClientRow {
  id: string;
  name: string;
  domain: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  created_at: string;
}
interface PersonRow {
  id: string;
  first: string | null;
  last: string | null;
  email: string | null;
  phone: string | null;
  title: string | null;
  company: string | null;
  client_id: string | null;
  client_name: string | null;
  client_domain: string | null;
  no_role: boolean;
  created_at: string;
}

interface Pair {
  key: string;
  object: "client" | "person";
  how: Alike;
  a: CleanupRecord;
  b: CleanupRecord;
  facts: [CleanupFacts, CleanupFacts];
  clientIds: (string | null)[];
}
type Placed = PersonRow & { client_id: string; client_name: string };
type Company = Placed & { key: string; company: string };
type Role = Placed & { key: string; title: string };

export interface CleanupCandidates {
  pairs: Pair[];
  companies: Company[];
  roles: Role[];
  /** Whose records these are. */
  clientIds: string[];
  more: boolean;
}

const nameOf = (p: PersonRow) => [p.first, p.last].filter(Boolean).join(" ") || p.email || "Unnamed";
const shown = (p: PersonRow): CleanupRecord => ({ id: p.id, name: nameOf(p), detail: [p.title, p.client_name].filter(Boolean).join(" · ") || p.email });
/** What of a record could name another client, each on a line of its own. */
const clientSays = (c: ClientRow) => [c.name, c.domain, c.email].filter(Boolean).join("\n");
const personSays = (p: PersonRow) => [nameOf(p), p.company, p.title, p.email].filter(Boolean).join("\n");
const plain = (s: string | null) => fold(s ?? "").replace(/\s+/g, " ").trim();
const digits = (s: string | null) => (s ?? "").replace(/\D/g, "").slice(-10);
const same = (a: string | null, b: string | null) => plain(a) !== "" && plain(a) === plain(b);
const samePhone = (a: string | null, b: string | null) => digits(a).length >= 7 && digits(a) === digits(b);
/** The keys Manage duplicates pairs by (`private.import_keys`): such a pair is in its list, or was taken off it. */
const listed = (a: { email: string | null; phone: string | null }, b: { email: string | null; phone: string | null }, names: [string, string]) => same(...names) || same(a.email, b.email) || samePhone(a.phone, b.phone);
const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);
const at = (email: string | null) => email?.split("@")[1]?.trim().toLowerCase() || null;
const older = <T extends { created_at: string }>(a: T, b: T): [T, T] => (new Date(a.created_at) <= new Date(b.created_at) ? [a, b] : [b, a]);

export async function cleanupCandidates(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, looked: ReadonlySet<string>): Promise<CleanupCandidates> {
  const { firmId } = member;
  const [clients, people, notDuplicates, fine] = await db.asMember(member.userId, async (q) => [
    await rows<ClientRow>(q, `select id, name, domain, email, phone, address, created_at from public.clients where workspace_id = $1 and deleted_at is null order by name_folded, id limit ${SCAN}`, [firmId]),
    await rows<PersonRow>(
      q,
      `select p.id, p.first_name as first, p.last_name as last, p.email, p.phone, p.title, p.company, p.client_id, c.name as client_name, c.domain as client_domain, p.client_roles = '{}' as no_role, p.created_at
       from public.people p left join public.clients c on c.id = p.client_id and c.deleted_at is null
       where p.workspace_id = $1 and p.deleted_at is null order by p.name_folded, p.id limit ${SCAN}`,
      [firmId],
    ),
    await rows<{ low_id: string; high_id: string }>(q, "select low_id, high_id from public.duplicate_dismissals where workspace_id = $1", [firmId]),
    await rows<{ record_id: string; issue: string; value: unknown }>(q, "select record_id, issue, value from public.data_quality_dismissals where workspace_id = $1 and object = 'person' and issue in ('format:company', 'roles')", [firmId]),
  ]);
  const whose = [...new Set([...clients.map((c) => c.id), ...people.flatMap((p) => p.client_id ?? [])])];
  const [declined, theirs, naming, viewed] = await Promise.all([
    clientsWhoDeclinedAi(db, firmId, whose),
    peopleOfClientsWhoDeclinedAi(db, firmId, people.map((p) => p.id)),
    textsNamingWhoDeclinedAi(db, firmId, [...clients.map(clientSays), ...people.map(personSays)]),
    viewedAmong("client", whose),
  ]);
  const ours = clients.filter((c) => !declined.has(c.id) && !naming.has(clientSays(c)) && !viewed.has(c.id));
  const known = people.filter((p) => !theirs.has(p.id) && !naming.has(personSays(p)) && !(p.client_id && viewed.has(p.client_id)));

  const apart = new Set(notDuplicates.map((d) => pairKey(d.low_id, d.high_id)));
  const kept = new Map(fine.map((d) => [`${d.record_id}:${d.issue}`, d.value]));
  const clientFacts = (c: ClientRow): CleanupFacts => ({ name: c.name, website: c.domain, email: c.email, phone: c.phone, address: c.address });
  const personFacts = (p: PersonRow): CleanupFacts => ({ name: nameOf(p), job: p.title, client: p.client_name, company: p.company, email: p.email, phone: p.phone });

  const pairs: Pair[] = [
    ...alikePairs(ours, (c) => companyKeys(c.name), (a, b) => (listed(a, b, [a.name, b.name]) || same(a.domain, b.domain) ? null : alikeCompanies(a.name, b.name))).map(({ a: x, b: y, how }): Pair => {
      const [a, b] = older(x, y);
      const on = (c: ClientRow): CleanupRecord => ({ id: c.id, name: c.name, detail: c.domain ?? c.email });
      return { key: `client:${pairKey(a.id, b.id)}`, object: "client", how, a: on(a), b: on(b), facts: [clientFacts(a), clientFacts(b)], clientIds: [a.id, b.id] };
    }),
    // People at two clients aren't merged: they may be two people.
    ...alikePairs(known, personKeys, (a, b) =>
      (a.client_id && b.client_id && a.client_id !== b.client_id) || listed(a, b, [nameOf(a), nameOf(b)]) ? null : alikePeople(a, b, a.client_id !== null && a.client_id === b.client_id),
    ).map(({ a: x, b: y, how }): Pair => {
      const [a, b] = older(x, y);
      return { key: `person:${pairKey(a.id, b.id)}`, object: "person", how, a: shown(a), b: shown(b), facts: [personFacts(a), personFacts(b)], clientIds: [a.client_id, b.client_id] };
    }),
  ].filter((p) => !looked.has(p.key) && !apart.has(p.key.slice(p.key.indexOf(":") + 1)));

  const placed = known.filter((p): p is Placed => p.client_id !== null && p.client_name !== null);
  const companies = placed.flatMap((p): Company[] => {
    const { company, client_name: name, client_domain: domain } = p;
    if (!company?.trim() || same(company, name) || kept.get(`${p.id}:format:company`) === company) return [];
    return alikeCompanies(company, name) || (domain && at(p.email) === domain.toLowerCase()) ? [{ ...p, company, key: `company:${p.id}` }] : [];
  }).filter((p) => !looked.has(p.key));
  const roles = placed.flatMap((p): Role[] => (p.no_role && p.title?.trim() && !kept.has(`${p.id}:roles`) ? [{ ...p, title: p.title, key: `role:${p.id}` }] : [])).filter((p) => !looked.has(p.key));

  // The surest pairs first, of either kind.
  const first = { pairs: inTurn(pairs), companies: companies.slice(0, CLEANUP_MAX), roles: roles.slice(0, CLEANUP_MAX) };
  return {
    ...first,
    clientIds: [...new Set([...first.pairs.flatMap((p) => p.clientIds), ...first.companies.map((p) => p.client_id), ...first.roles.map((p) => p.client_id)].filter((id) => id !== null))],
    more: [pairs, companies, roles].some((all) => all.length > CLEANUP_MAX),
  };
}

/** Clients' pairs and people's by turns, so a long list of one doesn't keep the other waiting. */
function inTurn(pairs: readonly Pair[]): Pair[] {
  const [c, p] = [pairs.filter((x) => x.object === "client"), pairs.filter((x) => x.object === "person")];
  const turns = Array.from({ length: Math.max(c.length, p.length) }, (_, i) => [c[i], p[i]]).flat();
  return turns.filter((x) => x !== undefined).slice(0, CLEANUP_MAX);
}

export const cleanupInput = ({ pairs, companies, roles }: CleanupCandidates): Pick<CleanupInput, "pairs" | "companies" | "jobs"> => ({
  pairs: pairs.map(({ object, how, facts: [a, b] }) => ({ of: object, how, a, b })),
  companies: companies.map((p) => ({ written: p.company, client: p.client_name, at: at(p.email), website: p.client_domain })),
  jobs: roles.map((p) => p.title),
});

const placedAt = (p: Placed & { key: string }) => ({ key: p.key, person: shown(p), client: { id: p.client_id, name: p.client_name } });

/** What Spector named, as proposals about the records it was read from. */
export function cleanupFound({ pairs, companies, roles, more }: CleanupCandidates, read: Extract<CleanupRead, { status: "read" }>): Cleanup {
  const items: CleanupItem[] = [
    ...read.pairs.map(({ at: i, why }): CleanupItem => ({ kind: "duplicate", key: pairs[i]!.key, object: pairs[i]!.object, a: pairs[i]!.a, b: pairs[i]!.b, why })),
    ...read.companies.map((i): CleanupItem => ({ kind: "company", ...placedAt(companies[i]!), from: companies[i]!.company })),
    ...read.jobs.map(({ at: i, role }): CleanupItem => ({ kind: "role", ...placedAt(roles[i]!), title: roles[i]!.title, role })),
  ];
  return { items, looked: [...pairs, ...companies, ...roles].map((x) => x.key), more };
}
