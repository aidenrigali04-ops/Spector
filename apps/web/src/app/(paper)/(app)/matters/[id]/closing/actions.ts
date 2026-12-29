"use server";

import { REQUIRABLE_PROPERTIES, type RequirableProperty } from "@spector/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { ASKED_CHECKS, READ_CHECKS } from "@/lib/closing";
import { viewOnlyWords } from "@/server/crm/view-only";
import { call, tryAsViewer } from "@/server/sql";

/*
 * Closing a matter and opening it again (O: Firm operations, slice 5). Each runs as the signed-in person: the
 * database decides who may, and reads every check again before a matter closes.
 */

export type Done = { ok: true } | { ok: false; message: string };

const KINDS = [...READ_CHECKS, ...ASKED_CHECKS] as const;
const Id = z.uuid();
const Reason = z.string().trim().max(1000, "Keep it under 1,000 characters.");

const FAILED = "That didn't save. Try again.";
const REFUSED: Record<string, string> = {
  missing: "This matter was deleted, or you no longer have access to it.",
  not_open: "This matter isn't open any more. The page is up to date now.",
  not_yours: "Only a lawyer on this matter can do that.",
  say_why: "Say why first.",
  changed: "Something changed here since you opened the page. It's up to date now: look again.",
  cannot_open: "They can't open this matter, so they can't take this.",
  never_open: "This matter was never open. Move it to another stage on its record.",
  busy: "Someone is working on this matter right now. Try again in a moment.",
};

const LABEL = Object.fromEntries(REQUIRABLE_PROPERTIES.map((p) => [p.value, p.label.toLowerCase()])) as Record<RequirableProperty, string>;
const listed = (words: string[]) => new Intl.ListFormat("en-US").format(words);

async function save(what: string, sql: string, params: unknown[]): Promise<Done> {
  const { data, error } = await tryAsViewer((q) => call<{ saved: boolean; reason?: string }>(q, sql, params));
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error(`[spector] Couldn't ${what}`, error);
    return { ok: false, message: FAILED };
  }
  // Refused or not, what's on the page may be out of date.
  refresh();
  return data.saved ? { ok: true } : { ok: false, message: REFUSED[data.reason ?? ""] ?? FAILED };
}

const Answer = z.object({
  matterId: Id,
  kind: z.enum(KINDS),
  answer: z.enum(["done", "not_needed", "exception", "taken_back"]),
  why: Reason.default(""),
  seen: z.string().max(64).nullable().default(null),
});

/** Says a check is done, isn't needed, or can stay open; or takes that back. */
export async function answerClosingCheck(input: z.input<typeof Answer>): Promise<Done> {
  const p = Answer.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues.find((i) => i.path[0] === "why")?.message ?? FAILED };
  const { matterId, kind, answer, why, seen } = p.data;
  return save("answer a closing check", "public.answer_closing_check($1, $2, $3, $4, $5)", [matterId, kind, answer, why || null, seen]);
}

const Give = z.object({ matterId: Id, kind: z.enum(KINDS), memberId: Id });

/** Gives a check to someone who can open the matter. */
export async function giveClosingCheck(input: z.input<typeof Give>): Promise<Done> {
  const p = Give.safeParse(input);
  if (!p.success) return { ok: false, message: FAILED };
  return save("give a closing check", "public.give_closing_check($1, $2, $3)", [p.data.matterId, p.data.kind, p.data.memberId]);
}

type Moved = { reason?: string; missing?: RequirableProperty[]; blockers?: ("conflicts" | "engagement")[] };

/** Why a matter didn't close or open again, when the stage it goes to asks for something. */
function stageRefusal(stage: "Closed" | "Open", r: Moved): string {
  if (r.reason === "required" && r.missing?.length) return `${stage} needs the matter's ${listed(r.missing.map((m) => LABEL[m]))} first. Add ${r.missing.length === 1 ? "it" : "them"} on its record.`;
  if (r.reason === "not_ready") {
    const why = [r.blockers?.includes("conflicts") ? "conflicts aren't cleared" : null, r.blockers?.includes("engagement") ? "the engagement isn't signed" : null].filter((w): w is string => w !== null);
    return `It can't open yet: ${listed(why)}.`;
  }
  return REFUSED[r.reason ?? ""] ?? FAILED;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Closes the matter if every check is settled at that moment. */
export async function closeMatter(matterId: string): Promise<Done> {
  if (!Id.safeParse(matterId).success) return { ok: false, message: FAILED };
  // It never waits behind someone else's change while it holds the matter: it says it's busy, and is asked again.
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await tryAsViewer((q) => call<{ closed: boolean } & Moved>(q, "public.close_matter($1)", [matterId]));
    if (error) {
      const words = viewOnlyWords(error);
      if (words) return { ok: false, message: words };
      console.error("[spector] Couldn't close a matter", error);
      return { ok: false, message: "The matter didn't close. Try again." };
    }
    if (!data.closed && data.reason === "busy" && attempt < 4) {
      await pause(150 * attempt);
      continue;
    }
    refresh();
    if (data.closed) return { ok: true };
    if (data.reason === "unsettled") return { ok: false, message: "It didn't close: something is open again. The list is up to date now." };
    return { ok: false, message: stageRefusal("Closed", data) };
  }
}

/** Opens a closed matter again, with why. */
export async function reopenMatter(matterId: string, why: string): Promise<Done> {
  const reason = Reason.safeParse(why);
  if (!reason.success) return { ok: false, message: reason.error.issues[0]?.message ?? FAILED };
  if (!Id.safeParse(matterId).success) return { ok: false, message: FAILED };
  const { data, error } = await tryAsViewer((q) => call<{ reopened: boolean } & Moved>(q, "public.reopen_matter($1, $2)", [matterId, reason.data || null]));
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Couldn't reopen a matter", error);
    return { ok: false, message: "The matter didn't open again. Try again." };
  }
  refresh();
  return data.reopened ? { ok: true } : { ok: false, message: stageRefusal("Open", data) };
}
