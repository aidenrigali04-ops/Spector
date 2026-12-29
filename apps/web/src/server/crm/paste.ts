import "server-only";
import { checkCustomValue, checkProperty, customKey, customName, type Checked, type PasteField, type PropertyValue } from "@spector/core";
import type { Queryable, SpectorDb } from "@spector/db";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import type { Member } from "@/lib/member";
import { call, row } from "../sql";
import { firmProperties } from "./custom-properties";

/*
 * What reading something pasted needs beside it (packages/brain/src/features/clients/paste.ts), when a client or a person
 * is added from an email signature, a letterhead or an engagement letter: the properties it may fill in, and who may ask.
 * And the save of what the form has no box for. Which clients in it said no to AI use is in ../ai/consent.
 */

export type PasteObject = "client" | "person";

/** Whether adding a client or a person can start from something pasted. */
export const canPaste = (): boolean => aiFeatureOn(process.env, "clients-paste");

const KINDS = [{ value: "organization", label: "Organization" }, { value: "person", label: "Person" }] as const;

/**
 * What such a text says of someone. Never AI use, a status, who is responsible or can open a record, fees or billing:
 * those are decisions, made where they're made now, and an amount of money in a letter is most often a fee. A new
 * property isn't one of these until it's added.
 */
const FACTS: Record<PasteObject, readonly Pick<PasteField, "property" | "label" | "type" | "options">[]> = {
  client: [
    { property: "kind", label: "Type", type: "choice", options: KINDS },
    { property: "name", label: "Name", type: "text" },
    { property: "email", label: "Email", type: "email" },
    { property: "phone", label: "Phone", type: "phone" },
    { property: "address", label: "Address", type: "text" },
    { property: "domain", label: "Website", type: "website" },
    { property: "industry", label: "Industry", type: "text" },
  ],
  person: [
    { property: "first_name", label: "First name", type: "text" },
    { property: "last_name", label: "Last name", type: "text" },
    { property: "email", label: "Email", type: "email" },
    { property: "phone", label: "Phone", type: "phone" },
    { property: "title", label: "Job title", type: "text" },
    { property: "company", label: "Company", type: "text" },
  ],
};

type Check = (property: string, value: PropertyValue) => Checked;

/** What one of them may have, and whether a value for it would be taken, by the same rules as one that's typed. */
export async function pasteFields(object: PasteObject): Promise<{ fields: PasteField[]; check: Check }> {
  // Someone at the firm isn't said in words that can be checked.
  const own = (await firmProperties(object)).filter((d) => !d.archived && d.type !== "person" && d.type !== "money");
  const field = (f: Omit<PasteField, "key" | "of" | "now">): PasteField => ({ key: f.property, of: "the new record", now: null, ...f });
  return {
    fields: [
      ...FACTS[object].map(field),
      ...own.flatMap((d) => (d.type === "person" ? [] : [field({ property: customName(d.key), label: d.label, type: d.type, ...(d.type === "choice" ? { options: d.options.filter((o) => !o.archived).map(({ value, label }) => ({ value, label })) } : {}) })])),
    ],
    check: (property, value) => {
      if (object === "client" && property === "kind") return KINDS.some((k) => k.value === value) ? { ok: true, value } : { ok: false, message: "Choose Organization or Person." };
      if (FACTS[object].some((f) => f.property === property)) return checkProperty(object, property, value);
      const def = own.find((d) => d.key === customKey(property));
      return def ? checkCustomValue(def, value) : { ok: false, message: "This property can't be filled in here." };
    },
  };
}

/** Whether they can open the client someone is added to. */
export async function opensClient(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, id: string): Promise<boolean> {
  return (await db.asMember(member.userId, (q) => row(q, "select 1 from public.clients where workspace_id = $1 and id = $2 and deleted_at is null", [member.firmId, id]))) !== null;
}

/* ───────────────────────────── saving what the form has no box for ───────────────────────────── */

/** Values that go with a new client or person, beside the ones its form sends itself. */
export const Extras = z.array(z.object({ property: z.string().max(80), value: z.union([z.string().max(2000), z.number()]) }).strict()).max(60);
export type Extras = z.infer<typeof Extras>;

/** Each as it will be saved, or what to say. `form` lists what the form sends itself. */
export async function checkExtras(object: PasteObject, extras: Extras, form: readonly string[]): Promise<{ ok: true; values: Extras } | { ok: false; message: string }> {
  if (!extras.length) return { ok: true, values: [] };
  const { fields, check } = await pasteFields(object);
  const values: Extras = [];
  for (const { property, value } of extras) {
    const field = form.includes(property) ? undefined : fields.find((f) => f.property === property);
    if (!field) return { ok: false, message: "A property you filled in was removed. Leave it out, then try again." };
    const checked = check(property, value);
    if (!checked.ok) return { ok: false, message: `${field.label}: ${checked.message}` };
    if (typeof checked.value === "string" || typeof checked.value === "number") values.push({ property, value: checked.value });
  }
  return { ok: true, values };
}

/** Saves them on a record made in the same transaction. One that has a value already was saved by the same form, sent twice. */
export async function saveExtras(q: Queryable, object: PasteObject, id: string, values: Extras): Promise<void> {
  for (const { property, value } of values) {
    const answer = await call<{ saved: boolean; reason?: string }>(q, "public.update_property(target_object => $1, target_id => $2, property => $3, expected => 'null'::jsonb, value => $4::jsonb)", [object, id, property, JSON.stringify(value)]);
    if (!answer.saved && answer.reason !== "changed") throw new Error("A new record's property wasn't saved");
  }
}
