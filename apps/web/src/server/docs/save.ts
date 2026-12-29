import "server-only";
import { bodyText, DOC_SCHEMA, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { onlyViews } from "@/server/crm/view-only";
import { call, tryAsMember } from "@/server/sql";

/*
 * Saving a document's text, as the signed-in person: what the editor's saves go through (the route handler at
 * /api/docs/[id]/save). The database decides who may, behind the matter walls; a save names the revision it read,
 * so it never lands on newer text. A tab left open on an older build would leave out what that build doesn't know
 * (DOC_SCHEMA), so its saves are refused.
 */

/** A document's text is ProseMirror JSON; past this many characters it's refused rather than half saved. */
export const MAX_CONTENT = 5_000_000;

const UUID = z.uuid();

const Save = z.object({
  /** The document schema its build knows (DOC_SCHEMA); the builds from before it was sent leave it out. */
  schema: z.number().int().min(0).default(0),
  revision: z.number().int().min(0),
  /** Names this save, so an editor that never heard back can tell its own save from someone else's. */
  attempt: z.uuid(),
  /** Who typed it, as the tab knew them: a save sent once someone else signed in to this browser is refused. */
  person: z.string().optional(),
  content: z.looseObject({
    type: z.literal("doc"),
    content: z.array(z.looseObject({ type: z.string() })).optional(),
  }),
});

/** The stale refusal's detail: the newer revision, who saved it, when, and with which attempt. */
const StaleDetail = z.object({
  revision: z.number().int().nullable().catch(null),
  updated_by_name: z.string().nullable().catch(null),
  updated_at: z.string().nullable().catch(null),
  save_id: z.string().nullable().catch(null),
});

export type StaleSave = z.infer<typeof StaleDetail>;

/** The locked refusal's detail: who holds the lease. */
const LockedDetail = z.object({ holder_name: z.string().nullable().catch(null) });

export type LockedSave = z.infer<typeof LockedDetail>;

/** What became of a save. */
export type SaveResult =
  /** Saved: the revision it made, which the next save names. */
  | { revision: number }
  /** Refused: someone (another tab, a colleague) saved a newer revision since it was read. */
  | { stale: StaleSave }
  /** Refused: someone else holds a live lease on the document (they're editing it). */
  | { locked: LockedSave }
  /** Refused: the document went to the trash since it was opened. */
  | { removed: true }
  /** Refused: it comes from a tab on an older build, which would leave out what that build doesn't know. */
  | { outdated: true }
  /** Refused: the tab's text was typed by someone other than who is signed in now. */
  | { otherPerson: true }
  /** read_only: this person may read the document but not edit it (shared as a viewer or commenter). */
  | { error: "missing" | "invalid" | "too_large" | "read_only" | "failed" };

/** A refusal's detail line: JSON, as the database sends it, or null. */
function detailJson(detail: string | undefined): unknown {
  try {
    return JSON.parse(detail ?? "null");
  } catch {
    return null;
  }
}

/** The stale refusal's detail as the database sent it (JSON in Postgres's detail line), or nothing known. */
function staleDetail(detail: string | undefined): StaleSave {
  const known = StaleDetail.safeParse(detailJson(detail));
  return known.success
    ? known.data
    : { revision: null, updated_by_name: null, updated_at: null, save_id: null };
}

/** The locked refusal's detail, or nothing known. */
function lockedDetail(detail: string | undefined): LockedSave {
  const known = LockedDetail.safeParse(detailJson(detail));
  return known.success ? known.data : { holder_name: null };
}

/** No document is ever at this revision: a save that names it writes nothing, and hears how the document stands. */
const NO_REVISION = -1;

/**
 * Saves a document's text, with its plain text for search, if it's still at the revision the editor read. `input`
 * is the request as sent: { schema, revision, attempt, content }. A document behind a wall is missing, as one that
 * isn't there is.
 *
 * A save from an older build writes nothing. It hears what any save would (missing, in the trash, someone else
 * editing, someone saved since: that tab then says to copy what was typed), and otherwise that it's outdated: the
 * document is still at the revision it read, so what it typed can be offered back after a reload.
 */
export async function saveDocumentText(
  id: string,
  input: unknown,
  /** The signed-in member, as the caller already read them: a save doesn't read the session again. */
  member: { userId: string },
): Promise<SaveResult> {
  const parsed = Save.safeParse(input);
  if (!UUID.safeParse(id).success || !parsed.success) return { error: "invalid" };
  const { revision, attempt } = parsed.data;
  if (parsed.data.person !== undefined && parsed.data.person !== member.userId)
    return { otherPerson: true };
  const outdated = parsed.data.schema < DOC_SCHEMA;
  const content = outdated ? { type: "doc" } : (parsed.data.content as DocJSON);
  const json = JSON.stringify(content);
  if (json.length > MAX_CONTENT) return { error: "too_large" };
  const { data, error } = await tryAsMember(member.userId, (q) =>
    call<number>(
      q,
      "public.document_save(doc => $1, expected_revision => $2, content => $3::jsonb, body_text => $4, attempt => $5)",
      [id, outdated ? NO_REVISION : revision, json, bodyText(content), attempt],
    ),
  );
  if (!error) return { revision: data };
  if (error.code === "P0001" && error.message === "stale") {
    const stale = staleDetail(error.detail);
    return outdated && stale.revision === revision ? { outdated: true } : { stale };
  }
  if (error.code === "P0001" && error.message === "locked")
    return { locked: lockedDetail(error.detail) };
  if (error.code === "P0001" && error.message === "removed") return { removed: true };
  if ((error.code === "P0001" && error.message === "read_only") || onlyViews(error)) return { error: "read_only" };
  if (error.code === "P0002") return { error: "missing" };
  if (error.code === "22P02" || error.code === "23514") return { error: "invalid" };
  console.error("[spector] Could not save a document", error);
  return { error: "failed" };
}
