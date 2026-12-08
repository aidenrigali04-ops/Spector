"use server";

import { groupProblem, propertyKey, propertyOptions, removedOption, type CustomPropertyType, type OptionInput, type PropertyOption } from "@spector/core";
import type { Queryable } from "@spector/db";
import { refresh } from "next/cache";
import { z } from "zod";
import { propertyIn, type PropertyDefinition } from "@/server/crm/custom-properties";
import type { RecordObject } from "@/server/crm/filters";
import { row, rows, tryAsViewer, type DbError } from "@/server/sql";

/*
 * Settings, Properties: a firm's own properties of clients, people and matters. The database decides
 * who may (owners and admins: property_definitions' policies) and holds every rule a property keeps
 * (20261223000900_custom_properties); these read the form, say why something was refused, and check
 * that an edit changes the version the admin opened.
 */

export type PropertyFailure =
  | { ok: false; reason: "invalid" | "taken" | "forbidden" | "failed"; message: string }
  | { ok: false; reason: "changed"; by: string; message: string };
export type PropertyResult = { ok: true; property: PropertyDefinition } | PropertyFailure;

const NOUN: Record<RecordObject, string> = { client: "client", person: "person", matter: "matter" };
const DEFAULT_GROUP = "Custom properties";
const FORBIDDEN: PropertyFailure = { ok: false, reason: "forbidden", message: "Only owners and admins change the firm's properties." };
const FAILED: PropertyFailure = { ok: false, reason: "failed", message: "Couldn't save the property. Try again." };
const invalid = (message: string): PropertyFailure => ({ ok: false, reason: "invalid", message });

const ObjectSchema = z.enum(["client", "person", "matter"]);
const TypeSchema = z.enum(["text", "number", "money", "date", "choice", "person"]);
const Label = z.string().trim().min(1, "Name the property.").max(80, "Keep the name under 80 characters.");
const Group = z.string().trim().max(60, "Keep the group's name under 60 characters.");
const Description = z.string().trim().max(300, "Keep the description under 300 characters.");
const Options = z.array(z.object({ label: z.string().max(400), value: z.string().max(80).optional(), archived: z.boolean().optional() })).max(600);
const Id = z.uuid();

/** A form's problem, in its own words. */
const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? "Check the property's details.";

function failure(error: DbError, object: RecordObject | null, label: string | null, what: string): PropertyFailure {
  if (error.code === "42501") return FORBIDDEN;
  if (error.code === "23505" && object && label) return { ok: false, reason: "taken", message: `There's already a ${NOUN[object]} property called ${label}.` };
  // The database's own words: an option taken away, the 100 limit.
  if (error.code === "23514" && !error.constraint) return invalid(error.message);
  console.error(`[spector] Couldn't ${what}`, error);
  return FAILED;
}

/** A choice's options as the database keeps them, or why they can't be; every other type has none. */
function optionsFor(type: CustomPropertyType, input: readonly OptionInput[] | undefined): { ok: true; options: PropertyOption[] } | { ok: false; message: string } {
  if (type !== "choice") return { ok: true, options: [] };
  return propertyOptions(input ?? []);
}

/** Makes a property of one kind of record, keyed from its label, last in its group. */
export async function createProperty(input: {
  object: RecordObject;
  label: string;
  type: CustomPropertyType;
  options?: OptionInput[];
  group?: string;
  description?: string;
}): Promise<PropertyResult> {
  const parsed = z
    .object({ object: ObjectSchema, label: Label, type: TypeSchema, options: Options.optional(), group: Group.optional(), description: Description.optional() })
    .safeParse(input);
  if (!parsed.success) return invalid(firstIssue(parsed.error));
  const v = parsed.data;
  const options = optionsFor(v.type, v.options);
  if (!options.ok) return invalid(options.message);
  const group = v.group || DEFAULT_GROUP;
  const named = groupProblem(v.object, group);
  if (named) return invalid(named);

  const { data, error } = await tryAsViewer(async (q, viewer) => {
    // A kind's keys are unique, archived ones included.
    const taken = (await rows<{ key: string }>(q, "select key from public.property_definitions where workspace_id = $1 and object = $2", [viewer.firm.id, v.object])).map(
      (r) => r.key,
    );
    const made = await row<{ id: string }>(
      q,
      `insert into public.property_definitions (workspace_id, object, key, label, type, options, group_name, description, position)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8,
         (select coalesce(max(position), -1) + 1 from public.property_definitions where workspace_id = $1 and object = $2 and group_name = $7))
       returning id`,
      [viewer.firm.id, v.object, propertyKey(v.label, taken), v.label, v.type, JSON.stringify(options.options), group, v.description || null],
    );
    return made ? propertyIn(q, made.id) : null;
  });
  if (error) return failure(error, v.object, v.label, "make a property");
  if (!data) return FORBIDDEN;
  refresh();
  return { ok: true, property: data };
}

/**
 * Changes a property's name, options, group or description: what the admin changed, the rest as it
 * was. `seen` is the version they opened; if someone else has saved since, nothing is changed and
 * the answer says who.
 */
export async function updateProperty(input: {
  id: string;
  seen: string;
  label?: string;
  options?: OptionInput[];
  group?: string;
  description?: string;
}): Promise<PropertyResult> {
  const parsed = z
    .object({ id: Id, seen: z.string().min(1).max(64), label: Label.optional(), options: Options.optional(), group: Group.optional(), description: Description.optional() })
    .safeParse(input);
  if (!parsed.success) return invalid(firstIssue(parsed.error));
  const v = parsed.data;

  let label: string | null = null;
  let object: RecordObject | null = null;
  const { data, error } = await tryAsViewer(async (q): Promise<PropertyResult> => {
    const current = await propertyIn(q, v.id);
    if (!current) return FAILED;
    label = v.label ?? current.label;
    object = current.object;
    let options = current.options;
    if (v.options !== undefined) {
      const checked = optionsFor(current.type, v.options);
      if (!checked.ok) return invalid(checked.message);
      // Options are archived, never taken away, so the records that hold one keep it.
      const gone = removedOption(current.options, checked.options);
      if (gone) return invalid(`Archive the option ${gone} instead of removing it.`);
      options = checked.options;
    }
    const group = v.group === undefined ? current.group : v.group || DEFAULT_GROUP;
    const named = groupProblem(current.object, group);
    if (named) return invalid(named);
    const saved = await row<{ id: string }>(
      q,
      `update public.property_definitions set label = $3, options = $4::jsonb, group_name = $5, description = $6
       where id = $1 and updated_at = $2::timestamptz returning id`,
      [
        v.id,
        v.seen,
        label,
        JSON.stringify(options),
        group,
        v.description === undefined ? current.description : v.description || null,
      ],
    );
    if (saved) return { ok: true, property: (await propertyIn(q, v.id))! };
    return stale(q, v.id, v.seen);
  });
  if (error) return failure(error, object, label, "change a property");
  if (data.ok) refresh();
  return data;
}

/** Why an update or an archive changed nothing: someone saved first, or the reader may not change it. */
async function stale(q: Queryable, id: string, seen: string): Promise<PropertyResult> {
  const now = await propertyIn(q, id);
  if (!now) return FAILED;
  // The same version: the row was there to change, so the policy refused it.
  if (now.updatedAt === seen) return FORBIDDEN;
  const by = now.updatedBy ?? "Someone";
  return { ok: false, reason: "changed", by, message: `${by} changed this property after you opened it, so your change wasn't saved. Open it again to see theirs.` };
}

/** Archives or restores a property. Its values stay on the records either way; archiving twice is still archived. */
async function setArchived(input: { id: string }, archived: boolean): Promise<PropertyResult> {
  const parsed = z.object({ id: Id }).safeParse(input);
  if (!parsed.success) return FAILED;
  const { id } = parsed.data;
  let label: string | null = null;
  let object: RecordObject | null = null;
  const { data, error } = await tryAsViewer(async (q): Promise<PropertyResult> => {
    const current = await propertyIn(q, id);
    if (!current) return FAILED;
    label = current.label;
    object = current.object;
    if (current.archived === archived) return { ok: true, property: current };
    const changed = await row<{ id: string }>(
      q,
      `update public.property_definitions set archived_at = ${archived ? "now()" : "null"} where id = $1 and updated_at = $2::timestamptz returning id`,
      [id, current.updatedAt],
    );
    if (changed) return { ok: true, property: (await propertyIn(q, id))! };
    return stale(q, id, current.updatedAt);
  });
  if (error) {
    // A restored property whose name another has taken since.
    if (error.code === "23505" && object && label) {
      return { ok: false, reason: "taken", message: `There's already a ${NOUN[object as RecordObject]} property called ${label}. Rename it, then restore this one.` };
    }
    return failure(error, object, label, archived ? "archive a property" : "restore a property");
  }
  if (data.ok) refresh();
  return data;
}

export async function archiveProperty(input: { id: string }): Promise<PropertyResult> {
  return setArchived(input, true);
}

/** Undo for Archive, and Restore in the Archived view. */
export async function restoreProperty(input: { id: string }): Promise<PropertyResult> {
  return setArchived(input, false);
}
