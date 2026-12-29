import {
  copyDocument,
  createDocument,
  moveDocument,
  removeDocument,
  restoreDocument,
  starDocument,
} from "@/app/(paper)/(app)/docs/actions";
import { mergeFieldLabel } from "@spector/core/docs";
import type { NotifyOptions } from "../shell/shell-context";
import type { Undo } from "../shell/toasts";
import { filingLabel, type DocFiling } from "./filing";

/*
 * New document, Make a copy, Move, Star and Move to trash, with what each says and the trash's Undo: one
 * copy for the Docs home (docs-home.tsx, and its row menu in recents.tsx) and the editor's File
 * menu (doc-file-actions.ts), so the two never word a failure differently. Each call says how it
 * went through `notify`; its caller does only what follows on its own page (update the row and
 * refresh, or open the document).
 */

type Notify = (text: string, options?: NotifyOptions) => void;

const GONE = "This document isn't there any more.";
/** Shared with them as a viewer, or on a matter they were given to look at. */
export const VIEW_ONLY_DOC = "You can view this document, not change it.";
const VIEW_ONLY_PLACE = "You can view that matter or client, not file documents there. Pick another.";

/** Makes a document filed there (blank, or from a template): its id; null once why not is said. */
export async function createWithNotice(
  to: DocFiling,
  templateId: string | null,
  notify: Notify,
): Promise<string | null> {
  let result: Awaited<ReturnType<typeof createDocument>>;
  try {
    result = await createDocument({
      clientId: to.client.id,
      matterId: to.matter?.id ?? null,
      templateId,
    });
  } catch {
    result = { error: "failed" };
  }
  if ("error" in result) {
    notify(
      result.error === "missing"
        ? "That template isn't there any more. Pick another."
        : result.error === "view_only"
          ? VIEW_ONLY_PLACE
        : result.error === "invalid"
          ? "A document can't be filed there. Pick another client or matter."
          : "Couldn't create the document. Try again.",
      { tone: "danger" },
    );
    return null;
  }
  // The template's fields the record couldn't fill are left in the text, flagged, for the writer.
  if (result.missing.length) {
    const names = result.missing.map(mergeFieldLabel);
    notify(
      names.length === 1
        ? `Fill in ${names[0]}: the record doesn't have it.`
        : `Fill in ${names.length} fields the record doesn't have: ${names.join(", ")}.`,
      { tone: "info" },
    );
  }
  return result.id;
}

/** Makes a copy: its id, once "Copy made" is said; null once what went wrong is said. */
export async function copyWithNotice(id: string, notify: Notify): Promise<string | null> {
  let result: Awaited<ReturnType<typeof copyDocument>>;
  try {
    result = await copyDocument(id);
  } catch {
    result = { error: "failed" };
  }
  if ("error" in result) {
    notify(
      result.error === "missing"
        ? GONE
        : result.error === "view_only"
          ? "You can view this document's matter or client, not add a copy to it."
          : result.error === "invalid"
          ? "A copy can't be filed where this document is: its client or matter was deleted. Move it first."
          : "Couldn't copy the document. Try again.",
      { tone: "danger" },
    );
    return null;
  }
  notify("Copy made");
  return result.id;
}

const sameFiling = (a: DocFiling, b: DocFiling) =>
  a.client.id === b.client.id && (a.matter?.id ?? null) === (b.matter?.id ?? null);

/**
 * Files it elsewhere: "moved" once "Moved to …" is said, "unchanged" when it's filed there already
 * (nothing said), "failed" once what went wrong is said.
 */
export async function moveWithNotice(
  id: string,
  from: DocFiling,
  to: DocFiling,
  notify: Notify,
): Promise<"moved" | "unchanged" | "failed"> {
  if (sameFiling(from, to)) return "unchanged";
  let result: Awaited<ReturnType<typeof moveDocument>>;
  try {
    result = await moveDocument(id, { clientId: to.client.id, matterId: to.matter?.id ?? null });
  } catch {
    result = { error: "failed" };
  }
  if ("error" in result) {
    notify(
      result.error === "missing"
        ? GONE
        : result.error === "view_only"
          ? "To move a document, you need to work on both the place it's in and the place it goes."
          : result.error === "invalid"
          ? "That matter isn't one of the client's. Pick another."
          : "Couldn't move the document. Try again.",
      { tone: "danger" },
    );
    return "failed";
  }
  notify(`Moved to ${filingLabel(to)}`);
  return "moved";
}

/** Moves it to the trash: true when it's there; false once what went wrong is said. */
export async function removeWithNotice(id: string, notify: Notify): Promise<boolean> {
  let result: Awaited<ReturnType<typeof removeDocument>>;
  try {
    result = await removeDocument(id);
  } catch {
    result = { error: "failed" };
  }
  if ("error" in result) {
    notify(
      result.error === "missing"
        ? GONE
        : result.error === "view_only"
          ? VIEW_ONLY_DOC
          : "Couldn't remove the document. Try again.",
      { tone: "danger" },
    );
    return false;
  }
  return true;
}

/** Stars it, or takes the star off: nothing is said unless it didn't work. */
export async function starWithNotice(id: string, on: boolean, notify: Notify): Promise<boolean> {
  let result: Awaited<ReturnType<typeof starDocument>>;
  try {
    result = await starDocument(id, on);
  } catch {
    result = { error: "failed" };
  }
  if ("ok" in result) return true;
  notify(
    result.error === "missing"
      ? GONE
      : on
        ? "Couldn't star the document. Try again."
        : "Couldn't take the star off. Try again.",
    { tone: "danger" },
  );
  return false;
}

/** The trash toast's Undo: restores the document, then `after` (its page shows it again). */
export function restoreUndo(id: string, after: () => void): Undo {
  return {
    done: "Document restored",
    run: async () => {
      const back = await restoreDocument(id).catch(() => ({ error: "failed" as const }));
      if (!("ok" in back)) return false;
      after();
      return true;
    },
  };
}
