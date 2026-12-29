"use server";

import { z } from "zod";
import { asViewer, pgCode } from "@/server/sql";

/*
 * The data quality list's Dismiss and its Undo (Task 33c). Accepting a suggestion is an edit, through
 * saveProperty. A dismissal keeps the value dismissed, so the suggestion comes back if the value changes; one
 * made again replaces the one before.
 */

export type Done = { ok: true } | { ok: false; message: string };

const Issue = z.object({
  object: z.enum(["client", "person"]),
  id: z.uuid(),
  issue: z.string().regex(/^(format:[a-z_]+|hubspot:(properties\.)?[a-z][a-z0-9_]{0,39}|roles|stale)$/),
  value: z.json(),
});
export type IssueInput = z.input<typeof Issue>;

const UNSEEN = "This record was deleted, or you can't open it.";
const FAILED = "That didn't save. Try again.";

export async function dismissIssue(input: IssueInput): Promise<Done> {
  const parsed = Issue.safeParse(input);
  if (!parsed.success) return { ok: false, message: FAILED };
  const { object, id, issue, value } = parsed.data;
  try {
    await asViewer(async (q, viewer) => {
      await q.query("delete from public.data_quality_dismissals where object = $1 and record_id = $2 and issue = $3", [object, id, issue]);
      await q.query("insert into public.data_quality_dismissals (workspace_id, object, record_id, issue, value) values ($1, $2, $3, $4, $5::jsonb)", [
        viewer.firm.id,
        object,
        id,
        issue,
        JSON.stringify(value),
      ]);
    });
    return { ok: true };
  } catch (error) {
    if (pgCode(error) === "42501") return { ok: false, message: UNSEEN };
    console.error("[spector] A data quality dismissal failed", error);
    return { ok: false, message: FAILED };
  }
}

export async function undoDismissIssue(input: IssueInput): Promise<Done> {
  const parsed = Issue.safeParse(input);
  if (!parsed.success) return { ok: false, message: FAILED };
  const { object, id, issue, value } = parsed.data;
  try {
    await asViewer((q) =>
      q.query("delete from public.data_quality_dismissals where object = $1 and record_id = $2 and issue = $3 and value = $4::jsonb", [object, id, issue, JSON.stringify(value)]),
    );
    return { ok: true };
  } catch (error) {
    console.error("[spector] Undoing a data quality dismissal failed", error);
    return { ok: false, message: FAILED };
  }
}
