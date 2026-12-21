"use server";

import { requireMember } from "@/lib/member";
import {
  finishImageUpload as finish,
  resolveImages as resolve,
  startImageUpload as start,
  type ImageError,
} from "@/server/docs/images";

/*
 * Images in a document, as the signed-in person (server/docs/images.ts): start an upload, finish it once the
 * bytes are in, and make another document's images this one's (pasted, or there since a copy). The bytes themselves
 * never come through here.
 */

export async function startImageUpload(
  docId: string,
  meta: { contentType: string; bytes: number; sha256: string; width: number; height: number },
): Promise<{ id: string; uploadUrl: string } | { error: ImageError }> {
  return start(await requireMember(), docId, meta);
}

export async function finishImageUpload(imageId: string): Promise<{ ok: true } | { error: ImageError }> {
  return finish(await requireMember(), imageId);
}

export async function resolveImages(
  docId: string,
  imageIds: string[],
): Promise<{ ids: Record<string, string> } | { error: ImageError }> {
  return resolve(await requireMember(), docId, imageIds);
}
