"use server";

import {
  CLIENT_INSTRUCTION_KINDS,
  confirmClientInstruction,
  COUNSEL_NOTE_KINDS,
  listNegotiations,
  logOfferEvent,
  OFFER_CHANNELS,
  OFFER_KINDS,
  OFFER_MAX_CENTS,
  OFFER_SIDES,
  openNegotiation,
  recordCounselNote,
  type Negotiation,
  type OfferWrite,
} from "@spector/db";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { firmContext } from "@/lib/firm";
import { viewOnlyWords } from "@/server/crm/view-only";

/*
 * Offers and client instructions (O: firm operations, slice 3). Each action runs as the signed-in member; the database
 * decides who may read the matter, numbers the revisions, and keeps counsel's notes to the firm's lawyers. Nothing
 * here sends anything or communicates an acceptance: people log what was said and decided.
 */

export type Done = { ok: true; id: string } | { ok: false; message: string };

const Id = z.uuid();
const Cents = z.number().int().min(0).max(OFFER_MAX_CENTS).nullish();
const Instant = z.iso.datetime({ offset: true }).nullish().or(z.literal("").transform(() => null));

const NOT_AVAILABLE = "This matter was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";

function answer(w: OfferWrite, invalid: string): Done {
  switch (w.outcome) {
    case "ok":
      return { ok: true, id: w.id };
    case "invalid":
      return { ok: false, message: invalid };
    case "not_allowed":
      return { ok: false, message: NOT_AVAILABLE };
    case "counsel_only":
      return { ok: false, message: "Only an attorney can record this." };
    case "conflict":
      return {
        ok: false,
        message:
          w.reason === "already_corrected"
            ? "That entry was already corrected. Correct the newer entry instead."
            : w.reason === "future"
              ? "An instruction can't be given in the future. Check the date and time."
              : w.reason === "matter_deleted"
                ? NOT_AVAILABLE
                : "That change isn't allowed.",
      };
  }
}

async function run(what: string, invalid: string, fn: (ctx: Awaited<ReturnType<typeof firmContext>>) => Promise<OfferWrite>): Promise<Done> {
  const ctx = await firmContext();
  try {
    return answer(await fn(ctx), invalid);
  } catch (err) {
    const looks = viewOnlyWords(err);
    if (looks) return { ok: false, message: looks };
    console.error(`Couldn't ${what}`, errorSummary(err));
    return { ok: false, message: FAILED };
  }
}
const bad = (message: string): Done => ({ ok: false, message });

/** The matter's negotiations. Null when they couldn't be read; empty when walled or missing. */
export async function listMatterNegotiations(matterId: string): Promise<Negotiation[] | null> {
  const { db, member } = await firmContext();
  if (!Id.safeParse(matterId).success) return [];
  try {
    return await listNegotiations(db, member, matterId);
  } catch (err) {
    console.error("Couldn't list a matter's negotiations", errorSummary(err));
    return null;
  }
}

const Open = z.object({ title: z.string().trim().min(1).max(200), counterparty: z.string().trim().max(200).nullish() });
export async function newNegotiation(matterId: string, input: z.input<typeof Open>): Promise<Done> {
  const parsed = Open.safeParse(input);
  if (!Id.safeParse(matterId).success) return bad(NOT_AVAILABLE);
  const invalid = "Give the negotiation a title.";
  if (!parsed.success) return bad(invalid);
  return run("open a negotiation", invalid, ({ db, member }) => openNegotiation(db, member, matterId, parsed.data));
}

const Entry = z.object({
  kind: z.enum(OFFER_KINDS),
  madeBy: z.enum(OFFER_SIDES),
  amountCents: Cents,
  paymentTerms: z.string().max(2000).nullish(),
  conditions: z.string().max(4000).nullish(),
  otherTerms: z.string().max(4000).nullish(),
  expiresAt: Instant,
  source: z.string().trim().min(1).max(500),
  note: z.string().max(2000).nullish(),
  correctsId: Id.nullish(),
});
export async function logEntry(negotiationId: string, input: z.input<typeof Entry>): Promise<Done> {
  const parsed = Entry.safeParse(input);
  if (!Id.safeParse(negotiationId).success) return bad(NOT_AVAILABLE);
  const invalid = "An offer needs an amount or terms, an amended expiry needs the new date, and every entry needs its source.";
  if (!parsed.success) return bad(invalid);
  return run("log an offer", invalid, ({ db, member }) => logOfferEvent(db, member, negotiationId, parsed.data));
}

const Note = z.object({
  kind: z.enum(COUNSEL_NOTE_KINDS),
  againstRevision: z.number().int().min(1),
  body: z.string().trim().min(1).max(20000),
  lowCents: Cents,
  highCents: Cents,
  givenAt: Instant,
  channel: z.enum(OFFER_CHANNELS).nullish(),
});
export async function addCounselNote(negotiationId: string, input: z.input<typeof Note>): Promise<Done> {
  const parsed = Note.safeParse(input);
  if (!Id.safeParse(negotiationId).success) return bad(NOT_AVAILABLE);
  const invalid = "Write the note. Advice also needs when it was given and how, and a range runs low to high.";
  if (!parsed.success) return bad(invalid);
  return run("record counsel's note", invalid, ({ db, member }) => recordCounselNote(db, member, negotiationId, parsed.data));
}

const Said = z.object({
  answersRevision: z.number().int().min(1),
  instruction: z.enum(CLIENT_INSTRUCTION_KINDS),
  detail: z.string().max(4000).nullish(),
  counterCents: Cents,
  givenAt: z.iso.datetime({ offset: true }),
  channel: z.enum(OFFER_CHANNELS),
  speaker: z.string().trim().min(1).max(200),
  correctsId: Id.nullish(),
});
export async function confirmInstruction(negotiationId: string, input: z.input<typeof Said>): Promise<Done> {
  const parsed = Said.safeParse(input);
  if (!Id.safeParse(negotiationId).success) return bad(NOT_AVAILABLE);
  const invalid = "Say who gave the instruction, when, and how.";
  if (!parsed.success) return bad(invalid);
  return run("confirm a client instruction", invalid, ({ db, member }) => confirmClientInstruction(db, member, negotiationId, parsed.data));
}
