import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isViewOnly, isViewOnlyOwner, pgCode, pgMessage, type Actor } from "./errors";

/**
 * Offers and client instructions (O: firm operations, slice 3): a matter's negotiations, each a versioned timeline.
 *
 * Everything runs as the member under row-level security, so a walled matter and a missing one answer the same.
 * Counsel's notes (assessment and advice) are read and written only by the firm's lawyers on the matter: for anyone
 * else the database returns none, so nothing built from these reads (the export included) can carry strategy. A
 * client instruction needs who said it, when and how; counsel's preference is never one.
 */

export const OFFER_KINDS = ["offer", "counteroffer", "expiry_amended", "withdrawn"] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];
export const OFFER_SIDES = ["ours", "theirs"] as const;
export type OfferSide = (typeof OFFER_SIDES)[number];
export const CLIENT_INSTRUCTION_KINDS = ["accept", "reject", "counter", "hold", "other"] as const;
export type Instruction = (typeof CLIENT_INSTRUCTION_KINDS)[number];
export const OFFER_CHANNELS = ["meeting", "phone", "video", "email", "letter", "message", "other"] as const;
export type Channel = (typeof OFFER_CHANNELS)[number];
export const COUNSEL_NOTE_KINDS = ["assessment", "advice"] as const;
export type CounselNoteKind = (typeof COUNSEL_NOTE_KINDS)[number];
export const NEGOTIATION_DECISIONS = ["empty", "awaiting_instruction", "instructed", "withdrawn"] as const;
export type NegotiationDecision = (typeof NEGOTIATION_DECISIONS)[number];

export const OFFER_LIMITS = { title: 200, party: 200, paymentTerms: 2000, conditions: 4000, otherTerms: 4000, source: 500, note: 2000, body: 20000, detail: 4000, speaker: 200 } as const;
/** The largest amount accepted, in cents: a trillion dollars, well inside a bigint and a JS number. */
export const OFFER_MAX_CENTS = 100_000_000_000_000;

export interface OfferEvent {
  id: string;
  revision: number;
  kind: OfferKind;
  madeBy: OfferSide;
  amountCents: number | null;
  currency: string;
  paymentTerms: string | null;
  conditions: string | null;
  otherTerms: string | null;
  expiresAt: string | null;
  source: string;
  note: string | null;
  /** The revision this one corrects, and the revision that corrected this one. */
  correctsRevision: number | null;
  correctedByRevision: number | null;
  loggedByName: string;
  loggedAt: string;
}

export interface ClientInstruction {
  id: string;
  answersRevision: number;
  instruction: Instruction;
  detail: string | null;
  counterCents: number | null;
  givenAt: string;
  channel: Channel;
  speaker: string;
  correctsId: string | null;
  corrected: boolean;
  recordedByName: string;
  recordedAt: string;
}

export interface CounselNote {
  id: string;
  kind: CounselNoteKind;
  againstRevision: number;
  body: string;
  lowCents: number | null;
  highCents: number | null;
  givenAt: string | null;
  channel: Channel | null;
  recordedByName: string;
  recordedAt: string;
}

export interface Negotiation {
  id: string;
  title: string;
  counterparty: string | null;
  openedByName: string;
  openedAt: string;
  decision: NegotiationDecision;
  latestRevision: number | null;
  instructedRevision: number | null;
  events: OfferEvent[];
  instructions: ClientInstruction[];
  /** Empty for anyone the database doesn't let read counsel's notes. */
  counselNotes: CounselNote[];
}

export type OfferWrite =
  | { outcome: "ok"; id: string }
  | { outcome: "invalid" }
  | { outcome: "not_allowed" }
  | { outcome: "counsel_only" }
  | { outcome: "conflict"; reason: "already_corrected" | "future" | "matter_deleted" | "other" };

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();
const isoOrNull = (v: Date | string | null): string | null => (v === null ? null : iso(v));
const num = (v: string | number | null): number | null => (v === null ? null : Number(v));
const text = (v: string | undefined | null, max: number): string | null | false => {
  if (v === undefined || v === null) return null;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? false : t;
};
const cents = (v: number | null | undefined): number | null | false =>
  v === null || v === undefined ? null : Number.isSafeInteger(v) && v >= 0 && v <= OFFER_MAX_CENTS ? v : false;
const instant = (v: string | null | undefined): string | null | false => {
  if (v === null || v === undefined || v === "") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? false : new Date(t).toISOString();
};

function refusal(err: unknown): OfferWrite {
  // They can only look at this matter, or gave work on it to somebody who can: the database's own words say which.
  if (isViewOnly(err) || isViewOnlyOwner(err)) throw err;
  const code = pgCode(err);
  const message = pgMessage(err);
  if (code === "42501" && /only counsel/.test(message)) return { outcome: "counsel_only" };
  if (code === "42501" || code === "23503" || /row-level security/.test(message)) return { outcome: "not_allowed" };
  if (code === "23505" || (code === "23514" && /already corrected/.test(message))) return { outcome: "conflict", reason: "already_corrected" };
  if (code === "23514" || code === "23502") {
    if (/in the future/.test(message)) return { outcome: "conflict", reason: "future" };
    if (/deleted matter/.test(message)) return { outcome: "conflict", reason: "matter_deleted" };
    return { outcome: "invalid" };
  }
  throw err;
}

async function write(db: SpectorDb, m: Actor, sql: string, params: unknown[]): Promise<OfferWrite> {
  try {
    const r = await db.asMember(m.userId, (q) => q.query<{ id: string }>(sql, params));
    return r.rows[0] ? { outcome: "ok", id: r.rows[0].id } : { outcome: "not_allowed" };
  } catch (err) {
    return refusal(err);
  }
}

const who = (col: string) => `coalesce((select p.display_name from public.profiles p where p.id = ${col}), '')`;

/** The matter's negotiations, newest first, each with its timeline, instructions and (for counsel) notes. */
export async function listNegotiations(db: SpectorDb, m: Actor, matterId: string): Promise<Negotiation[]> {
  if (!isUuid(matterId)) return [];
  return db.asMember(m.userId, async (q) => {
    const params = [matterId, m.firmId];
    const heads = await q.query<{
      id: string; title: string; counterparty: string | null; openedByName: string; openedAt: Date | string;
      decision: NegotiationDecision; latestRevision: number | null; instructedRevision: number | null;
    }>(
      `select n.id::text as id, n.title, n.counterparty, ${who("n.opened_by")} as "openedByName", n.opened_at as "openedAt",
              s.decision, s.latest_revision as "latestRevision", s.instructed_revision as "instructedRevision"
       from public.negotiations n join public.negotiation_status s on s.negotiation_id = n.id
       where n.matter_id = $1 and n.workspace_id = $2 order by n.opened_at desc, n.id`,
      params,
    );
    if (heads.rows.length === 0) return [];
    const events = await q.query<{
      negotiationId: string; id: string; revision: number; kind: OfferKind; madeBy: OfferSide; amountCents: string | null; currency: string;
      paymentTerms: string | null; conditions: string | null; otherTerms: string | null; expiresAt: Date | string | null; source: string;
      note: string | null; correctsRevision: number | null; correctedByRevision: number | null; loggedByName: string; loggedAt: Date | string;
    }>(
      `select e.negotiation_id::text as "negotiationId", e.id::text as id, e.revision, e.kind, e.made_by as "madeBy",
              e.amount_cents::text as "amountCents", e.currency, e.payment_terms as "paymentTerms", e.conditions,
              e.other_terms as "otherTerms", e.expires_at as "expiresAt", e.source, e.note,
              (select c.revision from public.offer_events c where c.id = e.corrects_id) as "correctsRevision",
              (select c.revision from public.offer_events c where c.corrects_id = e.id) as "correctedByRevision",
              ${who("e.logged_by")} as "loggedByName", e.logged_at as "loggedAt"
       from public.offer_events e where e.matter_id = $1 and e.workspace_id = $2 order by e.revision`,
      params,
    );
    const instructions = await q.query<{
      negotiationId: string; id: string; answersRevision: number; instruction: Instruction; detail: string | null; counterCents: string | null;
      givenAt: Date | string; channel: Channel; speaker: string; correctsId: string | null; corrected: boolean; recordedByName: string; recordedAt: Date | string;
    }>(
      `select c.negotiation_id::text as "negotiationId", c.id::text as id, c.answers_revision as "answersRevision", c.instruction, c.detail,
              c.counter_cents::text as "counterCents", c.given_at as "givenAt", c.channel, c.speaker, c.corrects_id::text as "correctsId",
              exists (select 1 from public.client_instructions d where d.corrects_id = c.id) as corrected,
              ${who("c.recorded_by")} as "recordedByName", c.recorded_at as "recordedAt"
       from public.client_instructions c where c.matter_id = $1 and c.workspace_id = $2 order by c.recorded_at, c.id`,
      params,
    );
    const notes = await q.query<{
      negotiationId: string; id: string; kind: CounselNoteKind; againstRevision: number; body: string; lowCents: string | null; highCents: string | null;
      givenAt: Date | string | null; channel: Channel | null; recordedByName: string; recordedAt: Date | string;
    }>(
      `select o.negotiation_id::text as "negotiationId", o.id::text as id, o.kind, o.against_revision as "againstRevision", o.body,
              o.low_cents::text as "lowCents", o.high_cents::text as "highCents", o.given_at as "givenAt", o.channel,
              ${who("o.recorded_by")} as "recordedByName", o.recorded_at as "recordedAt"
       from public.offer_counsel_notes o where o.matter_id = $1 and o.workspace_id = $2 order by o.recorded_at, o.id`,
      params,
    );
    return heads.rows.map((h) => ({
      ...h,
      openedAt: iso(h.openedAt),
      events: events.rows
        .filter((e) => e.negotiationId === h.id)
        .map(({ negotiationId: _n, ...e }) => ({ ...e, amountCents: num(e.amountCents), expiresAt: isoOrNull(e.expiresAt), loggedAt: iso(e.loggedAt) })),
      instructions: instructions.rows
        .filter((c) => c.negotiationId === h.id)
        .map(({ negotiationId: _n, ...c }) => ({ ...c, counterCents: num(c.counterCents), givenAt: iso(c.givenAt), recordedAt: iso(c.recordedAt) })),
      counselNotes: notes.rows
        .filter((o) => o.negotiationId === h.id)
        .map(({ negotiationId: _n, ...o }) => ({
          ...o,
          lowCents: num(o.lowCents),
          highCents: num(o.highCents),
          givenAt: isoOrNull(o.givenAt),
          recordedAt: iso(o.recordedAt),
        })),
    }));
  });
}

export async function openNegotiation(db: SpectorDb, m: Actor, matterId: string, input: { title: string; counterparty?: string | null }): Promise<OfferWrite> {
  const title = text(input.title, OFFER_LIMITS.title);
  const party = text(input.counterparty, OFFER_LIMITS.party);
  if (typeof title !== "string" || party === false) return { outcome: "invalid" };
  if (!isUuid(matterId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.negotiations (matter_id, title, counterparty)
     select $1, $2, $3 where exists (select 1 from public.matters where id = $1 and workspace_id = $4) returning id::text as id`,
    [matterId, title, party, m.firmId],
  );
}

export interface OfferInput {
  kind: OfferKind;
  madeBy: OfferSide;
  amountCents?: number | null;
  paymentTerms?: string | null;
  conditions?: string | null;
  otherTerms?: string | null;
  expiresAt?: string | null;
  source: string;
  note?: string | null;
  /** Set to log this entry as a correction of an earlier one. */
  correctsId?: string | null;
}

/** Logs an entry on the timeline. Anyone who can open the matter may; a correction appends, never edits. */
export async function logOfferEvent(db: SpectorDb, m: Actor, negotiationId: string, input: OfferInput): Promise<OfferWrite> {
  const amount = cents(input.amountCents);
  const pay = text(input.paymentTerms, OFFER_LIMITS.paymentTerms);
  const cond = text(input.conditions, OFFER_LIMITS.conditions);
  const other = text(input.otherTerms, OFFER_LIMITS.otherTerms);
  const expires = instant(input.expiresAt);
  const source = text(input.source, OFFER_LIMITS.source);
  const note = text(input.note, OFFER_LIMITS.note);
  if (
    !OFFER_KINDS.includes(input.kind) ||
    !OFFER_SIDES.includes(input.madeBy) ||
    [amount, pay, cond, other, expires, note].includes(false) ||
    typeof source !== "string" ||
    (input.correctsId != null && !isUuid(input.correctsId))
  )
    return { outcome: "invalid" };
  if ((input.kind === "offer" || input.kind === "counteroffer") && amount === null && pay === null && cond === null && other === null) return { outcome: "invalid" };
  if (input.kind === "expiry_amended" && expires === null) return { outcome: "invalid" };
  if (!isUuid(negotiationId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.offer_events (negotiation_id, kind, made_by, amount_cents, payment_terms, conditions, other_terms, expires_at, source, note, corrects_id)
     select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11 where exists (select 1 from public.negotiations where id = $1 and workspace_id = $12)
     returning id::text as id`,
    [negotiationId, input.kind, input.madeBy, amount, pay, cond, other, expires, source, note, input.correctsId ?? null, m.firmId],
  );
}

/** Records counsel's assessment or the advice given to the client. Counsel only. */
export async function recordCounselNote(
  db: SpectorDb,
  m: Actor,
  negotiationId: string,
  input: { kind: CounselNoteKind; againstRevision: number; body: string; lowCents?: number | null; highCents?: number | null; givenAt?: string | null; channel?: Channel | null },
): Promise<OfferWrite> {
  const body = text(input.body, OFFER_LIMITS.body);
  const low = cents(input.lowCents);
  const high = cents(input.highCents);
  const given = instant(input.givenAt);
  const channel = input.channel ?? null;
  if (
    !COUNSEL_NOTE_KINDS.includes(input.kind) ||
    !Number.isInteger(input.againstRevision) ||
    input.againstRevision < 1 ||
    typeof body !== "string" ||
    low === false ||
    high === false ||
    given === false ||
    (channel !== null && !OFFER_CHANNELS.includes(channel)) ||
    (low !== null && high !== null && low > high) ||
    (input.kind === "advice" && (given === null || channel === null))
  )
    return { outcome: "invalid" };
  if (!isUuid(negotiationId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body, low_cents, high_cents, given_at, channel)
     select $1, $2, $3, $4, $5, $6, $7, $8 where exists (select 1 from public.negotiations where id = $1 and workspace_id = $9)
     returning id::text as id`,
    [negotiationId, input.kind, input.againstRevision, body, low, high, given, channel, m.firmId],
  );
}

/** Confirms the client's instruction on a revision: when, how and who said it are required. Counsel only. */
export async function confirmClientInstruction(
  db: SpectorDb,
  m: Actor,
  negotiationId: string,
  input: {
    answersRevision: number;
    instruction: Instruction;
    detail?: string | null;
    counterCents?: number | null;
    givenAt: string;
    channel: Channel;
    speaker: string;
    correctsId?: string | null;
  },
): Promise<OfferWrite> {
  const detail = text(input.detail, OFFER_LIMITS.detail);
  const counter = cents(input.counterCents);
  const given = instant(input.givenAt);
  const speaker = text(input.speaker, OFFER_LIMITS.speaker);
  if (
    !Number.isInteger(input.answersRevision) ||
    input.answersRevision < 1 ||
    !CLIENT_INSTRUCTION_KINDS.includes(input.instruction) ||
    !OFFER_CHANNELS.includes(input.channel) ||
    detail === false ||
    counter === false ||
    typeof given !== "string" ||
    typeof speaker !== "string" ||
    (input.correctsId != null && !isUuid(input.correctsId))
  )
    return { outcome: "invalid" };
  if (!isUuid(negotiationId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.client_instructions (negotiation_id, answers_revision, instruction, detail, counter_cents, given_at, channel, speaker, corrects_id)
     select $1, $2, $3, $4, $5, $6, $7, $8, $9 where exists (select 1 from public.negotiations where id = $1 and workspace_id = $10)
     returning id::text as id`,
    [negotiationId, input.answersRevision, input.instruction, detail, counter, given, input.channel, input.speaker.trim(), input.correctsId ?? null, m.firmId],
  );
}
