"use server";

import type { RetentionScope } from "@spector/core/messages";
import { call, row } from "@/server/sql";
import { activeHolds, matterRecords, type HeldMatter, type MatterRecords } from "./holds";
import { messageLimits, type Limit } from "./retention";
import { earlierVersions, type Version } from "./versions";
import { asLoaded, asResult, isId, type Result } from "./write";

/*
 * Messages as the firm's records: what a message said before, how long messages are kept, and legal holds. The
 * database's functions decide who may, and their refusals are worded for people.
 */

const NOT_OPEN = "That matter isn't open to you.";

export async function loadVersions(messageId: string): Promise<Result<Version[]>> {
  return asLoaded(async () => (isId(messageId) ? earlierVersions(messageId) : null), "Couldn't load the earlier versions. Try again.");
}

export async function loadMatterRecords(matterId: string): Promise<Result<MatterRecords>> {
  return asLoaded(async () => (isId(matterId) ? matterRecords(matterId) : null), "Couldn't load this matter's messages. Try again.");
}

export async function placeHold(matterId: string, reason: string): Promise<Result<HeldMatter[]>> {
  if (!isId(matterId) || typeof reason !== "string") return { ok: false, error: NOT_OPEN };
  const r = await asResult((q) => call<string>(q, "(public.matter_place_hold($1, $2)).id", [matterId, reason]));
  return r.ok ? { ok: true, data: await activeHolds() } : r;
}

export async function releaseHold(matterId: string): Promise<Result<HeldMatter[]>> {
  if (!isId(matterId)) return { ok: false, error: NOT_OPEN };
  const r = await asResult(async (q) => void (await q.query("select public.matter_release_hold($1)", [matterId])));
  return r.ok ? { ok: true, data: await activeHolds() } : r;
}

export interface LimitPreview {
  messages: number;
  conversations: number;
  /** Past the limit too, and kept by a legal hold. */
  held: number;
}

/** What a limit would delete once it starts. */
export async function previewLimit(scope: RetentionScope, days: number): Promise<Result<LimitPreview>> {
  return asResult(async (q, viewer) => (await row<LimitPreview>(q, "select p.messages::int, p.conversations::int, p.held::int from public.message_retention_preview($1, $2, $3) p", [viewer.firm.id, scope, days]))!);
}

/** Sets how long a kind of conversation keeps its messages; null is forever. Gives back every limit. */
export async function setLimit(scope: RetentionScope, days: number | null): Promise<Result<Limit[]>> {
  if (days !== null && !Number.isInteger(days)) return { ok: false, error: "Choose how long to keep them." };
  const r = await asResult(async (q, viewer) => void (await q.query("select public.message_set_retention($1, $2, $3)", [viewer.firm.id, scope, days])));
  return r.ok ? { ok: true, data: (await messageLimits()) ?? [] } : r;
}
