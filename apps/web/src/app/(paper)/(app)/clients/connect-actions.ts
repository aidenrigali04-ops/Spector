"use server";

import { randomUUID } from "node:crypto";
import { CONTACT_ROLES } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { checkExtras, Extras, saveExtras } from "@/server/crm/paste";
import { personWithEmail } from "@/server/crm/people";
import { Where } from "@/server/crm/query";
import { viewOnlyWords } from "@/server/crm/view-only";
import { asViewer, row, rows, tryAsViewer } from "@/server/sql";

/*
 * A client's connected records, changed from its cards as in HubSpot: someone added to People
 * (found among the people with no client, or created), a contact's roles, someone taken off the
 * client (they stay in People), and a new matter. Anyone in the firm can; roles arrive with firm
 * setup. The page reads the record again after each.
 */

export type ContactRole = (typeof CONTACT_ROLES)[number];

/** Someone in People with no client, as the search lists them. */
export interface FoundPerson {
  id: string;
  name: string;
  title: string | null;
  company: string | null;
  email: string | null;
}

export interface NewPerson {
  clientId: string;
  firstName: string;
  lastName?: string;
  email?: string;
  phone?: string;
  title?: string;
  roles: ContactRole[];
  /** What was filled in from something pasted, and has no box in the form (Smart fill). */
  extras?: Extras;
}

export type PersonField = "firstName" | "lastName" | "email" | "phone" | "title";
export type PersonResult = { ok: true; id: string } | { ok: false; message: string; field?: PersonField };

export interface NewMatter {
  clientId: string;
  name: string;
  number: string;
  practiceArea: string | null;
  leadId: string;
}

export type MatterField = "name" | "number" | "leadId";
export type MatterResult = { ok: true; id: string } | { ok: false; message: string; field?: MatterField };

export type Done = { ok: true } | { ok: false; message: string };

const CLIENT_GONE = "This client was deleted, or you no longer have access to it.";
const PERSON_GONE = "This person was deleted, or you no longer have access to them.";
const CANT_SAVE = "That can't be saved. Check it and try again.";

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

/** Roles in the order the card shows them, each once. */
const ordered = (roles: readonly ContactRole[]) => CONTACT_ROLES.filter((r) => roles.includes(r));

const Roles = z.array(z.enum(CONTACT_ROLES)).max(CONTACT_ROLES.length);

/** The client, if it's still there for this person. */
async function liveClient(q: Queryable, firm: string, id: string) {
  return row<{ id: string; name: string }>(q, "select id, name from public.clients where workspace_id = $1 and id = $2 and deleted_at is null", [firm, id]);
}

/**
 * Up to 8 people with no client, as People lists them (someone whose client was deleted is at none):
 * those matching `query` by name, or, when it's empty, the latest added (the person someone just
 * put in People is the likeliest to be wanted next).
 */
export async function findPeople(query: string): Promise<FoundPerson[]> {
  return asViewer(async (q, viewer) => {
    const where = new Where();
    where.and(`workspace_id = ${where.p(viewer.firm.id)}`).and("record = 'person'").and("client_id is null");
    const searching = where.params.length;
    where.search(String(query).slice(0, 200), { matterNumbers: false });
    const order = where.params.length > searching ? "sort_name, id" : "created_at desc, id";
    const data = await rows<{ id: string; name: string; title: string | null; company: string | null; email: string | null }>(
      q,
      `select id, name, title, company, email from public.person_index ${where} order by ${order} limit 8`,
      where.params,
    );
    return data.map((p) => ({ id: p.id, name: p.name, title: p.title, company: p.company, email: p.email }));
  });
}

const Person = z.object({
  clientId: z.uuid(),
  firstName: z.string().trim().min(1, "Enter a first name.").max(100, "Keep the first name under 100 characters."),
  lastName: z.string().trim().max(100, "Keep the last name under 100 characters.").optional(),
  email: z
    .string()
    .trim()
    .max(320, "Keep the email address under 320 characters.")
    .refine((v) => !v || /^[^@\s]+@[^@\s]+$/.test(v), "Enter an email address, like name@example.com.")
    .optional(),
  phone: z.string().trim().max(40, "Keep the phone number under 40 characters.").optional(),
  title: z.string().trim().max(120, "Keep the title under 120 characters.").optional(),
  roles: Roles,
  extras: Extras.optional(),
});

const PERSON_FIELDS = new Set<string>(["firstName", "lastName", "email", "phone", "title"]);

/** Creates someone and adds them to the client. An email already in People points to that person. */
export async function addPerson(input: NewPerson): Promise<PersonResult> {
  const parsed = Person.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0]);
    return PERSON_FIELDS.has(field) ? { ok: false, message: issue.message, field: field as PersonField } : { ok: false, message: CANT_SAVE };
  }
  const v = parsed.data;
  // They're at this client: a company isn't theirs to have here.
  const extras = await checkExtras("person", v.extras ?? [], ["first_name", "last_name", "email", "phone", "title", "company"]);
  if (!extras.ok) return extras;
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<PersonResult> => {
    const firm = viewer.firm.id;
    if (!(await liveClient(q, firm, v.clientId))) return { ok: false, message: CLIENT_GONE };
    if (v.email) {
      const same = await personWithEmail(q, firm, v.email);
      if (same) return { ok: false, field: "email", message: await whereTheyAre(q, firm, same, v.clientId) };
    }
    const r = await q.query<{ id: string }>(
      `insert into public.people (workspace_id, client_id, first_name, last_name, email, phone, title, client_roles)
       values ($1, $2, $3, $4, $5, $6, $7, $8::text[]) returning id`,
      [firm, v.clientId, v.firstName, v.lastName || null, v.email || null, v.phone || null, v.title || null, ordered(v.roles)],
    );
    await saveExtras(q, "person", r.rows[0]!.id, extras.values);
    return { ok: true, id: r.rows[0]!.id };
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    if (error.code === "23503") return { ok: false, message: CLIENT_GONE };
    console.error("[spector] Could not add a person", error);
    return { ok: false, message: "Couldn't add the person. Try again." };
  }
  return data;
}

/**
 * Where someone already is, said so the person adding them knows what to do instead. A deleted
 * client is never named: they're at no client, as People lists them, and can be found above.
 */
async function whereTheyAre(q: Queryable, firm: string, someone: { name: string; clientId: string | null }, clientId: string): Promise<string> {
  const { name } = someone;
  if (someone.clientId === clientId) return `${name} is already a contact here, with this email.`;
  const at = someone.clientId ? await liveClient(q, firm, someone.clientId) : null;
  if (!at) return `${name} is already in People with this email. Find them above to add them.`;
  return `${name} has this email, and is a contact at ${at.name}.`;
}

const Link = z.object({ clientId: z.uuid(), personId: z.uuid(), roles: Roles });

/**
 * Moves someone to `clientId` if they're still at `from` (null: at no client), and says whether
 * they moved. Comparing with what was read means two people adding the same person can't both win.
 */
async function moveFrom(q: Queryable, firm: string, v: z.infer<typeof Link>, from: string | null): Promise<boolean> {
  const r = await q.query(
    `update public.people set client_id = $3, client_roles = $4::text[]
     where workspace_id = $1 and id = $2 and deleted_at is null and ${from ? "client_id = $5" : "client_id is null"}`,
    [firm, v.personId, v.clientId, ordered(v.roles), ...(from ? [from] : [])],
  );
  return (r.affectedRows ?? 0) > 0;
}

/**
 * Adds someone in People with no client to this one: someone whose client was deleted is at none,
 * as People lists them. Someone at another client stays there.
 */
export async function linkPerson(input: { clientId: string; personId: string; roles: ContactRole[] }): Promise<Done> {
  const parsed = Link.safeParse(input);
  if (!parsed.success) return { ok: false, message: CANT_SAVE };
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<Done | null> => {
    const firm = viewer.firm.id;
    if (!(await liveClient(q, firm, v.clientId))) return { ok: false, message: CLIENT_GONE };
    if (await moveFrom(q, firm, v, null)) return { ok: true };
    const person = await row<{ first_name: string; last_name: string | null; client_id: string | null; deleted_at: string | null }>(
      q,
      "select first_name, last_name, client_id, deleted_at from public.people where workspace_id = $1 and id = $2",
      [firm, v.personId],
    );
    if (!person || person.deleted_at) return { ok: false, message: PERSON_GONE };
    if (person.client_id === v.clientId) return { ok: true };
    const at = person.client_id ? await liveClient(q, firm, person.client_id) : null;
    if (at) return { ok: false, message: `${fullName(person.first_name, person.last_name)} is already a contact at ${at.name}.` };
    // Their client was deleted, or they were taken off one a moment ago: move them from where they were read.
    return (await moveFrom(q, firm, v, person.client_id)) ? { ok: true } : null;
  });
  const words = viewOnlyWords(error);
  if (words) return { ok: false, message: words };
  if (error) console.error("[spector] Could not add a person to a client", error);
  return data ?? { ok: false, message: "Couldn't add the person. Try again." };
}

const RolesChange = z.object({ clientId: z.uuid(), personId: z.uuid(), roles: Roles });

/** Sets a contact's roles at their client. */
export async function setContactRoles(input: { clientId: string; personId: string; roles: ContactRole[] }): Promise<Done> {
  const parsed = RolesChange.safeParse(input);
  if (!parsed.success) return { ok: false, message: CANT_SAVE };
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query(
      `update public.people set client_roles = $4::text[]
       where workspace_id = $1 and id = $2 and client_id = $3 and deleted_at is null`,
      [viewer.firm.id, v.personId, v.clientId, ordered(v.roles)],
    );
    return r.affectedRows ?? 0;
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not set a contact's roles", error);
    return { ok: false, message: "Couldn't change their roles. Try again." };
  }
  return data ? { ok: true } : { ok: false, message: "This person is no longer a contact at this client." };
}

const Unlink = z.object({ clientId: z.uuid(), personId: z.uuid() });

/** Takes someone off the client, and their roles with it. They stay in People. */
export async function unlinkPerson(input: { clientId: string; personId: string }): Promise<Done> {
  const parsed = Unlink.safeParse(input);
  if (!parsed.success) return { ok: false, message: CANT_SAVE };
  const v = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query("update public.people set client_id = null, client_roles = '{}' where workspace_id = $1 and id = $2 and client_id = $3", [
      viewer.firm.id,
      v.personId,
      v.clientId,
    ]);
    return r.affectedRows ?? 0;
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not take a person off a client", error);
    return { ok: false, message: "Couldn't remove them. Try again." };
  }
  return data ? { ok: true } : { ok: false, message: "This person is no longer a contact at this client." };
}

const Matter = z.object({
  clientId: z.uuid(),
  name: z.string().trim().min(1, "Give the matter a name.").max(200, "Keep the name under 200 characters."),
  number: z
    .string()
    .trim()
    .min(1, "Give the matter a number.")
    .max(40, "Keep the number under 40 characters.")
    .regex(/^[A-Za-z0-9][A-Za-z0-9./-]*$/, "Use letters, numbers, dots, slashes and dashes, starting with a letter or number."),
  practiceArea: z.string().trim().max(80, "Keep the practice area under 80 characters.").nullable(),
  leadId: z.uuid("Choose who leads the matter."),
});

const MATTER_FIELDS = new Set<string>(["name", "number", "leadId"]);

/**
 * Adds a matter for the client, in intake. It has an opened date once it enters Open. Its creator is on its team
 * (the database adds them). Who sees it at first is the firm's choice of new-matter access (open to the firm, or its
 * team only); its team and access settings change that afterwards.
 */
export async function createMatter(input: NewMatter): Promise<MatterResult> {
  const parsed = Matter.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0]);
    return MATTER_FIELDS.has(field) ? { ok: false, message: issue.message, field: field as MatterField } : { ok: false, message: CANT_SAVE };
  }
  const v = parsed.data;
  // No RETURNING: the new matter's read wall looks the row up, and the insert can't see itself yet.
  const id = randomUUID();
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<MatterResult> => {
    const firm = viewer.firm.id;
    if (!(await liveClient(q, firm, v.clientId))) return { ok: false, message: CLIENT_GONE };
    // Who sees it at first is the firm's choice (Settings → Firm): open to the firm, or to its team only.
    const inserted = await q.query(
      `insert into public.matters (id, workspace_id, client_id, name, number, practice_area, lead_id, status, access)
       select $1, $2, $3, $4, $5, $6, $7, 'intake', w.new_matter_access from public.workspaces w where w.id = $2`,
      [id, firm, v.clientId, v.name, v.number, v.practiceArea || null, v.leadId],
    );
    // Every member reads their own firm's row, so nothing inserted means the firm itself is gone.
    if (!inserted.affectedRows) return { ok: false, message: "Couldn't create the matter. Try again." };
    return { ok: true, id };
  });
  if (error) {
    if (error.code === "23505") return { ok: false, field: "number", message: `Matter ${v.number} already exists. Use another number.` };
    if (error.code === "23503" && `${error.message} ${error.detail ?? ""} ${error.constraint ?? ""}`.includes("lead_id")) {
      return { ok: false, field: "leadId", message: "That colleague is no longer at the firm. Choose another lead." };
    }
    if (error.code === "23503") return { ok: false, message: CLIENT_GONE };
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    if (error.code === "42501") return { ok: false, message: "Your role can't add matters. Ask an attorney, an admin or the owner." };
    console.error("[spector] Could not create a matter", error);
    return { ok: false, message: "Couldn't create the matter. Try again." };
  }
  return data;
}
