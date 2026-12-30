import "server-only";
import {
  buildRows,
  customName,
  customValueText,
  hubspotClientsAtOnce,
  importFields,
  IMPORT_LIMITS,
  isDay,
  mappingProblem,
  propertyOptions,
  shortDate,
  toRemember,
  type FileRow,
  type HubspotChosen,
  type ImportField,
  type PropertyValue,
} from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { HUBSPOT_HOST, type HubspotAccount } from "@/lib/integrations/hubspot";
import { call, rows, tryAsMember } from "@/server/sql";
import { addProperty } from "./custom-properties";
import { duplicateNames, firmPeople, HUBSPOT_FILE, importRefusal, liveProperties, MAX_IMPORT_COLUMNS, type ImportCounts, type ImportOutcome, type ImportResult } from "./imports";

/*
 * HubSpot's companies and contacts through the import a file takes (./imports): the same duplicate check, history and
 * Undo. Three things a file can't do: properties are made or restored first, a contact joins the client its company
 * became, and a match can be filled in without changing a value Spector has. It all happens or none of it does. A check
 * is the whole import, taken back, so what it says is what Bring in will do.
 *
 * Spector keeps which client or person each of HubSpot's records became (integration_links), so the next import knows
 * them by that, whatever either side calls them by then. It also keeps what HubSpot gave for them, and what was chosen
 * (integration_updates), for keeping them up to date (./hubspot-updates).
 */

/** New properties are kept together, so a firm can find and arrange what came from HubSpot. */
const GROUP = "From HubSpot";
/** How many of each kind of note an answer carries. The counts are of all of them. */
const LISTED = 200;

const Label = z.string().trim().min(1).max(80);
const Part = z
  .object({
    from: z.enum(["companies", "contacts"]),
    object: z.enum(["client", "person"]),
    headers: z.array(z.string().min(1).max(200)).min(1).max(MAX_IMPORT_COLUMNS),
    rows: z
      .array(z.object({ n: z.number().int().min(2).max(999_999), cells: z.array(z.string()) }))
      .min(1)
      .max(IMPORT_LIMITS.rows),
    mapping: z.record(z.string().max(200), z.string().max(60).nullable()),
    make: z.array(z.object({ header: z.string().max(200), label: Label, type: z.enum(["text", "number", "money", "date", "choice"]), options: z.array(z.string().max(400)).max(100) })).max(100),
    restore: z.array(z.string().max(60)).max(100),
    /** Each row's id in HubSpot, and for a contact its company's. */
    ids: z.array(z.string().regex(/^[\w-]{1,40}$/)),
    companies: z.array(z.string().max(40).nullable()).nullable(),
    /** Each column's property in HubSpot (columnSource), and what each lifecycle stage is here. */
    sources: z.array(z.string().regex(/^\w{0,250}$/)),
    stages: z.record(z.string().max(250), z.enum(["lead", "client", "former"])).refine((all) => Object.keys(all).length <= 200),
  })
  .refine(
    (p) =>
      (p.from === "contacts" || p.object === "client") &&
      p.ids.length === p.rows.length &&
      p.sources.length === p.headers.length &&
      new Set(p.ids).size === p.ids.length &&
      (p.companies === null || p.companies.length === p.rows.length) &&
      new Set(p.headers.map((h) => h.toLowerCase())).size === p.headers.length &&
      p.rows.every((r) => r.cells.length === p.headers.length),
  );
const Request = z.object({
  /** Whose records they are. Without it they come in, and aren't known by their ids next time. */
  account: z.object({ id: z.string().regex(/^\d{1,20}$/), host: z.string().regex(HUBSPOT_HOST) }).nullable(),
  /** A moment before they were read, by the database's clock (HubspotSetup.at): what changes in HubSpot after it is still to come. */
  readFrom: z.iso.datetime({ offset: true }),
  /** Companies before contacts, so each contact's client is there. */
  parts: z.array(Part).min(1).max(2),
  /** What happens to a record Spector has: fill in what's empty, leave it, or take HubSpot's values. */
  onMatch: z.enum(["fill", "skip", "update"]),
  dry: z.boolean(),
  /** One after a go they checked, that they haven't seen a check of. It's saved unless there's something to ask them. */
  onward: z.boolean().default(false),
});
export type HubspotImportPart = z.infer<typeof Part>;
export type HubspotImportRequest = z.input<typeof Request>;

/** A value Spector has that HubSpot has differently. */
export interface Differing {
  n: number;
  record: string | null;
  /** What Spector calls it. */
  header: string;
  spector: string;
  hubspot: string;
}

export interface HubspotPartResult {
  from: "companies" | "contacts";
  object: "client" | "person";
  run: string | null;
  counts: ImportCounts;
  /** Why rows weren't imported, at most 200 of each kind. */
  notes: (Pick<ImportOutcome, "n" | "outcome" | "reason" | "column" | "detail" | "record_name"> & { namesake: boolean })[];
  /** The rows left for the next go: new clients past what comes in at once, and the contacts at them. */
  waiting: number[];
  /** How many weren't brought in because someone else has their name: in Spector, or earlier in HubSpot's list. */
  namesakes: number;
  /** New records with the name of someone on the other side of a matter. Not looked for in a go they've checked. */
  adverse: { n: number; matter: string }[];
  differing: Differing[];
  differingCount: number;
  /** How many contacts joined a client. */
  joined: number;
  /** The names of the properties it made or restored. */
  properties: string[];
}
export interface HubspotResult {
  parts: HubspotPartResult[];
  /** How many new clients come in at once. */
  atOnce: number;
  /** Not a check, nor an onward go that came back to ask about a name. */
  saved: boolean;
}

/** Said to the person as it is. */
class Refused extends Error {
  readonly code = "SPREF";
}
const NOT_ALLOWED = "Only the firm's owners and admins add properties. Untick the new ones, or ask one of them to bring these in.";
const AS_SENT = "That can't be brought in as sent. Reload the page and try again.";

export type Raw = Omit<ImportResult, "rows"> & { rows: Omit<ImportOutcome, "record_name">[] };
/** A row, with the client or person it became before. */
export type Row = FileRow & { record?: string };

/**
 * Restores and makes the part's properties; its columns' properties once they're there, and what they're called. One that's
 * there by now is used as it is: the go before this one made it, or someone in the firm did.
 */
async function prepare(q: Queryable, firm: string, part: HubspotImportPart): Promise<{ mapping: Record<string, string | null>; made: string[] }> {
  const mapping = Object.fromEntries(part.headers.map((h) => [h, part.mapping[h] ?? null]));
  const made: string[] = [];
  if (part.restore.length) {
    const [there] = await rows<{ n: number }>(
      q,
      "select count(*)::int as n from public.property_definitions where workspace_id = $1 and object = $2 and key = any($3::text[]) and archived_at is null",
      [firm, part.object, part.restore],
    );
    const back = await rows<{ label: string }>(
      q,
      `update public.property_definitions set archived_at = null
       where workspace_id = $1 and object = $2 and key = any($3::text[]) and archived_at is not null returning label`,
      [firm, part.object, part.restore],
    );
    if (there!.n + back.length !== new Set(part.restore).size) throw new Refused(NOT_ALLOWED);
    made.push(...back.map((b) => b.label));
  }
  const live = part.make.length ? await liveProperties(q, firm, part.object) : [];
  for (const m of part.make) {
    if (!(m.header in mapping)) throw new Refused(AS_SENT);
    const same = live.find((d) => d.label.trim().toLowerCase() === m.label.trim().toLowerCase() && d.type === m.type);
    if (same) {
      mapping[m.header] = customName(same.key);
      continue;
    }
    const options = m.type === "choice" ? propertyOptions(m.options.map((label) => ({ label }))) : { ok: true as const, options: [] };
    if (!options.ok) throw new Refused(`${m.label}: ${options.message}`);
    const property = await addProperty(q, firm, { object: part.object, label: m.label, type: m.type, options: options.options, group: GROUP, description: null });
    if (!property) throw new Refused(NOT_ALLOWED);
    mapping[m.header] = customName(property.key);
    made.push(m.label);
  }
  return { mapping, made };
}

export const importRecords = (
  q: Queryable,
  firm: string,
  part: Pick<HubspotImportPart, "object" | "headers">,
  fileName: string,
  match: "skip" | "update",
  mapping: object,
  fileRows: Row[],
  dry: boolean,
) =>
  call<Raw>(q, "public.import_records($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb)", [
    part.object,
    firm,
    fileName,
    match,
    JSON.stringify(mapping),
    JSON.stringify(fileRows),
    dry,
    JSON.stringify(part.headers),
  ]);

/** The row a repeat repeats, from what import_records says of it ("Repeats row 14"). */
const repeats = (o: Pick<ImportOutcome, "reason" | "detail"> | undefined): number | null =>
  o?.reason === "duplicate_in_file" ? Number(/^Repeats row (\d+)$/.exec(o.detail ?? "")?.[1]) || null : null;

function withoutRows(part: HubspotImportPart, rows: ReadonlySet<number>): HubspotImportPart {
  const kept = <T,>(all: readonly T[]) => all.filter((_, i) => !rows.has(part.rows[i]!.n));
  return { ...part, rows: kept(part.rows), ids: kept(part.ids), companies: part.companies && kept(part.companies) };
}

/** The import trims what it saves, so a value here may have been saved with spaces around it, and have only those to lose. */
const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : v);
const isBlank = (v: unknown) => v === null || v === undefined || trimmed(v) === "";
const replacesOurs = (c: { before: unknown; after: unknown }) => !isBlank(c.before) && !(typeof c.before === "string" && trimmed(c.before) === trimmed(c.after));

/** A saved value as a person reads it. `people` names whoever at the firm a property may hold. */
export function said(field: ImportField | undefined, value: unknown, people?: ReadonlyMap<string, string>): string {
  if (field?.custom) return customValueText(field.custom, value, { day: shortDate, nameOf: (id) => people?.get(id) }) ?? "";
  if (field?.type === "person") return people?.get(String(value)) ?? "Former member";
  if (field?.type === "date" && isDay(String(value))) return shortDate(String(value));
  return field?.options?.find((o) => o.value === value)?.label ?? String(value);
}

/**
 * The rows with every value Spector already has put back in place of HubSpot's, so that updating fills in only what's
 * empty; and the values that differ. A dry run says which those are.
 */
function keepOurs(before: Raw, fileRows: Row[], fields: ReadonlyMap<string, ImportField>, headerOf: ReadonlyMap<string, string>) {
  const outcomes = new Map(before.rows.map((r) => [r.n, r]));
  const differing: (Omit<Differing, "record"> & { id: string | null; key: string })[] = [];
  const done = new Map<number, Row>();
  const keep = (row: Row): Row => {
    const o = outcomes.get(row.n);
    if (!o || "refused" in row) return row;
    // Another of HubSpot's records is this one. It's sent as that one again, so it's skipped as a repeat: with the first
    // changing nothing, its own values would be taken for an update.
    const first = done.get(repeats(o) ?? 0);
    if (first && "values" in first) return { ...row, values: first.values };
    const values = { ...row.values };
    for (const [key, change] of Object.entries(o.changes ?? {})) {
      if (!replacesOurs(change)) continue;
      const ours = trimmed(change.before);
      differing.push({ n: row.n, id: o.record_id, key, header: fields.get(key)?.label ?? headerOf.get(key) ?? key, spector: said(fields.get(key), ours), hubspot: said(fields.get(key), change.after) });
      values[key] = ours as PropertyValue;
    }
    return { ...row, values };
  };
  for (const row of fileRows) done.set(row.n, keep(row));
  return { kept: [...done.values()], differing };
}

/** What HubSpot calls each kind, one at a time. */
export const KIND = { companies: "company", contacts: "contact" } as const;

/**
 * A link whose client or person is still here, and theirs to see. Who's here is listed once and each link looked up in that:
 * joined to the links instead, straight after a big import, every client was read again for each of them.
 */
export const STILL_HERE = `(l.client_id in (select c.id from public.clients c where c.workspace_id = $1 and c.deleted_at is null)
  or l.person_id in (select p.id from public.people p where p.workspace_id = $1 and p.deleted_at is null))`;

/**
 * Which client or person each of these is, from the imports before this one. Only one they can open: someone else's import
 * may have made one they can't, and theirs goes on as if it hadn't. The newest, where one that was deleted is back.
 */
async function linkedRecords(q: Queryable, firm: string, account: HubspotAccount | null, object: "client" | "person", kind: "company" | "contact", ids: readonly string[]): Promise<Map<string, { record: string; name: string }>> {
  if (!account || !ids.length) return new Map();
  const found = await rows<{ outside_id: string; record: string; name: string }>(
    q,
    `select distinct on (l.outside_id) l.outside_id, r.id as record, ${object === "client" ? "r.name" : "r.first_name || coalesce(' ' || r.last_name, '')"} as name
     from public.integration_links l join public.${object === "client" ? "clients" : "people"} r on r.id = l.${object}_id and r.deleted_at is null
     where l.workspace_id = $1 and l.tool = 'hubspot' and l.account = $2 and l.kind = $3 and l.outside_id = any($4::text[])
     order by l.outside_id, l.created_at desc, l.id`,
    [firm, account.id, kind, ids],
  );
  return new Map(found.map((f) => [f.outside_id, { record: f.record, name: f.name }]));
}

/**
 * Keeps which client or person each of the part's records is, and what HubSpot gave for it. One they may only look at isn't
 * written on. `sent` is each row as HubSpot had it, and `differing` the values Spector kept its own of.
 */
async function keepLinks(q: Queryable, firm: string, account: HubspotAccount, part: HubspotImportPart, raw: Raw, sent: ReadonlyMap<number, Row>, differing: readonly { n: number; key: string }[]): Promise<void> {
  const byRow = new Map(raw.rows.map((r) => [r.n, r]));
  // Not one that only has the same name, or that couldn't be saved.
  const itself = (o: Raw["rows"][number] | undefined) => (o && (o.outcome === "created" || o.outcome === "updated" || o.reason === "duplicate" || o.reason === "unchanged") ? o : undefined);
  const kept = new Map<number, Set<string>>();
  for (const d of differing) kept.set(d.n, (kept.get(d.n) ?? new Set()).add(d.key));
  const links = part.rows.flatMap((r, i) => {
    const o = byRow.get(r.n);
    const is = itself(o) ?? itself(byRow.get(repeats(o) ?? 0));
    if (!is?.record_id) return [];
    const row = sent.get(r.n);
    const values = Object.entries(toRemember(row && "values" in row ? row.values : {}));
    // Spector has these now. The rest it only knows of: what an earlier import gave, if one did, is still what Spector's own
    // value is held against, so a change that isn't taken here is taken by the next check.
    const has = (key: string) => o === is && o.reason !== "duplicate" && !kept.get(r.n)?.has(key);
    return [
      {
        id: part.ids[i]!,
        record: is.record_id,
        made: o?.outcome === "created",
        taken: Object.fromEntries(values.filter(([key]) => has(key))),
        known: Object.fromEntries(values.filter(([key]) => !has(key))),
      },
    ];
  });
  if (!links.length) return;
  const theirs = "jsonb_to_recordset($4::jsonb) as x (id text, record uuid, made boolean, taken jsonb, known jsonb)";
  const mayWrite = part.object === "client" ? "x.record not in (select private.view_only_among('client', (select array_agg(y.record) from jsonb_to_recordset($4::jsonb) as y (record uuid))))" : "true";
  const params = [firm, account.id, KIND[part.from], JSON.stringify(links)];
  await q.query(
    `insert into public.integration_links (workspace_id, ${part.object}_id, tool, account, host, kind, outside_id, made, seen)
     select $1, x.record, 'hubspot', $2, $5, $3, x.id, x.made, x.known || x.taken from ${theirs} where ${mayWrite}`,
    [...params, account.host],
  );
  // One that was linked before isn't put in again (private.one_integration_link).
  await q.query(
    `update public.integration_links l set seen = x.known || l.seen || x.taken from ${theirs}
     where l.workspace_id = $1 and l.tool = 'hubspot' and l.account = $2 and l.kind = $3 and l.outside_id = x.id and l.${part.object}_id = x.record
       and l.seen is distinct from (x.known || l.seen || x.taken) and ${mayWrite}`,
    params,
  );
}

/** What the member chose for a kind, for the next changes to be read the same way. */
async function keepChosen(q: Queryable, firm: string, account: HubspotAccount, part: HubspotImportPart, mapping: Record<string, string>, readFrom: string): Promise<void> {
  // Someone keeps one HubSpot up to date: the one they bring in from.
  await q.query("delete from public.integration_updates where workspace_id = $1 and user_id = (select auth.uid()) and tool = 'hubspot' and account <> $2", [firm, account.id]);
  const chosen: HubspotChosen = {
    object: part.object,
    columns: part.headers.flatMap((h, i) => (mapping[h] ? [{ source: part.sources[i]!, key: mapping[h] }] : [])),
    stages: part.stages,
  };
  const read = "least($5::timestamptz, now()) - interval '5 minutes'";
  // They were read a while ago. Whoever keeps this account up to date looks again from then, as a check may have been past it.
  await q.query("select public.integration_updates_look_from($1, 'hubspot', $2, $3, least($4::timestamptz, now()) - interval '5 minutes')", [firm, account.id, part.from, readFrom]);
  // A stage left out this time was brought in before, or never was. What's new in one that was is still new: they've seen only
  // this time's stages.
  await q.query(
    `insert into public.integration_updates as u (workspace_id, tool, account, chosen, since)
     values ($1, 'hubspot', $2, jsonb_build_object($3::text, $4::jsonb || jsonb_build_object('at', ${read})), jsonb_build_object($3::text, ${read}))
     on conflict (workspace_id, user_id, tool, account) do update set
       chosen = u.chosen || jsonb_build_object($3::text, $4::jsonb || jsonb_build_object(
         'stages', coalesce(u.chosen -> $3 -> 'stages', '{}'::jsonb) || ($4::jsonb -> 'stages'),
         'at', case when coalesce(u.chosen -> $3 -> 'stages', '{}'::jsonb) - array(select jsonb_object_keys($4::jsonb -> 'stages')) = '{}'::jsonb
                    then to_jsonb(${read}) else coalesce(u.chosen -> $3 -> 'at', to_jsonb(${read})) end)),
       since = excluded.since || u.since,
       waiting = u.waiting - $3`,
    [firm, account.id, part.from, JSON.stringify(chosen), readFrom],
  );
}

/**
 * The rows that are, or may be, someone Spector has: those import_records matches to a record, by the same keys or because
 * they're linked, and any that repeats one of them. The rest are new, and only a firm's first import is nearly all new, so they aren't run twice.
 */
async function mayBeOurs(q: Queryable, firm: string, object: "client" | "person", fileRows: Row[]): Promise<Set<number>> {
  const linked = new Set(fileRows.flatMap((r) => (r.record ? [r.n] : [])));
  const sent = fileRows.flatMap((r) => ("refused" in r ? [] : [{ n: r.n, ...r.values }]));
  const ours =
    object === "client"
      ? "select private.import_match_keys(private.import_facts(c.kind::text, c.name, c.domain, c.email, c.phone)) as keys from public.clients c where c.workspace_id = $1 and c.deleted_at is null"
      : "select private.import_match_keys(private.import_facts('contact', p.first_name || coalesce(' ' || p.last_name, ''), null, p.email, p.phone)) as keys from public.people p where p.workspace_id = $1 and p.deleted_at is null";
  // As private.import_row_facts reads them: a client with no type is an organization.
  const theirs =
    object === "client"
      ? "private.import_match_keys(private.import_facts(coalesce(nullif(btrim(x.kind), ''), 'organization'), x.name, x.domain, x.email, x.phone))"
      : "private.import_match_keys(private.import_facts('contact', concat_ws(' ', btrim(x.first_name), btrim(x.last_name)), null, x.email, x.phone))";
  const keyed = await rows<{ n: number; keys: string[]; ours: boolean }>(
    q,
    // Each side's keys are made once and then joined. Looked up row by row, 200 records took 38 seconds in a firm of 600.
    `with ours as materialized (select distinct k from (${ours}) o, unnest(o.keys) k),
       theirs as materialized (
         select x.n, ${theirs} as keys
         from jsonb_to_recordset($2::jsonb) as x (n int, kind text, name text, domain text, first_name text, last_name text, email text, phone text))
     select t.n, t.keys, t.n in (select u.n from (select y.n, unnest(y.keys) as k from theirs y) u join ours on ours.k = u.k) as ours
     from theirs t`,
    [firm, JSON.stringify(sent)],
  );
  const withKey = new Map<string, (typeof keyed)[number][]>();
  for (const r of keyed) for (const k of r.keys) withKey.set(k, [...(withKey.get(k) ?? []), r]);
  const found = new Set<number>();
  const next = keyed.filter((r) => r.ours || linked.has(r.n));
  for (let r = next.pop(); r; r = next.pop()) {
    if (found.has(r.n)) continue;
    found.add(r.n);
    for (const k of r.keys) next.push(...(withKey.get(k) ?? []).filter((o) => !found.has(o.n)));
  }
  return found;
}

const emailOf = (row: FileRow | undefined) => (row && "values" in row ? String(row.values.email ?? "").trim().toLowerCase() : "");

const calledOf = (row: FileRow | undefined) => (row && "values" in row ? nameOf(row.values).trim().replace(/\s+/g, " ").toLowerCase() : "");

/** New records with the name of an adverse party on a matter the person can see, read before anything is saved. */
function onTheOtherSide(q: Queryable, firm: string, named: { n: number; name: string }[]) {
  return rows<{ n: number; matter: string }>(
    q,
    `select i.n, min(s.matter) as matter
     from unnest($2::int[], $3::text[]) as i (n, name)
     join (
       select private.import_folded(coalesce(c.name, p.first_name || coalesce(' ' || p.last_name, ''), mp.organization)) as folded, m.name as matter
       from public.matter_parties mp
       join public.matters m on m.id = mp.matter_id and m.deleted_at is null
       left join public.clients c on c.id = mp.client_id
       left join public.people p on p.id = mp.person_id
       where mp.workspace_id = $1 and mp.role = 'adverse_party' and mp.removed_at is null
     ) s on s.folded = private.import_folded(i.name)
     group by i.n`,
    [firm, named.map((x) => x.n), named.map((x) => x.name)],
  );
}

const nameOf = (values: Record<string, PropertyValue>) => String(values.name ?? [values.first_name, values.last_name].filter(Boolean).join(" "));

/** Each client's name that no other they can open has: import_records finds a person's client by its name. */
async function namesOfOne(q: Queryable, firm: string): Promise<Map<string, string>> {
  const named = await rows<{ id: string; name: string }>(
    q,
    `select x.id, x.name from (
       select c.id, c.name, count(*) over (partition by private.import_folded(c.name)) as alike
       from public.clients c where c.workspace_id = $1 and c.deleted_at is null) x
     where x.alike = 1`,
    [firm],
  );
  return new Map(named.map((c) => [c.id, c.name]));
}

/** Which client each HubSpot company is now, by its name. */
async function clientNames(q: Queryable, firm: string, part: HubspotImportPart, result: Raw): Promise<Map<string, string>> {
  const byRow = new Map(result.rows.map((r) => [r.n, r]));
  const recordOf = (n: number): string | null => {
    const o = byRow.get(n);
    return o?.record_id ?? byRow.get(repeats(o) ?? 0)?.record_id ?? null;
  };
  const names = await namesOfOne(q, firm);
  return new Map(
    part.rows.flatMap((r, i) => {
      const record = recordOf(r.n);
      const name = record ? names.get(record) : undefined;
      return name ? [[part.ids[i]!, name] as const] : [];
    }),
  );
}

/** The same, for companies that came in before: contacts can be brought in after their company. */
async function clientsBefore(q: Queryable, firm: string, account: HubspotAccount | null, companies: readonly string[]): Promise<Map<string, string>> {
  const linked = await linkedRecords(q, firm, account, "client", "company", companies);
  if (!linked.size) return new Map();
  const names = await namesOfOne(q, firm);
  return new Map([...linked].flatMap(([id, { record }]) => (names.has(record) ? [[id, names.get(record)!] as const] : [])));
}

/** What the parts before this one leave it: the client each company became, those that wait, and how many more come in. */
interface Before {
  clients: ReadonlyMap<string, string>;
  waiting: ReadonlySet<string>;
  room: number;
}

/** How many new clients come in at once: fewer the more names the firm has, deleted ones too, as the conflict search reads. */
async function clientsAtOnce(q: Queryable, firm: string): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `select ((select count(*) from public.clients where workspace_id = $1) + (select count(*) from public.people where workspace_id = $1)
       + (select count(*) from public.matter_parties where workspace_id = $1) + (select count(*) from public.name_aliases where workspace_id = $1))::int as n`,
    [firm],
  );
  return hubspotClientsAtOnce(rows[0]!.n);
}

/** Brings in one part, for real. */
async function bringIn(q: Queryable, firm: string, whole: HubspotImportPart, req: z.output<typeof Request>, before: Before): Promise<{ result: HubspotPartResult; raw: Raw; part: HubspotImportPart; waiting: string[]; room: number }> {
  let part = whole;
  const { mapping: wanted, made } = await prepare(q, firm, part);
  const [defs, members] = [await liveProperties(q, firm, part.object), await firmPeople(q, firm)];
  const fields = importFields(part.object, defs);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const mapping = Object.fromEntries(Object.entries(wanted).filter((e): e is [string, string] => e[1] !== null && byKey.has(e[1])));
  const problem = mappingProblem(part.object, mapping);
  if (problem || new Set(Object.values(mapping)).size !== Object.keys(mapping).length) throw new Refused(AS_SENT);
  const headerOf = new Map(Object.entries(mapping).map(([header, key]) => [key, header]));

  const linked = await linkedRecords(q, firm, req.account, part.object, KIND[part.from], part.ids);
  const companies = part.object === "person" ? [...new Set((part.companies ?? []).filter((c): c is string => c !== null && !before.clients.has(c)))] : [];
  const clients = new Map([...(await clientsBefore(q, firm, req.account, companies)), ...before.clients]);
  const withClient = new Set<number>();
  const calledHere = new Map<number, { id: string; name: string }>();
  let fileRows = buildRows({ headers: part.headers, rows: part.rows }, mapping, fields, members).map((row, i): Row => {
    if ("refused" in row) return row;
    const is = linked.get(part.ids[i]!);
    if (is) calledHere.set(row.n, { id: is.record, name: is.name });
    const known = is ? { ...row, record: is.record } : row;
    const company = part.object === "person" ? part.companies?.[i] : null;
    const client = company ? clients.get(company) : undefined;
    if (!client) return known;
    withClient.add(row.n);
    return { ...known, values: { ...row.values, client } };
  });
  const wait = new Set(part.object === "person" ? part.rows.flatMap((r, i) => (before.waiting.has(part.companies?.[i] ?? "") ? [r.n] : [])) : []);
  const maybe = part.object === "client" || req.onMatch === "fill" ? await mayBeOurs(q, firm, part.object, fileRows) : new Set<number>();
  let room = before.room;
  if (part.object === "client") {
    const fresh = fileRows.filter((r) => "values" in r && !maybe.has(r.n));
    for (const r of fresh.slice(room)) wait.add(r.n);
    room -= Math.min(room, fresh.length);
  }
  if (wait.size) {
    fileRows = fileRows.filter((r) => !wait.has(r.n));
    part = withoutRows(part, wait);
  }
  // As they came, before what Spector has is put in their place.
  const sent = new Map(fileRows.map((r) => [r.n, r]));
  const adverse = req.dry || req.onward ? await onTheOtherSide(q, firm, fileRows.flatMap((r) => ("refused" in r ? [] : [{ n: r.n, name: nameOf(r.values) }]))) : [];

  let differing: ReturnType<typeof keepOurs>["differing"] = [];
  if (req.onMatch === "fill") {
    const ours = fileRows.filter((r) => maybe.has(r.n));
    if (ours.length) {
      const asUpdate = await importRecords(q, firm, part, HUBSPOT_FILE[part.from], "update", mapping, ours, true);
      ({ kept: fileRows, differing } = keepOurs(asUpdate, fileRows, byKey, headerOf));
      // An import never renames anyone, and only a linked record can be matched under another name.
      const renamed = ours.flatMap((r) => {
        const here = calledHere.get(r.n);
        const there = "values" in r ? nameOf(r.values).trim() : "";
        return here && there && here.name.trim() !== there ? [{ n: r.n, id: here.id, key: "name", header: "Name", spector: here.name, hubspot: there }] : [];
      });
      differing = [...renamed, ...differing];
    }
  }
  const raw = await importRecords(q, firm, part, HUBSPOT_FILE[part.from], req.onMatch === "skip" ? "skip" : "update", mapping, fileRows, false);
  // Filling in never changes what Spector has. If it would, nothing is kept.
  if (req.onMatch === "fill" && raw.rows.some((r) => Object.values(r.changes ?? {}).some(replacesOurs))) throw new Error("Filling in would have changed a value");
  if (!req.dry && req.account) {
    await keepLinks(q, firm, req.account, part, raw, sent, differing);
    await keepChosen(q, firm, req.account, part, mapping, req.readFrom);
  }

  const shown = differing.slice(0, LISTED);
  const names = await duplicateNames(q, part.object, [...raw.rows, ...shown.map((d) => ({ reason: "duplicate", record_id: d.id }))]);
  const created = new Set(raw.rows.flatMap((r) => (r.outcome === "created" ? [r.n] : [])));
  // Someone else has their name: in Spector, or, for contacts who become clients, earlier in the list.
  const isNamesake = (r: Raw["rows"][number]): boolean => {
    if (r.reason === "ambiguous") return r.record_id !== null;
    if (part.object === "person") return false;
    const [here, there] = [sent.get(r.n), sent.get(repeats(r) ?? 0)];
    const [mine, first] = [emailOf(here), emailOf(there)];
    // Two that share only a website are HubSpot having one client twice, whatever each is called.
    return mine !== "" && first !== "" && mine !== first && calledOf(here) === calledOf(there);
  };
  const listed = (outcome: "skipped" | "refused") => raw.rows.filter((r) => r.outcome === outcome).slice(0, LISTED);
  return {
    raw,
    part,
    room,
    waiting: whole.rows.flatMap((r, i) => (wait.has(r.n) ? [whole.ids[i]!] : [])),
    result: {
      from: part.from,
      object: part.object,
      run: req.dry ? null : raw.run,
      counts: raw.counts,
      notes: [...listed("refused"), ...listed("skipped")].map((r) => ({
        n: r.n,
        outcome: r.outcome,
        reason: r.reason,
        column: r.column || null,
        detail: r.detail,
        namesake: isNamesake(r),
        record_name: (r.reason === "duplicate" && r.record_id && names.get(r.record_id)) || null,
      })),
      waiting: [...wait],
      namesakes: raw.rows.filter(isNamesake).length,
      adverse: adverse.filter((a) => created.has(a.n)),
      differing: shown.map(({ n, id, header, spector, hubspot }) => ({ n, header, spector, hubspot, record: (id && names.get(id)) || null })),
      differingCount: differing.length,
      joined: [...created].filter((n) => withClient.has(n)).length,
      properties: made,
    },
  };
}

/** Checks or brings in what the person chose from HubSpot, as this member, in one transaction. */
export async function importFromHubspot(
  input: unknown,
  member: { userId: string; firmId: string },
): Promise<{ ok: true; result: HubspotResult } | { ok: false; status: number; message: string }> {
  const parsed = Request.safeParse(input);
  if (!parsed.success) return { ok: false, status: 400, message: AS_SENT };
  const req = parsed.data;
  if (req.parts.length === 2 && (req.parts[0]!.from !== "companies" || req.parts[1]!.from !== "contacts")) return { ok: false, status: 400, message: AS_SENT };

  let checked: HubspotResult | null = null;
  const done = await tryAsMember(member.userId, async (q) => {
    const parts: HubspotPartResult[] = [];
    // Two at once would each make what the other is making. The database holds to that too (private.one_integration_link).
    if (!req.dry && req.account) {
      const [mine] = await rows<{ ok: boolean }>(q, "select pg_try_advisory_xact_lock(private.integration_lock($1, 'hubspot', $2)) as ok", [member.firmId, req.account.id]);
      if (!mine!.ok) throw new Refused("Someone in the firm is bringing these in from HubSpot right now. Wait a minute, then check again.");
    }
    const atOnce = await clientsAtOnce(q, member.firmId);
    // What was checked comes in, though the firm may have grown since.
    let before: Before = { clients: new Map(), waiting: new Set(), room: req.dry || req.onward ? atOnce : atOnce * 2 };
    for (const whole of req.parts) {
      const { result, raw, part, waiting, room } = await bringIn(q, member.firmId, whole, req, before);
      before = part.from === "companies" ? { clients: await clientNames(q, member.firmId, part, raw), waiting: new Set(waiting), room } : { ...before, room };
      parts.push(result);
    }
    if (req.dry || (req.onward && parts.some((p) => p.adverse.length))) {
      checked = { parts: parts.map((p) => ({ ...p, run: null })), atOnce, saved: false };
      // Leaving the transaction this way takes everything back.
      throw new Refused("checked");
    }
    return { parts, atOnce, saved: true };
  });
  if (checked) return { ok: true, result: checked };
  if (!done.error) return { ok: true, result: done.data };
  if (done.error.code === "SPREF") return { ok: false, status: 400, message: done.error.message };
  if (done.error.code === "42501" && /property_definitions/.test(done.error.message)) return { ok: false, status: 403, message: NOT_ALLOWED };
  // The database's own words: the firm's 100 properties.
  if (done.error.code === "23514" && !done.error.constraint) return { ok: false, status: 400, message: done.error.message };
  if (done.error.code === "23505" || done.error.code === "23514") return { ok: false, status: 400, message: "Someone changed the firm's properties just now. Reload the page and try again." };
  return importRefusal(done.error);
}
