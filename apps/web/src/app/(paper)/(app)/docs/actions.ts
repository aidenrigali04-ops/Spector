"use server";

import {
  MAX_STYLE_SIZE,
  MIN_STYLE_SIZE,
  PAPER_SIZE_IDS,
  STYLE_COLORS,
  STYLE_FONTS,
  STYLE_IDS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_DESCRIPTION_MAX,
  TEMPLATE_NAME_MAX,
  draftedLeft,
  parsePageSetup,
  parseStyles,
  type DocJSON,
  type DocStyles,
  type PageSetup,
} from "@spector/core/docs";
import { z } from "zod";
import { saveDocClause, type ClauseProblem } from "@/server/docs/clauses";
import { copyDocumentImages } from "@/server/docs/images";
import { fillNewDocument } from "@/server/docs/templates";
import { onlyViews } from "@/server/crm/view-only";
import { call, row, tryAsViewer, type DbError } from "@/server/sql";

/*
 * What a document does as the signed-in person: start one (blank or from a template), rename, move, copy, remove
 * and restore it, set up its pages, star it, and note that it was opened; the firm's default paragraph styles; and the firm's dictionary. Its text saves through
 * /api/docs/[id]/save (server/docs/save.ts), whose body has no 1 MB cap. The database decides who may, behind the
 * matter walls: a document behind one answers as a missing one does, and filing on a matter or under a client
 * the person can't read fails as filing on a missing one does. None of them reads the page again: the editor on
 * screen already shows the change, and a page read would replace what someone is typing; the Docs home refreshes
 * its own list after its own changes.
 */

/** Why a change to a document didn't happen. */
type DocError = "missing" | "invalid" | "failed";

/** The database's refusals, as the screen tells them: not there (or not theirs to see), not allowed, or anything else. */
function docError(error: DbError, what: string): { error: DocError } {
  if (error.code === "P0002") return { error: "missing" };
  // A filing that doesn't fit (a matter of another client, a deleted client or matter, a client or matter the
  // person can't read, which fails as a missing one does), or a malformed value.
  if (["23514", "23503", "23502", "22P02", "42501"].includes(error.code ?? ""))
    return { error: "invalid" };
  console.error(`[spector] Could not ${what}`, error);
  return { error: "failed" };
}

/** The same for what files, renames or removes a document, where they may be able to look at it and no more. */
type FileError = DocError | "view_only";
const readsOnly = (error: DbError) => onlyViews(error) || (error.code === "P0001" && error.message === "read_only");
const fileError = (error: DbError, what: string): { error: FileError } => (readsOnly(error) ? { error: "view_only" } : docError(error, what));

const Id = z.uuid();
const Filing = z.object({ clientId: z.uuid(), matterId: z.uuid().nullable() });
const Create = Filing.extend({ templateId: z.uuid().nullable() });

/**
 * Starts a document filed under a client, and one of its matters when given: blank and called "Untitled
 * document", or a copy of a template's text (and its plain text, for search) under the template's name. One call:
 * the database copies the template, or refuses one that isn't there.
 */
export async function createDocument(input: {
  clientId: string;
  matterId: string | null;
  templateId: string | null;
}): Promise<{ id: string; missing: string[] } | { error: FileError }> {
  const parsed = Create.safeParse(input);
  if (!parsed.success) return { error: "invalid" };
  const { clientId, matterId, templateId } = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const id = await call<string>(
      q,
      "public.document_create(ws => $1, client => $2, matter => $3, title => null, template => $4)",
      [viewer.firm.id, clientId, matterId, templateId],
    );
    // A template's merge fields fill from the client and matter, in the same write.
    const { missing } = templateId ? await fillNewDocument(q, viewer, id) : { missing: [] };
    return { id, missing };
  });
  if (error) return fileError(error, "create a document");
  return data;
}

const TemplateDraft = z.object({
  name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX),
  category: z.enum(TEMPLATE_CATEGORIES),
  description: z.string().trim().max(TEMPLATE_DESCRIPTION_MAX),
});

/** Why a document couldn't be saved as a template, as the dialog says it. */
export type TemplateError = DocError | "name_taken" | "has_images" | "has_suggestions" | "unread";

/**
 * File > Save as template: the document, as last saved, as one of the firm's templates. An admin's is approved at
 * once; anyone else's waits for an admin (`approved: false`). What Spector wrote in it has to have been read: every
 * document made from it would have those paragraphs with nothing to say so.
 */
export async function saveAsTemplate(
  id: string,
  draft: { name: string; category: string; description: string },
): Promise<{ id: string; approved: boolean } | { error: TemplateError }> {
  const parsed = TemplateDraft.safeParse(draft);
  if (!Id.safeParse(id).success || !parsed.success) return { error: "invalid" };
  const { data, error } = await tryAsViewer(async (q) => {
    const doc = await row<{ content: DocJSON }>(q, "select content from public.documents where id = $1", [id]);
    if (doc && draftedLeft(doc.content).paragraphs > 0) return { error: "unread" as const };
    const tpl = await call<string>(
      q,
      "public.document_template_save(doc => $1, name => $2, category => $3, description => $4)",
      [id, parsed.data.name, parsed.data.category, parsed.data.description],
    );
    const saved = await row<{ status: string }>(q, "select status from public.document_templates where id = $1", [tpl]);
    return { id: tpl, approved: saved?.status === "approved" };
  });
  if (!error) return data;
  if (error.code === "23505") return { error: "name_taken" };
  if (error.code === "22023" && (error.message === "has_images" || error.message === "has_suggestions"))
    return { error: error.message };
  return docError(error, "save a template");
}

/**
 * Insert > Save as clause: what's selected, as one of the firm's clauses, there for every document and agreement at
 * once. `text` is the selected blocks as JSON, `schema` the document schema this tab knows.
 */
export async function saveAsClause(draft: {
  title: string;
  category: string;
  text: string;
  schema: number;
}): Promise<{ id: string } | { error: ClauseProblem }> {
  return saveDocClause(draft);
}

/** The gallery's Approve: an admin lets the firm use a waiting template. */
export async function approveTemplate(id: string): Promise<{ ok: true } | { error: DocError }> {
  if (!Id.safeParse(id).success) return { error: "invalid" };
  const { error } = await tryAsViewer((q) => q.query("select public.document_template_approve($1)", [id]));
  return error ? docError(error, "approve a template") : { ok: true };
}

/** The gallery's Remove: its maker or an admin takes a firm template out. Documents made from it keep their text. */
export async function removeTemplate(id: string): Promise<{ ok: true } | { error: DocError }> {
  if (!Id.safeParse(id).success) return { error: "invalid" };
  const { error } = await tryAsViewer((q) => q.query("select public.document_template_remove($1)", [id]));
  return error ? docError(error, "remove a template") : { ok: true };
}

/** Files a document under another client, or another matter. A matter files it under that matter's client. */
export async function moveDocument(
  id: string,
  filing: { clientId: string; matterId: string | null },
): Promise<{ ok: true } | { error: FileError }> {
  const parsed = Filing.safeParse(filing);
  if (!Id.safeParse(id).success || !parsed.success) return { error: "invalid" };
  const { error } = await tryAsViewer((q) =>
    call<null>(q, "public.document_move(doc => $1, client => $2, matter => $3)", [
      id,
      parsed.data.clientId,
      parsed.data.matterId,
    ]),
  );
  return error ? fileError(error, "move a document") : { ok: true };
}

/**
 * Makes a copy, "Copy of …", filed where the document is, owned by whoever copied it; its images are copies of the
 * original's, the copy's own.
 */
export async function copyDocument(id: string): Promise<{ id: string } | { error: FileError }> {
  if (!Id.safeParse(id).success) return { error: "invalid" };
  const { data, error } = await tryAsViewer(async (q, viewer) => ({
    id: await call<string>(q, "public.document_copy(doc => $1)", [id]),
    userId: viewer.id,
  }));
  if (error) return fileError(error, "copy a document");
  await copyDocumentImages({ userId: data.userId }, data.id);
  return { id: data.id };
}

/** Puts a document in the trash, where it can be restored for 30 days. */
export async function removeDocument(id: string): Promise<{ ok: true } | { error: FileError }> {
  if (!Id.safeParse(id).success) return { error: "invalid" };
  const { error } = await tryAsViewer((q) =>
    call<null>(q, "public.document_remove(doc => $1)", [id]),
  );
  return error ? fileError(error, "remove a document") : { ok: true };
}

const Rename = z.object({ id: z.uuid(), title: z.string().max(10_000) });

/**
 * Renames a document. The database tidies the title (trimmed, "Untitled document" when empty, cut at 200
 * characters) and returns it as stored.
 */
export async function renameDocument(
  id: string,
  title: string,
): Promise<{ title: string } | { error: "missing" | "view_only" | "failed" }> {
  const parsed = Rename.safeParse({ id, title });
  if (!parsed.success) return { error: "failed" };
  const { data, error } = await tryAsViewer((q) =>
    call<string>(q, "public.document_rename(doc => $1, title => $2)", [
      parsed.data.id,
      parsed.data.title,
    ]),
  );
  if (!error) return { title: data };
  if (error.code === "P0002") return { error: "missing" };
  if (readsOnly(error)) return { error: "view_only" };
  console.error("[spector] Could not rename a document", error);
  return { error: "failed" };
}

const Margins = z.strictObject({
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
});
const PageSetupInput = z.strictObject({
  size: z.enum(PAPER_SIZE_IDS),
  orientation: z.enum(["portrait", "landscape"]),
  margins: Margins,
  pageless: z.boolean(),
});

/**
 * Sets a document's page setup (File > Page setup): its own row, not the text's save, so it never waits on or
 * races a save. The database checks the margins leave an inch of text, as the dialog does, and returns the setup
 * as stored.
 */
export async function setDocumentPageSetup(
  id: string,
  setup: PageSetup,
): Promise<{ setup: PageSetup } | { error: DocError }> {
  const parsed = PageSetupInput.safeParse(setup);
  if (!Id.safeParse(id).success || !parsed.success) return { error: "invalid" };
  const { data, error } = await tryAsViewer((q) =>
    call<unknown>(q, "public.document_page_setup(doc => $1, setup => $2::jsonb)", [
      id,
      JSON.stringify(parsed.data),
    ]),
  );
  if (error) return docError(error, "change a document's page setup");
  return { setup: parsePageSetup(data) };
}

/** Stars a document for the signed-in person, or takes their star off. Nobody else sees it. */
export async function starDocument(
  id: string,
  on: boolean,
): Promise<{ ok: true } | { error: "missing" | "failed" }> {
  if (!Id.safeParse(id).success || typeof on !== "boolean") return { error: "failed" };
  const { error } = await tryAsViewer((q) =>
    call<null>(q, `public.document_star(doc => $1, "on" => $2)`, [id, on]),
  );
  if (!error) return { ok: true };
  if (error.code === "P0002") return { error: "missing" };
  console.error("[spector] Could not star a document", error);
  return { error: "failed" };
}

/** Brings a document back from the trash, within 30 days of its removal. */
export async function restoreDocument(
  id: string,
): Promise<{ ok: true } | { error: "expired" | "missing" | "view_only" | "failed" }> {
  if (!Id.safeParse(id).success) return { error: "missing" };
  const { error } = await tryAsViewer((q) =>
    call<null>(q, "public.document_restore(doc => $1)", [id]),
  );
  if (!error) return { ok: true };
  if (error.code === "P0001" && error.message === "expired") return { error: "expired" };
  if (error.code === "P0002") return { error: "missing" };
  if (readsOnly(error)) return { error: "view_only" };
  console.error("[spector] Could not restore a document", error);
  return { error: "failed" };
}

/** Notes that the signed-in person opened a document, for their recents. Quietly does nothing if it can't. */
export async function markDocumentOpened(id: string): Promise<void> {
  if (!Id.safeParse(id).success) return;
  const { error } = await tryAsViewer((q) =>
    call<null>(q, "public.document_opened(doc => $1)", [id]),
  );
  if (error && error.code !== "P0002")
    console.error("[spector] Could not note a document as opened", error);
}

const Style = z.strictObject({
  font: z
    .string()
    .refine((font) => STYLE_FONTS.includes(font))
    .nullable(),
  size: z.number().min(MIN_STYLE_SIZE).max(MAX_STYLE_SIZE),
  bold: z.boolean(),
  italic: z.boolean(),
  color: z
    .string()
    .refine((color) => STYLE_COLORS.includes(color))
    .nullable(),
});
const StylesInput = z.strictObject(
  Object.fromEntries(STYLE_IDS.map((id) => [id, Style])) as Record<
    (typeof STYLE_IDS)[number],
    typeof Style
  >,
);

/** Deploy window: the firm's default styles' table or functions aren't in this database yet. */
const STYLES_MISSING = new Set(["42P01", "42883"]);

/**
 * Paragraph styles > Options > Save as the firm's default styles: new documents start with a copy of these. Owners
 * and admins only: the database refuses anyone else (forbidden), and says what it stored. Unavailable while the
 * database doesn't have them yet (the app deploys a moment before its migration lands).
 */
export async function saveFirmStyles(
  styles: DocStyles,
): Promise<{ styles: DocStyles } | { error: "forbidden" | "invalid" | "unavailable" | "failed" }> {
  const parsed = StylesInput.safeParse(styles);
  if (!parsed.success) return { error: "invalid" };
  const { data, error } = await tryAsViewer((q, viewer) =>
    call<unknown>(q, "public.document_style_defaults_save(ws => $1, styles => $2::jsonb)", [
      viewer.firm.id,
      JSON.stringify(parsed.data),
    ]),
  );
  if (!error) return { styles: parseStyles(data) };
  if (error.code === "42501") return { error: "forbidden" };
  if (error.code === "23514") return { error: "invalid" };
  if (STYLES_MISSING.has(error.code ?? "")) return { error: "unavailable" };
  console.error("[spector] Could not save the firm's default styles", error);
  return { error: "failed" };
}

/** One word, as table firm_words takes it: 1 to 64 characters, no space. */
const FirmWord = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((w) => !/\s/u.test(w));

/** Deploy window: the firm's dictionary's table or functions aren't in this database yet. */
const FIRM_WORDS_MISSING = new Set(["42P01", "42883"]);

type FirmWordError = "forbidden" | "invalid" | "unavailable" | "failed";

function firmWordError(error: DbError, what: string): { error: FirmWordError } {
  if (error.code === "42501") return { error: "forbidden" };
  if (error.code === "23514") return { error: "invalid" };
  if (FIRM_WORDS_MISSING.has(error.code ?? "")) return { error: "unavailable" };
  console.error(`[spector] Could not ${what}`, error);
  return { error: "failed" };
}

/**
 * A misspelling's menu > Add to the firm's dictionary: from now on spelling takes the word as right in every
 * document of the firm. Any member may; the database says the word as it keeps it (the first one added, when
 * it's there already in another case).
 */
export async function addFirmWord(
  word: string,
): Promise<{ word: string } | { error: FirmWordError }> {
  const parsed = FirmWord.safeParse(word);
  if (!parsed.success) return { error: "invalid" };
  const { data, error } = await tryAsViewer((q, viewer) =>
    call<string>(q, "public.firm_word_add(ws => $1, word => $2)", [viewer.firm.id, parsed.data]),
  );
  if (error) return firmWordError(error, "add a word to the firm's dictionary");
  return { word: data };
}

/**
 * Tools > Spelling and grammar > Firm dictionary > Remove: spelling checks the word again everywhere. Owners
 * and admins only: the database refuses anyone else (forbidden). Whether it was there.
 */
export async function removeFirmWord(
  word: string,
): Promise<{ removed: boolean } | { error: FirmWordError }> {
  const parsed = FirmWord.safeParse(word);
  if (!parsed.success) return { error: "invalid" };
  const { data, error } = await tryAsViewer((q, viewer) =>
    call<boolean>(q, "public.firm_word_remove(ws => $1, word => $2)", [
      viewer.firm.id,
      parsed.data,
    ]),
  );
  if (error) return firmWordError(error, "remove a word from the firm's dictionary");
  return { removed: data };
}
