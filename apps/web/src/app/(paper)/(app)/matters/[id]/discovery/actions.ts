"use server";

import {
  addDiscoveryItem,
  assignDiscoveryItem,
  createDiscoverySet,
  DISCOVERY_DIRECTIONS,
  DISCOVERY_KINDS,
  extendDiscovery,
  linkDiscoveryProduction,
  listDiscovery,
  OBJECTION_OUTCOMES,
  raiseDiscoveryObjection,
  recordDiscoveryResponse,
  resolveDiscoveryObjection,
  reviewDiscoveryResponse,
  unlinkDiscoveryProduction,
  type DiscoverySet,
  type DiscoveryWrite,
} from "@spector/db";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { firmContext } from "@/lib/firm";
import { viewOnlyWords } from "@/server/crm/view-only";

/*
 * The discovery register (O: firm operations, slice 4). Each action runs as the signed-in member; the database
 * decides who may read the matter, numbers response versions and records who did what. A walled matter and a
 * missing one answer the same. No AI and nothing is sent: people enter what was served and answered.
 */

export type Done = { ok: true; id: string } | { ok: false; message: string };

const Id = z.uuid();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const OptDay = Day.nullish().or(z.literal("").transform(() => null));

const NOT_AVAILABLE = "This matter was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";

const CONFLICT: Record<Extract<DiscoveryWrite, { outcome: "conflict" }>["reason"], string> = {
  duplicate: "That's already there. Use another number, or refresh to see it.",
  has_subparts: "This request has subparts. Answer each subpart instead.",
  answered_whole: "This request is already answered as a whole, so it can't take subparts.",
  already_resolved: "This objection was already resolved.",
  already_unlinked: "This record was already unlinked.",
  record_removed: "This record was removed from the matter.",
  cannot_open: "Assign it to someone who can open this matter.",
  matter_deleted: NOT_AVAILABLE,
  other: "That change isn't allowed.",
};

function answer(w: DiscoveryWrite, invalid: string): Done {
  switch (w.outcome) {
    case "ok":
      return { ok: true, id: w.id };
    case "invalid":
      return { ok: false, message: invalid };
    case "not_allowed":
      return { ok: false, message: NOT_AVAILABLE };
    case "attorney_only":
      return { ok: false, message: "Only an attorney can make this decision." };
    case "conflict":
      return { ok: false, message: CONFLICT[w.reason] };
  }
}

async function run(what: string, invalid: string, fn: (ctx: Awaited<ReturnType<typeof firmContext>>) => Promise<DiscoveryWrite | Done>): Promise<Done> {
  const ctx = await firmContext();
  try {
    const w = await fn(ctx);
    return "ok" in w ? w : answer(w, invalid);
  } catch (err) {
    const looks = viewOnlyWords(err);
    if (looks) return { ok: false, message: looks };
    console.error(`Couldn't ${what}`, errorSummary(err));
    return { ok: false, message: FAILED };
  }
}
const bad = (message: string): Done => ({ ok: false, message });

/** The matter's register. Null when it couldn't be read; empty when walled or missing. */
export async function listMatterDiscovery(matterId: string): Promise<DiscoverySet[] | null> {
  const { db, member } = await firmContext();
  if (!Id.safeParse(matterId).success) return [];
  try {
    return await listDiscovery(db, member, matterId);
  } catch (err) {
    console.error("Couldn't list a matter's discovery", errorSummary(err));
    return null;
  }
}

const NewSet = z.object({
  direction: z.enum(DISCOVERY_DIRECTIONS),
  kind: z.enum(DISCOVERY_KINDS),
  title: z.string().trim().min(1).max(200),
  otherParty: z.string().trim().max(200).nullish(),
  servedOn: OptDay,
  responseDueOn: OptDay,
});
export async function newDiscoverySet(matterId: string, input: z.input<typeof NewSet>): Promise<Done> {
  const parsed = NewSet.safeParse(input);
  if (!Id.safeParse(matterId).success) return bad(NOT_AVAILABLE);
  if (!parsed.success) return bad("Give the set a title, and dates as days.");
  return run("file a discovery set", "Give the set a title, and dates as days.", ({ db, member }) => createDiscoverySet(db, member, matterId, parsed.data));
}

const NewItem = z.object({
  number: z.number().int().min(1).max(9999).optional(),
  parentId: Id.nullish(),
  body: z.string().trim().min(1).max(20000),
  dueOn: OptDay,
});
export async function newDiscoveryItem(setId: string, input: z.input<typeof NewItem>): Promise<Done> {
  const parsed = NewItem.safeParse(input);
  const invalid = "Give the request a number and its text.";
  if (!Id.safeParse(setId).success) return bad(NOT_AVAILABLE);
  if (!parsed.success || (!parsed.data.parentId && parsed.data.number === undefined)) return bad(invalid);
  return run("add a discovery item", invalid, ({ db, member }) => addDiscoveryItem(db, member, setId, parsed.data));
}

const Response = z.object({ body: z.string().trim().min(1).max(50000), servedOn: OptDay });
export async function recordResponse(itemId: string, input: z.input<typeof Response>): Promise<Done> {
  const parsed = Response.safeParse(input);
  if (!Id.safeParse(itemId).success) return bad(NOT_AVAILABLE);
  if (!parsed.success) return bad("Write the response.");
  return run("record a discovery response", "Write the response.", ({ db, member }) => recordDiscoveryResponse(db, member, itemId, parsed.data));
}

const Objection = z.object({ ground: z.string().trim().min(1).max(2000), substantive: z.boolean() });
export async function raiseObjection(itemId: string, input: z.input<typeof Objection>): Promise<Done> {
  const parsed = Objection.safeParse(input);
  if (!Id.safeParse(itemId).success) return bad(NOT_AVAILABLE);
  if (!parsed.success) return bad("Give the objection's ground.");
  return run("raise an objection", "Give the objection's ground.", ({ db, member }) => raiseDiscoveryObjection(db, member, itemId, parsed.data));
}

const Resolution = z.object({ outcome: z.enum(OBJECTION_OUTCOMES), note: z.string().trim().max(2000).nullish() });
export async function resolveObjection(objectionId: string, input: z.input<typeof Resolution>): Promise<Done> {
  const parsed = Resolution.safeParse(input);
  if (!Id.safeParse(objectionId).success) return bad(NOT_AVAILABLE);
  if (!parsed.success) return bad("Choose how it was resolved.");
  return run("resolve an objection", "Choose how it was resolved.", ({ db, member }) => resolveDiscoveryObjection(db, member, objectionId, parsed.data));
}

export async function reviewResponse(responseId: string, note?: string | null): Promise<Done> {
  if (!Id.safeParse(responseId).success) return bad(NOT_AVAILABLE);
  return run("review a response", "Keep the note under 2,000 characters.", ({ db, member }) => reviewDiscoveryResponse(db, member, responseId, { note }));
}

const Extension = z.object({ itemId: Id.nullish(), dueOn: Day, reason: z.string().trim().min(1).max(1000) });
export async function extendDeadline(setId: string, input: z.input<typeof Extension>): Promise<Done> {
  const parsed = Extension.safeParse(input);
  if (!Id.safeParse(setId).success) return bad(NOT_AVAILABLE);
  if (!parsed.success) return bad("Give the new deadline and why it changed.");
  return run("extend a deadline", "Give the new deadline and why it changed.", ({ db, member }) => extendDiscovery(db, member, setId, parsed.data));
}

export async function assignItem(itemId: string, assignee: string | null): Promise<Done> {
  if (!Id.safeParse(itemId).success || (assignee !== null && !Id.safeParse(assignee).success)) return bad(NOT_AVAILABLE);
  return run("assign a discovery item", "Choose someone on the matter.", ({ db, member }) => assignDiscoveryItem(db, member, itemId, assignee));
}

export async function linkProduction(itemId: string, input: { fileId: string; bates?: string | null }): Promise<Done> {
  if (!Id.safeParse(itemId).success || !Id.safeParse(input.fileId).success) return bad("Choose a record on this matter.");
  return run("link a production", "Keep the Bates range under 100 characters.", ({ db, member }) => linkDiscoveryProduction(db, member, itemId, input));
}

export async function unlinkProduction(linkId: string): Promise<Done> {
  if (!Id.safeParse(linkId).success) return bad(NOT_AVAILABLE);
  return run("unlink a production", FAILED, ({ db, member }) => unlinkDiscoveryProduction(db, member, linkId));
}
