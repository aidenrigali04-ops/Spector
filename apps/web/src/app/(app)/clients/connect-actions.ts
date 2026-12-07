"use server";

import { CONTACT_ROLES, searchFilter, zonedParts } from "@specter/core";
import { z } from "zod";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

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
async function liveClient(supabase: Awaited<ReturnType<typeof createSupabase>>, firm: string, id: string) {
  const { data, error } = await supabase.from("clients").select("id, name").eq("workspace_id", firm).eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Up to 8 people with no client, as People lists them (someone whose client was deleted is at none):
 * those matching `query` by name, or, when it's empty, the latest added (the person someone just
 * put in People is the likeliest to be wanted next).
 */
export async function findPeople(query: string): Promise<FoundPerson[]> {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  let request = supabase
    .from("person_index")
    .select("id, name, title, company, email")
    .eq("workspace_id", viewer.firm.id)
    .eq("record", "person")
    .is("client_id", null)
    .limit(8);
  const filter = searchFilter(String(query).slice(0, 200), { matterNumbers: false });
  request = filter ? request.or(filter).order("sort_name").order("id") : request.order("created_at", { ascending: false }).order("id");
  const { data, error } = await request;
  if (error) throw error;
  return data.map((p) => ({ id: p.id!, name: p.name!, title: p.title, company: p.company, email: p.email }));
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
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;
  if (!(await liveClient(supabase, firm, v.clientId))) return { ok: false, message: CLIENT_GONE };

  if (v.email) {
    const same = await sameEmail(supabase, firm, v.email);
    if (same) return { ok: false, field: "email", message: await whereTheyAre(supabase, firm, same, v.clientId) };
  }

  const { data, error } = await supabase
    .from("people")
    .insert({
      workspace_id: firm,
      client_id: v.clientId,
      first_name: v.firstName,
      last_name: v.lastName || null,
      email: v.email || null,
      phone: v.phone || null,
      title: v.title || null,
      client_roles: ordered(v.roles),
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23503") return { ok: false, message: CLIENT_GONE };
    console.error("[specter] Could not add a person", error);
    return { ok: false, message: "Couldn't add the person. Try again." };
  }
  return { ok: true, id: data.id };
}

type Someone = { first_name: string; last_name: string | null; client_id: string | null };

/** Someone in People with this email, whatever its case. */
async function sameEmail(supabase: Awaited<ReturnType<typeof createSupabase>>, firm: string, email: string): Promise<Someone | null> {
  // ilike narrows (PostgREST reads * as %), and the exact match is checked here.
  const pattern = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data, error } = await supabase
    .from("people")
    .select("first_name, last_name, client_id, email")
    .eq("workspace_id", firm)
    .is("deleted_at", null)
    .ilike("email", pattern)
    .limit(5);
  if (error) throw error;
  return data.find((p) => p.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

/**
 * Where someone already is, said so the person adding them knows what to do instead. A deleted
 * client is never named: they're at no client, as People lists them, and can be found above.
 */
async function whereTheyAre(supabase: Awaited<ReturnType<typeof createSupabase>>, firm: string, someone: Someone, clientId: string): Promise<string> {
  const name = fullName(someone.first_name, someone.last_name);
  if (someone.client_id === clientId) return `${name} is already a contact here, with this email.`;
  const at = someone.client_id ? await liveClient(supabase, firm, someone.client_id) : null;
  if (!at) return `${name} is already in People with this email. Find them above to add them.`;
  return `${name} has this email, and is a contact at ${at.name}.`;
}

const Link = z.object({ clientId: z.uuid(), personId: z.uuid(), roles: Roles });

/**
 * Moves someone to `clientId` if they're still at `from` (null: at no client), and says whether
 * they moved. Comparing with what was read means two people adding the same person can't both win.
 */
async function moveFrom(supabase: Awaited<ReturnType<typeof createSupabase>>, firm: string, v: z.infer<typeof Link>, from: string | null): Promise<boolean> {
  const request = supabase
    .from("people")
    .update({ client_id: v.clientId, client_roles: ordered(v.roles) })
    .eq("workspace_id", firm)
    .eq("id", v.personId)
    .is("deleted_at", null);
  const { data, error } = await (from ? request.eq("client_id", from) : request.is("client_id", null)).select("id");
  if (error) throw error;
  return data.length > 0;
}

/**
 * Adds someone in People with no client to this one: someone whose client was deleted is at none,
 * as People lists them. Someone at another client stays there.
 */
export async function linkPerson(input: { clientId: string; personId: string; roles: ContactRole[] }): Promise<Done> {
  const parsed = Link.safeParse(input);
  if (!parsed.success) return { ok: false, message: CANT_SAVE };
  const v = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;
  if (!(await liveClient(supabase, firm, v.clientId))) return { ok: false, message: CLIENT_GONE };
  try {
    if (await moveFrom(supabase, firm, v, null)) return { ok: true };

    const { data: person, error } = await supabase.from("people").select("first_name, last_name, client_id, deleted_at").eq("workspace_id", firm).eq("id", v.personId).maybeSingle();
    if (error) throw error;
    if (!person || person.deleted_at) return { ok: false, message: PERSON_GONE };
    if (person.client_id === v.clientId) return { ok: true };
    const at = person.client_id ? await liveClient(supabase, firm, person.client_id) : null;
    if (at) return { ok: false, message: `${fullName(person.first_name, person.last_name)} is already a contact at ${at.name}.` };
    // Their client was deleted, or they were taken off one a moment ago: move them from where they were read.
    if (await moveFrom(supabase, firm, v, person.client_id)) return { ok: true };
  } catch (error) {
    console.error("[specter] Could not add a person to a client", error);
  }
  return { ok: false, message: "Couldn't add the person. Try again." };
}

const RolesChange = z.object({ clientId: z.uuid(), personId: z.uuid(), roles: Roles });

/** Sets a contact's roles at their client. */
export async function setContactRoles(input: { clientId: string; personId: string; roles: ContactRole[] }): Promise<Done> {
  const parsed = RolesChange.safeParse(input);
  if (!parsed.success) return { ok: false, message: CANT_SAVE };
  const v = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase
    .from("people")
    .update({ client_roles: ordered(v.roles) })
    .eq("workspace_id", viewer.firm.id)
    .eq("id", v.personId)
    .eq("client_id", v.clientId)
    .is("deleted_at", null)
    .select("id");
  if (error) {
    console.error("[specter] Could not set a contact's roles", error);
    return { ok: false, message: "Couldn't change their roles. Try again." };
  }
  return data.length ? { ok: true } : { ok: false, message: "This person is no longer a contact at this client." };
}

const Unlink = z.object({ clientId: z.uuid(), personId: z.uuid() });

/** Takes someone off the client, and their roles with it. They stay in People. */
export async function unlinkPerson(input: { clientId: string; personId: string }): Promise<Done> {
  const parsed = Unlink.safeParse(input);
  if (!parsed.success) return { ok: false, message: CANT_SAVE };
  const v = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase
    .from("people")
    .update({ client_id: null, client_roles: [] })
    .eq("workspace_id", viewer.firm.id)
    .eq("id", v.personId)
    .eq("client_id", v.clientId)
    .select("id");
  if (error) {
    console.error("[specter] Could not take a person off a client", error);
    return { ok: false, message: "Couldn't remove them. Try again." };
  }
  return data.length ? { ok: true } : { ok: false, message: "This person is no longer a contact at this client." };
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

/** Opens a matter for the client, in intake, on today's date in the firm's time zone. */
export async function createMatter(input: NewMatter): Promise<MatterResult> {
  const parsed = Matter.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0]);
    return MATTER_FIELDS.has(field) ? { ok: false, message: issue.message, field: field as MatterField } : { ok: false, message: CANT_SAVE };
  }
  const v = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;
  if (!(await liveClient(supabase, firm, v.clientId))) return { ok: false, message: CLIENT_GONE };
  const { data, error } = await supabase
    .from("matters")
    .insert({
      workspace_id: firm,
      client_id: v.clientId,
      name: v.name,
      number: v.number,
      practice_area: v.practiceArea || null,
      lead_id: v.leadId,
      status: "intake",
      opened_on: zonedParts(new Date(), viewer.firm.timezone).date,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return { ok: false, field: "number", message: `Matter ${v.number} already exists. Use another number.` };
    if (error.code === "23503" && `${error.message} ${error.details}`.includes("lead_id")) {
      return { ok: false, field: "leadId", message: "That colleague is no longer at the firm. Choose another lead." };
    }
    if (error.code === "23503") return { ok: false, message: CLIENT_GONE };
    console.error("[specter] Could not create a matter", error);
    return { ok: false, message: "Couldn't create the matter. Try again." };
  }
  return { ok: true, id: data.id };
}
