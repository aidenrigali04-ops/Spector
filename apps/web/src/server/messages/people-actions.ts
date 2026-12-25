"use server";

import { call } from "@/server/sql";
import { personCard, type PersonCard } from "./people";
import { asLoaded, asResult, isId, type Result } from "./write";

/* Direct messages, a colleague's card, and the caller's own status. */

/** The direct message with these people, opened if there isn't one: one person, up to eight, or nobody for a note to yourself. */
export async function openDirect(people: string[]): Promise<Result<string>> {
  if (!Array.isArray(people) || people.length > 8 || !people.every(isId)) return { ok: false, error: "A group message can have up to nine people, you included." };
  return asResult((q, viewer) => call<string>(q, "public.channel_open_dm($1, $2::uuid[])", [viewer.firm.id, people]));
}

export async function person(id: string): Promise<Result<PersonCard>> {
  return asLoaded(() => personCard(id), "Couldn't load their details.");
}

export interface StatusInput {
  emoji: string;
  text: string;
  /** When it clears, or null to keep it. */
  clearsAt: string | null;
}

/** Sets the caller's status; with neither an emoji nor text, clears it. */
export async function setStatus({ emoji, text, clearsAt }: StatusInput): Promise<Result<null>> {
  if (typeof emoji !== "string" || typeof text !== "string" || (clearsAt !== null && Number.isNaN(Date.parse(clearsAt)))) return { ok: false, error: "That status can't be set." };
  return asResult(async (q, viewer) => {
    await q.query("select public.member_set_status($1, $2, $3, $4)", [viewer.firm.id, emoji, text, clearsAt && new Date(clearsAt).toISOString()]);
    return null;
  });
}

/** Shows the caller as away until they say otherwise, or goes back to whether they're here. */
export async function setAway(away: boolean): Promise<Result<null>> {
  return asResult(async (q, viewer) => {
    await q.query("select public.member_set_away($1, $2)", [viewer.firm.id, away === true]);
    return null;
  });
}
