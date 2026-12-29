"use server";

import type { CustomProperty } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { importSetup } from "@/server/crm/imports";
import { call, row, tryAsViewer } from "@/server/sql";

/*
 * Import's small calls. The file itself goes to /api/crm/imports, since a server action's body is capped at 1 MB.
 */

export type ImportSetup = { ok: true; defs: CustomProperty[]; remembered: Record<string, string> | null; /** Whether it can start from something pasted. */ paste: boolean } | { ok: false; message: string };

/** What the Import sheet maps columns to: the firm's live properties of a kind, and the person's own last mapping. */
export async function loadImportSetup(object: "client" | "person"): Promise<ImportSetup> {
  if (object !== "client" && object !== "person") return { ok: false, message: "Only clients and people are imported." };
  try {
    return { ok: true, ...(await importSetup(object)) };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't open Import", err);
    return { ok: false, message: "Import didn't open. Try again." };
  }
}

/** What Undo import did: records sent to Recently deleted, those kept and why, values put back and left standing. */
export interface ImportUndone {
  deleted: number;
  kept: { id: string; reason: string }[];
  reverted: number;
  unchanged: number;
}

/** Refused with `undone`: it had been undone before, and that's what was taken back then. */
export type UndoImport = { ok: true; undone: ImportUndone } | { ok: false; message: string; undone?: ImportUndone };

/** Undo import: once, by whoever ran it or the firm's owners and admins. */
export async function undoImport(run: string): Promise<UndoImport> {
  if (!z.uuid().safeParse(run).success) return { ok: false, message: "That import can't be undone." };
  const { data, error } = await tryAsViewer((q) => call<ImportUndone>(q, "public.undo_import($1)", [run]));
  if (!error) return { ok: true, undone: data };
  if (error.code === "22023") {
    const { data: before } = await tryAsViewer((q) => row<{ undone: ImportUndone | null }>(q, "select undo_result as undone from public.import_runs where id = $1", [run]));
    return { ok: false, message: "This import has already been undone.", ...(before?.undone ? { undone: before.undone } : {}) };
  }
  if (error.code === "P0002" || error.code === "42501") return { ok: false, message: "Only whoever ran this import, or the firm's owners and admins, can undo it." };
  console.error("[spector] Couldn't undo an import", error);
  return { ok: false, message: "The import wasn't undone. Try again." };
}
