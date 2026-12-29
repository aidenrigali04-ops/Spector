import "server-only";
import { checkCustomValue, checkProperty, customKey, customName, type Checked, type CustomProperty, type EditableObject, type LogField, type PropertyValue } from "@spector/core";
import type { SpectorDb } from "@spector/db";
import type { Member } from "@/lib/member";
import { row, rows } from "../sql";
import { firmProperties } from "./custom-properties";
import type { RecordRef } from "./timeline";

/*
 * What reading a call's or a meeting's notes as they're logged needs beside them (packages/brain/src/features/clients/log.ts):
 * who it was with and what it's about, in words, and the properties the notes may change, each with what it holds. Read
 * as the person logging it, so nothing behind a wall is here.
 */

/**
 * Facts someone says on a call. Never AI use, a status or a stage, who is responsible or can open a record, fees or
 * billing: those are decisions, and are made where they're made now. A new property isn't one of these until it's added.
 */
const FACTS: Record<EditableObject, readonly { property: string; label: string; type: LogField["type"] }[]> = {
  client: [
    { property: "email", label: "Email", type: "email" },
    { property: "phone", label: "Phone", type: "phone" },
    { property: "address", label: "Address", type: "text" },
    { property: "domain", label: "Website", type: "website" },
    { property: "industry", label: "Industry", type: "text" },
  ],
  person: [
    { property: "email", label: "Email", type: "email" },
    { property: "phone", label: "Phone", type: "phone" },
    { property: "title", label: "Job title", type: "text" },
    { property: "company", label: "Company", type: "text" },
  ],
  matter: [{ property: "jurisdiction", label: "Jurisdiction", type: "text" }],
};

/** People at the client whose names are given, and those named in the notes whose properties may change. */
const CONTACTS = 40;
const NAMED = 3;

export interface LogAbout {
  target: RecordRef;
  matterId: string | null;
  personId: string | null;
}

export interface LogPage {
  /** "Matter 2026-0001 Bellhaven contract dispute", "Marcus Hale", or null for each that it isn't about. */
  client: string | null;
  matter: string | null;
  person: string | null;
  contacts: string[];
  fields: LogField[];
  /** Every client whose name, or whose contact's, is in what's read. */
  clientIds: string[];
  matterId: string | null;
  zone: string;
}

type Held = Record<string, PropertyValue> & { id: string; name: string; properties: Record<string, PropertyValue> | null };
type HeldPerson = Held & { client: string | null };

const PERSON = `p.id::text as id, concat_ws(' ', p.first_name, p.last_name) as name, p.client_id::text as client, p.email, p.phone, p.title, p.company, p.properties`;

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Whether the notes name them, by a first or a last name. */
const isNamed = (name: string, notes: string) => name.split(/\s+/).some((part) => part.length > 2 && ` ${notes} `.includes(` ${flat(part)} `));

function fieldsOf(object: EditableObject, of: string, held: Held, own: readonly CustomProperty[]): LogField[] {
  const field = (property: string, label: string, type: LogField["type"], now: PropertyValue | undefined, options?: LogField["options"]): LogField => ({ key: `${object}:${held.id}:${property}`, object, id: held.id, property, label, of, type, now: now ?? null, ...(options ? { options } : {}) });
  return [
    ...FACTS[object].map((f) => field(f.property, f.label, f.type, held[f.property])),
    // Someone at the firm isn't said in words that can be checked.
    ...own.flatMap((d) => (d.archived || d.type === "person" ? [] : [field(customName(d.key), d.label, d.type, held.properties?.[d.key], d.type === "choice" ? d.options.filter((o) => !o.archived).map(({ value, label }) => ({ value, label })) : undefined)])),
  ];
}

/** Null when the record, the matter or the person isn't there, or isn't theirs to open: said alike. */
export async function logPage(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, about: LogAbout, notes: string): Promise<LogPage | null> {
  const [ofClient, ofPerson, ofMatter] = await Promise.all([firmProperties("client"), firmProperties("person"), firmProperties("matter")]);
  return db.asMember(member.userId, async (q) => {
    const personId = about.target.object === "person" ? about.target.id : about.personId;
    const matterId = about.target.object === "matter" ? about.target.id : about.matterId;
    const person = personId ? await row<HeldPerson>(q, `select ${PERSON} from public.people p where p.workspace_id = $1 and p.id = $2 and p.deleted_at is null`, [member.firmId, personId]) : null;
    const matter = matterId
      ? await row<Held & { client: string; label: string }>(
          q,
          `select m.id::text as id, m.name, m.client_id::text as client, concat_ws(' ', 'Matter', m.number, m.name) as label, m.jurisdiction, m.properties
           from public.matters m where m.workspace_id = $1 and m.id = $2 and m.deleted_at is null`,
          [member.firmId, matterId],
        )
      : null;
    if ((personId && !person) || (matterId && !matter)) return null;
    const clientId = about.target.object === "client" ? about.target.id : (matter?.client ?? person?.client ?? null);
    const client = clientId
      ? await row<Held>(q, "select c.id::text as id, c.name, c.email, c.phone, c.address, c.domain, c.industry, c.properties from public.clients c where c.workspace_id = $1 and c.id = $2 and c.deleted_at is null", [member.firmId, clientId])
      : null;
    if (about.target.object === "client" && (!client || (matter && matter.client !== client.id))) return null;
    const firm = await row<{ zone: string }>(q, "select timezone as zone from public.workspaces where id = $1", [member.firmId]);
    const contacts = client
      ? await rows<HeldPerson>(q, `select ${PERSON} from public.people p where p.workspace_id = $1 and p.client_id = $2 and p.deleted_at is null order by p.id = $3::uuid desc nulls last, p.first_name, p.id limit ${CONTACTS}`, [member.firmId, client.id, personId])
      : [];
    const said = flat(notes);
    const others = contacts.filter((c) => c.id !== person?.id);
    const people = [...(person ? [person] : []), ...others.filter((c) => isNamed(c.name, said)).slice(0, NAMED)];
    return {
      client: client?.name ?? null,
      matter: matter?.label ?? null,
      person: person?.name ?? null,
      contacts: others.map((c) => c.name),
      fields: [
        ...people.flatMap((p) => fieldsOf("person", p.name, p, ofPerson)),
        ...(client ? fieldsOf("client", client.name, client, ofClient) : []),
        ...(matter ? fieldsOf("matter", matter.label, matter, ofMatter) : []),
      ],
      clientIds: [...new Set([client?.id, matter?.client, person?.client].filter((id): id is string => Boolean(id)))],
      matterId: matter?.id ?? null,
      zone: firm!.zone,
    };
  });
}

/** Whether a value for it would be taken, by the same rules as one typed on the record. */
export async function logCheck(): Promise<(field: Pick<LogField, "object" | "property">, value: PropertyValue) => Checked> {
  const own = { client: await firmProperties("client"), person: await firmProperties("person"), matter: await firmProperties("matter") };
  return ({ object, property }, value) => {
    if (FACTS[object].some((f) => f.property === property)) return checkProperty(object, property, value);
    const key = customKey(property);
    const def = key ? own[object].find((d) => d.key === key && d.type !== "person") : undefined;
    return def ? checkCustomValue(def, value) : { ok: false, message: "This property can't be changed here." };
  };
}
