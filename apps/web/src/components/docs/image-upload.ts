import { imageTypeOf, MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, type ImageType } from "@spector/core/docs";

/*
 * An image file on its way into a document (Task 19): checked here first (its kind by its bytes, its size, and
 * that the browser can draw it), then its bytes PUT where the server says and checked again there.
 */

export interface PreparedImage {
  file: Blob;
  contentType: ImageType;
  bytes: number;
  sha256: string;
  width: number;
  height: number;
}

export const IMAGE_MESSAGES = {
  kind: "Only PNG, JPEG, GIF and WebP images can go in a document.",
  size: "An image can be up to 10 MB.",
  unreadable: "That image couldn't be read.",
  failed: "The image didn't upload. Try again.",
  place: "An image can't go here.",
  missing: "This document isn't there any more.",
  gone: "The image wasn't put in: the text it was going into was deleted.",
} as const;

export type ImageProblem = keyof typeof IMAGE_MESSAGES;

const hex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

/** Its pixel size, as the browser draws it; null when it can't. */
async function sizeOf(file: Blob): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/** Checks a file and reads what its upload needs, or says why it can't go in. */
export async function prepareImage(file: Blob): Promise<PreparedImage | { problem: ImageProblem }> {
  if (file.size === 0) return { problem: "unreadable" };
  if (file.size > MAX_IMAGE_BYTES) return { problem: "size" };
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return { problem: "unreadable" };
  }
  const contentType = imageTypeOf(new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength)));
  if (!contentType) return { problem: "kind" };
  const size = await sizeOf(file);
  if (!size || size.width < 1 || size.height < 1) return { problem: "unreadable" };
  if (size.width > MAX_IMAGE_SIDE || size.height > MAX_IMAGE_SIDE) return { problem: "size" };
  const sha256 = hex(await crypto.subtle.digest("SHA-256", buffer));
  return { file, contentType, bytes: buffer.byteLength, sha256, ...size };
}

export interface ImageCalls {
  start: (
    meta: Omit<PreparedImage, "file">,
  ) => Promise<{ id: string; uploadUrl: string } | { error: "missing" | "invalid" | "failed" }>;
  finish: (id: string) => Promise<{ ok: true } | { error: "missing" | "invalid" | "failed" }>;
}

/** Puts a prepared image into the document: its id once the server has checked it. */
export async function uploadImage(
  image: PreparedImage,
  calls: ImageCalls,
  put: typeof fetch = fetch,
): Promise<{ id: string } | { problem: ImageProblem }> {
  const { file, ...meta } = image;
  try {
    const started = await calls.start(meta);
    if ("error" in started) return { problem: started.error === "missing" ? "missing" : "failed" };
    const sent = await put(started.uploadUrl, {
      method: "PUT",
      body: file,
      headers: { "content-type": image.contentType },
    });
    if (!sent.ok) return { problem: "failed" };
    const finished = await calls.finish(started.id);
    return "ok" in finished ? { id: started.id } : { problem: "failed" };
  } catch {
    return { problem: "failed" };
  }
}
