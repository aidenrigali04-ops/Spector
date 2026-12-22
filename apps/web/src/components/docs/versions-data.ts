"use client";

import type { DocJSON } from "@spector/core/docs";
import type { VersionOp, VersionView } from "@/server/docs/versions";

/*
 * The page's side of version history (Slice 5): the list from /api/docs/[id]/versions, one version's text from
 * /versions/[version], and naming. Each answer is the list as kept, newest first.
 */

export type { VersionView } from "@/server/docs/versions";

export type VersionsFailure = "missing" | "removed" | "invalid" | "off" | "failed";

/** What a request that failed says. */
export const VERSION_MESSAGES: Record<VersionsFailure, string> = {
  missing: "That version isn't there any more",
  removed: "This document is in the trash",
  invalid: "Couldn't save that name",
  off: "Version history isn't available yet",
  failed: "Couldn't reach version history. Try again.",
};

const FAILURE: Record<string, VersionsFailure> = {
  not_found: "missing",
  removed: "removed",
  invalid: "invalid",
  bad_request: "invalid",
  too_large: "invalid",
  unsupported: "invalid",
  off: "off",
};

const failure = (error: string | undefined): VersionsFailure =>
  (error && FAILURE[error]) || "failed";

export type VersionsAnswer =
  { versions: VersionView[]; named?: string } | { error: VersionsFailure };
export type VersionAnswer =
  { version: VersionView & { content: DocJSON } } | { error: VersionsFailure };

/** The document's versions, newest first; with `op`, after naming one. */
export async function askVersions(docId: string, op?: VersionOp): Promise<VersionsAnswer> {
  try {
    const res = await fetch(`/api/docs/${docId}/versions`, {
      method: op ? "POST" : "GET",
      headers: op ? { "content-type": "application/json" } : undefined,
      body: op ? JSON.stringify(op) : undefined,
      cache: "no-store",
    });
    const body = (await res.json()) as { versions?: VersionView[]; named?: string; error?: string };
    if (res.ok && body.versions) return { versions: body.versions, named: body.named };
    return { error: failure(body.error) };
  } catch {
    return { error: "failed" };
  }
}

/** One version, with its text. */
export async function askVersion(
  docId: string,
  versionId: string,
  signal?: AbortSignal,
): Promise<VersionAnswer> {
  try {
    const res = await fetch(`/api/docs/${docId}/versions/${versionId}`, {
      cache: "no-store",
      signal,
    });
    const body = (await res.json()) as {
      version?: VersionView & { content: DocJSON };
      error?: string;
    };
    if (res.ok && body.version) return { version: body.version };
    return { error: failure(body.error) };
  } catch {
    return { error: "failed" };
  }
}
