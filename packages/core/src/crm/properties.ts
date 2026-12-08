import { z } from "zod";
import { CONFLICTS_STATUSES, ENGAGEMENT_STATUSES, FEE_TERMS } from "./pipeline";

/*
 * What a person may type into a client's, a person's or a matter's property, and how it's written down: the
 * same rules in the editor (so a typo is caught before anything is sent) and on the server (so
 * nothing else gets in). Text is trimmed, and an emptied property is cleared, not saved as "".
 */

export type EditableObject = "client" | "person" | "matter";

/** A property's value as the database stores it in JSON: a firm's own numbers and amounts are numbers. */
export type PropertyValue = string | number | boolean | string[] | null;

export type Checked = { ok: true; value: PropertyValue } | { ok: false; message: string };

/** A plain check that catches typos; the address is the client's to get right. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const CONTACT_ROLES = ["primary_contact", "billing_contact", "decision_maker"] as const;
const NOT_A_ROLE = "Choose from Primary contact, Billing contact and Decision maker.";

const trimmed = z.string().transform((v) => v.trim());

/** Optional text: trimmed, cleared when empty, and no longer than the database allows. */
const text = (max: number, tooLong: string) =>
  z
    .union([trimmed, z.null()])
    .transform((v) => v || null)
    .refine((v) => v === null || v.length <= max, tooLong);

/** Required text, like a name. */
const named = (empty: string, max: number, tooLong: string) => trimmed.pipe(z.string().min(1, empty).max(max, tooLong));

const email = text(254, "Keep the email under 254 characters.").refine((v) => v === null || EMAIL.test(v), "Enter an email address like name@example.com.");

/** "https://www.Acme.example/about" is written "www.acme.example", as the firm's records keep it. */
const website = z
  .union([trimmed, z.null()])
  .transform((v) => (v ? v.toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "") || null : null))
  .refine((v) => v === null || (v.length <= 253 && DOMAIN.test(v)), "Enter a website like example.com.");

const NOT_A_MEMBER = "Choose someone in your firm.";
const member = z.union([z.uuid({ error: NOT_A_MEMBER }), z.null()], { error: NOT_A_MEMBER });

const day = z
  .union([trimmed, z.null()])
  .transform((v) => v || null)
  .refine((v) => v === null || (DAY.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)), "Enter a date like 2021-03-15.");

/** One of a list's values; the message names them all, in the order they're offered. */
const oneOf = (options: { value: string; label: string }[]) => {
  const labels = options.map((o) => o.label);
  const error = `Choose ${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}.`;
  return z.enum(options.map((o) => o.value) as [string, ...string[]], { error });
};

/** "1001.014", "2024-117", "ACME/7": what a firm files a matter under. */
const MATTER_NUMBER = /^[A-Za-z0-9][A-Za-z0-9./-]*$/;

const RULES: Record<EditableObject, Record<string, z.ZodType<PropertyValue>>> = {
  client: {
    name: named("Enter the client's name.", 200, "Keep the name under 200 characters."),
    email,
    phone: text(40, "Keep the phone number under 40 characters."),
    status: z.enum(["lead", "client", "former"], { error: "Choose Lead, Client or Former." }),
    responsible_id: member,
    originating_id: member,
    practice_area: text(80, "Keep the practice area under 80 characters."),
    domain: website,
    industry: text(80, "Keep the industry under 80 characters."),
    address: text(300, "Keep the address under 300 characters."),
    source: text(80, "Keep the source under 80 characters."),
    ai_consent: z.union([z.boolean(), z.null()], { error: "Choose Allowed, Declined or Not on file." }),
    client_since: day,
  },
  person: {
    first_name: named("Enter a first name.", 100, "Keep the first name under 100 characters."),
    last_name: text(100, "Keep the last name under 100 characters."),
    email,
    phone: text(40, "Keep the phone number under 40 characters."),
    title: text(120, "Keep the job title under 120 characters."),
    company: text(200, "Keep the company under 200 characters."),
    // Each role once, always in the same order, so two people who chose the same roles saved the same thing.
    client_roles: z
      .array(z.enum(CONTACT_ROLES, { error: NOT_A_ROLE }), { error: NOT_A_ROLE })
      .transform((roles) => CONTACT_ROLES.filter((r) => roles.includes(r))),
  },
  // A matter's status and stages aren't here: they move through its pipeline, which checks what each
  // stage needs. The conflict search's own columns are written only by running one.
  matter: {
    name: named("Give the matter a name.", 200, "Keep the name under 200 characters."),
    number: named("Give the matter a number.", 40, "Keep the number under 40 characters.").refine(
      (v) => MATTER_NUMBER.test(v),
      "Use letters, numbers, dots, slashes and dashes, starting with a letter or number.",
    ),
    practice_area: text(80, "Keep the practice area under 80 characters."),
    jurisdiction: text(120, "Keep the jurisdiction under 120 characters."),
    fee_terms: oneOf(FEE_TERMS).nullable(),
    lead_id: member,
    originating_id: member,
    engagement_status: oneOf(ENGAGEMENT_STATUSES),
    conflicts_status: oneOf(CONFLICTS_STATUSES),
  },
};

/** Whether a person may edit this property of this kind of record. */
export function isEditable(object: string, property: string): boolean {
  return (object === "client" || object === "person" || object === "matter") && Object.hasOwn(RULES[object], property);
}

/**
 * What can be set on many records at once, in the order Edit offers them. Not what tells one record
 * from another (names, numbers, emails, phones, websites, addresses), not a matter's conflicts (a
 * lawyer clears those one matter at a time), and not a matter's practice area, which picks its work
 * stages: Undo could put the area back but not the stages.
 */
export const BULK_PROPERTIES: Record<EditableObject, readonly string[]> = {
  client: ["status", "responsible_id", "originating_id", "practice_area", "industry", "source", "ai_consent", "client_since"],
  person: ["title", "company", "client_roles"],
  matter: ["lead_id", "originating_id", "jurisdiction", "fee_terms", "engagement_status"],
};

/** Whether this property can be set on many records at once. */
export const isBulkEditable = (object: string, property: string): boolean =>
  (object === "client" || object === "person" || object === "matter") && BULK_PROPERTIES[object].includes(property);

/** The value as it will be saved, or what to fix, in words for the person typing it. */
export function checkProperty(object: EditableObject, property: string, value: unknown): Checked {
  if (!isEditable(object, property)) return { ok: false, message: "This property can't be edited." };
  const parsed = RULES[object][property]!.safeParse(value);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, message: parsed.error.issues[0]!.message };
}
