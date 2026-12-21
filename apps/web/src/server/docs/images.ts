import "server-only";
import { createHash } from "node:crypto";
import {
  IMAGE_TYPES,
  imageTypeOf,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_SIDE,
  type ImageType,
} from "@spector/core/docs";
import { z } from "zod";
import { firmDbFromEnv } from "@/lib/db";
import type { Member } from "@/lib/member";
import { row, rows, tryAsMember, type DbError } from "@/server/sql";
import { imageStore, isImagePath, type ImageStore } from "./image-store";

/*
 * Images in documents (Task 19), as the signed-in person; the database decides who may, behind the matter walls
 * (supabase/migrations/20261224004240_document_images.sql). An upload takes three steps: start (the row, and a
 * signed URL the browser PUTs the bytes to), the PUT, and finish (the server reads the bytes back and checks
 * their size, hash and kind before the image is served; only the server marks an image ready). An image pasted
 * from another document is copied, file and all, and File > Make a copy copies the original's, so each document's
 * images go with it.
 */

export type ImageError = "missing" | "invalid" | "failed";

/** How long a signed read of an image is good for. The page asks again on its next load. */
export const READ_SECONDS = 300;

const Meta = z.object({
  contentType: z.enum(IMAGE_TYPES),
  bytes: z.number().int().min(1).max(MAX_IMAGE_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  width: z.number().int().min(1).max(MAX_IMAGE_SIDE),
  height: z.number().int().min(1).max(MAX_IMAGE_SIDE),
});
export type ImageMeta = z.infer<typeof Meta>;
const Id = z.uuid();

function imageError(error: DbError, what: string): { error: ImageError } {
  if (error.code === "P0002") return { error: "missing" };
  if (["23514", "23503", "23502", "22P02", "42501"].includes(error.code ?? "")) return { error: "invalid" };
  console.error(`[spector] Could not ${what}`, error);
  return { error: "failed" };
}

/**
 * Marks an image ready once its bytes were checked (or its file copied), as the server: the database lets nobody
 * else, so no member can skip the check. Only the image `member` started, still unfinished.
 */
async function markReady(member: Pick<Member, "userId">, id: string): Promise<boolean | "failed"> {
  try {
    const db = await firmDbFromEnv();
    if (!db) throw new Error("There is no firm database.");
    const r = await db.asServer((q) =>
      q.query<{ ready: boolean }>("select private.document_image_ready($1, $2) as ready", [id, member.userId]),
    );
    return r.rows[0]?.ready === true;
  } catch (err) {
    console.error("[spector] Could not mark an image ready", err);
    return "failed";
  }
}

function storeOrFail(): ImageStore | null {
  const store = imageStore();
  if (!store) console.error("[spector] Images have no store: set the Supabase secret key.");
  return store;
}

/** Starts an upload of an image into document `docId`: its id, and where the browser puts its bytes. */
export async function startImageUpload(
  member: Member,
  docId: string,
  meta: unknown,
): Promise<{ id: string; uploadUrl: string } | { error: ImageError }> {
  const doc = Id.safeParse(docId);
  const m = Meta.safeParse(meta);
  if (!doc.success || !m.success) return { error: "invalid" };
  const store = storeOrFail();
  if (!store) return { error: "failed" };
  const { data, error } = await tryAsMember(member.userId, (q) =>
    row<{ id: string; storage_path: string }>(
      q,
      "select * from public.document_image_add($1, $2, $3, $4, $5, $6)",
      [doc.data, m.data.contentType, m.data.bytes, m.data.sha256, m.data.width, m.data.height],
    ),
  );
  if (error) return imageError(error, "start an image upload");
  if (!data || !isImagePath(data.storage_path)) return { error: "failed" };
  try {
    return { id: data.id, uploadUrl: await store.signUpload(data.storage_path) };
  } catch (err) {
    console.error("[spector] Could not sign an image upload", err);
    await discard(member, data.id, store);
    return { error: "failed" };
  }
}

interface Stored {
  storage_path: string;
  content_type: ImageType;
  bytes: number;
  sha256: string;
  ready_at: string | null;
}

const readRow = (member: Member, id: string) =>
  tryAsMember(member.userId, (q) =>
    row<Stored>(
      q,
      "select storage_path, content_type, bytes, sha256, ready_at from public.document_images where id = $1",
      [id],
    ),
  );

/** Throws an unfinished upload away, row and file. Quiet: there's nothing more to do when it fails. */
async function discard(member: Pick<Member, "userId">, id: string, store: ImageStore): Promise<void> {
  const { data, error } = await tryAsMember(member.userId, (q) =>
    row<{ path: string | null }>(q, "select public.document_image_discard($1) as path", [id]),
  );
  if (error) console.error("[spector] Could not discard an image upload", error);
  const path = data?.path;
  if (path && isImagePath(path)) await store.remove([path]).catch((err) => console.error("[spector] Could not remove an image file", err));
}

/**
 * Finishes an upload: reads the bytes back and serves the image only when they're the size, hash and kind it was
 * started with. Bytes that don't match, or never came, are thrown away.
 */
export async function finishImageUpload(
  member: Member,
  imageId: string,
): Promise<{ ok: true } | { error: ImageError }> {
  const id = Id.safeParse(imageId);
  if (!id.success) return { error: "invalid" };
  const store = storeOrFail();
  if (!store) return { error: "failed" };
  const { data: stored, error } = await readRow(member, id.data);
  if (error) return imageError(error, "read an image");
  if (!stored) return { error: "missing" };
  if (stored.ready_at) return { ok: true };
  const bytes = await store.read(stored.storage_path).catch(() => null);
  const good =
    bytes !== null &&
    bytes.byteLength === stored.bytes &&
    createHash("sha256").update(bytes).digest("hex") === stored.sha256 &&
    imageTypeOf(bytes.subarray(0, 16)) === stored.content_type;
  if (!good) {
    await discard(member, id.data, store);
    return { error: "invalid" };
  }
  const ready = await markReady(member, id.data);
  if (ready === "failed") return { error: "failed" };
  return ready ? { ok: true } : { error: "missing" };
}

/** The most images one call resolves: more than any one paste holds. */
export const MAX_RESOLVE = 200;

/**
 * Images pasted into document `docId` that may be another document's. For each id, the id of this document's own
 * image for it: the same id when it already is one, else a copy made now, file and all. "missing" when the person
 * can't read it, or it's another firm's (the editor takes a pasted one out); "failed" when copying it failed.
 */
export async function resolveImages(
  member: Member,
  docId: string,
  imageIds: unknown,
): Promise<{ ids: Record<string, string> } | { error: ImageError }> {
  const doc = Id.safeParse(docId);
  const list = z.array(Id).max(MAX_RESOLVE).safeParse(imageIds);
  if (!doc.success || !list.success) return { error: "invalid" };
  const wanted = [...new Set(list.data)];
  if (wanted.length === 0) return { ids: {} };
  const own = await tryAsMember(member.userId, (q) =>
    rows<{ id: string }>(
      q,
      "select id from public.document_images where document_id = $1 and id = any($2::uuid[]) and ready_at is not null",
      [doc.data, wanted],
    ),
  );
  if (own.error) return imageError(own.error, "read a document's images");
  const ids: Record<string, string> = {};
  for (const r of own.data) ids[r.id] = r.id;
  const others = wanted.filter((id) => !(id in ids));
  if (others.length === 0) return { ids };
  const store = storeOrFail();
  if (!store) return { error: "failed" };
  for (const id of others) {
    const copied = await copyOne(member, id, doc.data, store);
    if ("id" in copied) ids[id] = copied.id;
    else if (copied.error === "missing" || copied.error === "invalid") ids[id] = "missing";
    else ids[id] = "failed";
  }
  return { ids };
}

async function copyOne(
  member: Pick<Member, "userId">,
  imageId: string,
  docId: string,
  store: ImageStore,
): Promise<{ id: string } | { error: ImageError }> {
  const { data, error } = await tryAsMember(member.userId, (q) =>
    row<{ id: string; storage_path: string; source_path: string; copied: boolean }>(
      q,
      "select * from public.document_image_copy($1, $2)",
      [imageId, docId],
    ),
  );
  if (error) return imageError(error, "copy an image");
  if (!data) return { error: "missing" };
  if (!data.copied) return { id: data.id };
  try {
    await store.copy(data.source_path, data.storage_path);
  } catch (err) {
    console.error("[spector] Could not copy an image file", err);
    await discard(member, data.id, store);
    return { error: "failed" };
  }
  const ready = await markReady(member, data.id);
  if (ready === "failed") return { error: "failed" };
  return ready ? { id: data.id } : { error: "missing" };
}

/** Where the page reads an image from, for a short while: null when there's no such image for this person, or it isn't ready. */
export async function imageReadUrl(
  member: Member,
  imageId: string,
): Promise<{ url: string } | { error: ImageError }> {
  const id = Id.safeParse(imageId);
  if (!id.success) return { error: "missing" };
  const store = storeOrFail();
  if (!store) return { error: "failed" };
  const { data, error } = await readRow(member, id.data);
  if (error) return imageError(error, "read an image");
  if (!data || !data.ready_at || !isImagePath(data.storage_path)) return { error: "missing" };
  try {
    return { url: await store.signRead(data.storage_path, READ_SECONDS) };
  } catch (err) {
    console.error("[spector] Could not sign an image read", err);
    return { error: "failed" };
  }
}

interface DocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

function imageIdsIn(node: DocNode, into = new Set<string>()): Set<string> {
  if (node.type === "image" && typeof node.attrs?.imageId === "string") into.add(node.attrs.imageId);
  for (const child of node.content ?? []) imageIdsIn(child, into);
  return into;
}

function withImageIds(node: DocNode, ids: Record<string, string>): DocNode {
  const id = node.type === "image" ? node.attrs?.imageId : undefined;
  const to = typeof id === "string" ? ids[id] : undefined;
  return {
    ...node,
    ...(to && Id.safeParse(to).success && to !== id ? { attrs: { ...node.attrs, imageId: to } } : {}),
    ...(node.content ? { content: node.content.map((c) => withImageIds(c, ids)) } : {}),
  };
}

/**
 * File > Make a copy, after the database copied the text: the original's images become the copy's own, file and
 * all, as the person who copied it (who could read the original). An image that can't be copied keeps its id, and
 * shows to those who can read the original. Quiet: the copy is made either way.
 */
export async function copyDocumentImages(member: Pick<Member, "userId">, docId: string): Promise<void> {
  const read = await tryAsMember(member.userId, (q) =>
    row<{ content: DocNode }>(q, "select content from public.documents where id = $1", [docId]),
  );
  if (read.error || !read.data) return;
  const content = read.data.content;
  const found = [...imageIdsIn(content)];
  if (found.length === 0) return;
  const store = storeOrFail();
  if (!store) return;
  const ids: Record<string, string> = {};
  for (const id of found) {
    if (!Id.safeParse(id).success) continue;
    const copied = await copyOne(member, id, docId, store);
    if ("id" in copied) ids[id] = copied.id;
  }
  if (Object.keys(ids).length === 0) return;
  try {
    const db = await firmDbFromEnv();
    if (!db) return;
    // The copy was made a moment ago and isn't open anywhere yet: its text is put back with the copies' ids.
    await db.asServer((q) =>
      q.query("update public.documents set content = $2::jsonb where id = $1", [
        docId,
        JSON.stringify(withImageIds(content, ids)),
      ]),
    );
  } catch (err) {
    console.error("[spector] Could not give a copied document its own images", err);
  }
}
