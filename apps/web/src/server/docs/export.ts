import "server-only";
import { asRejected, downloadName, parsePageSetup, type DocJSON, type LeftOut } from "@spector/core/docs";
import type { Member } from "@/lib/member";
import { row, rows, tryAsMember } from "@/server/sql";
import { imageStore, isImagePath } from "./image-store";
import { PDF_FONTS, writePdf } from "./pdf/write-pdf";
import { exportModel, WORD_FONTS } from "./word/model";
import { writeDocx, type WordImage } from "./word/write-docx";

/*
 * File > Download (Slice 7): a document as a Word file or a PDF, made from its last save, as the signed-in person.
 * Row-level security and the matter walls decide what they may read, so a document behind a wall, another firm's,
 * or one that was never there all answer "missing". Its images are read with the same rights, from its own images
 * only. Suggestions go out as if rejected (asRejected).
 */

export type ExportFormat = "docx" | "pdf";
export const EXPORT_FORMATS: readonly ExportFormat[] = ["docx", "pdf"];

export const EXPORT_TYPES: Record<ExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

export type ExportResult =
  | { bytes: Uint8Array; fileName: string; type: string; leftOut: LeftOut }
  | { error: "missing" | "failed" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A removed document reads for this long (the trash's 30 days); after that it is gone. */
const RESTORABLE_MS = 30 * 24 * 60 * 60 * 1000;

/** The most images one download reads. A document past it shows the rest by their descriptions. */
const MAX_IMAGES = 200;

const KINDS: Record<string, WordImage["type"]> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };

function imageIdsIn(node: DocJSON, into = new Set<string>()): Set<string> {
  const id = node.type === "image" ? node.attrs?.imageId : undefined;
  if (typeof id === "string" && UUID.test(id)) into.add(id);
  for (const child of node.content ?? []) imageIdsIn(child, into);
  return into;
}

interface ImageRow {
  id: string;
  storage_path: string;
  content_type: string;
  width: number;
  height: number;
}

/** Document `id` as `format`, from its last save, read as `member`. */
export async function exportDocument(
  member: Pick<Member, "userId">,
  id: string,
  format: ExportFormat,
): Promise<ExportResult> {
  if (!UUID.test(id)) return { error: "missing" };
  const read = await tryAsMember(member.userId, async (q) => {
    const doc = await row<{ title: string; content: DocJSON; page_setup: unknown; deleted_at: string | null }>(
      q,
      "select title, content, page_setup, deleted_at from public.documents where id = $1",
      [id],
    );
    if (!doc) return null;
    const content = asRejected(doc.content);
    const wanted = [...imageIdsIn(content)].slice(0, MAX_IMAGES);
    const images = wanted.length
      ? await rows<ImageRow>(
          q,
          `select id, storage_path, content_type, width, height from public.document_images
           where document_id = $1 and id = any($2::uuid[]) and ready_at is not null`,
          [id, wanted],
        )
      : [];
    return { ...doc, content, images };
  });
  if (read.error) {
    if (read.error.code === "22P02") return { error: "missing" };
    console.error("[spector] Could not read a document to download", read.error);
    return { error: "failed" };
  }
  const doc = read.data;
  if (!doc) return { error: "missing" };
  if (doc.deleted_at && Date.now() - new Date(doc.deleted_at).getTime() > RESTORABLE_MS) return { error: "missing" };

  try {
    const images = await imageBytes(doc.images);
    const model = exportModel({
      title: doc.title,
      content: doc.content,
      pageSetup: parsePageSetup(doc.page_setup),
      fonts: format === "pdf" ? PDF_FONTS : WORD_FONTS,
    });
    const source = (imageId: string) => images.get(imageId);
    const { bytes, leftOut } =
      format === "pdf"
        ? await writePdf(model, source)
        : {
            bytes: await writeDocx(model, source),
            leftOut: { characters: [], pictures: [...model.imageIds].filter((imageId) => !images.has(imageId)).length },
          };
    return { bytes, leftOut, fileName: downloadName(doc.title, format), type: EXPORT_TYPES[format] };
  } catch (err) {
    console.error(`[spector] Could not make a document's ${format}`, err);
    return { error: "failed" };
  }
}

/** The images' bytes. One that can't be read goes out as its description, as a missing one does. */
async function imageBytes(list: readonly ImageRow[]): Promise<Map<string, WordImage>> {
  const out = new Map<string, WordImage>();
  const usable = list.filter((r) => KINDS[r.content_type] && isImagePath(r.storage_path));
  if (usable.length === 0) return out;
  const store = imageStore();
  if (!store) {
    console.error("[spector] Images have no store: a download shows them by their descriptions.");
    return out;
  }
  await Promise.all(
    usable.map(async (r) => {
      try {
        const data = await store.read(r.storage_path);
        if (data) out.set(r.id, { data, type: KINDS[r.content_type]!, width: r.width, height: r.height });
      } catch (err) {
        console.error("[spector] Could not read an image to download", err);
      }
    }),
  );
  return out;
}
