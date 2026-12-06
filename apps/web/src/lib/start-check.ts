"use client";

import type { SpectorModelId } from "@spector/core";
import { formatBytes, startErrorCopy, type StartError } from "./run-ui";

/** What a check runs on: pasted or typed text, or one uploaded file. */
export type CheckSource = { kind: "text"; text: string; name: string } | { kind: "file"; file: File };

/** The document card's facts about a run, kept for the tab's session with its run id. */
export interface RunRecord {
  runId: string;
  name: string;
  size: string;
}

export function describeSource(source: CheckSource): { name: string; size: string } {
  if (source.kind === "file") return { name: source.file.name, size: formatBytes(source.file.size) };
  return { name: source.name, size: formatBytes(new TextEncoder().encode(source.text).byteLength) };
}

/** `POST /api/checks`: JSON for text, a form upload for a file. */
export async function startCheck(
  source: CheckSource,
  spectorModel: SpectorModelId,
): Promise<{ ok: true; runId: string } | { ok: false; error: StartError }> {
  let res: Response;
  try {
    if (source.kind === "file") {
      const form = new FormData();
      form.set("file", source.file, source.file.name);
      form.set("spectorModel", spectorModel);
      res = await fetch("/api/checks", { method: "POST", body: form });
    } else {
      res = await fetch("/api/checks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: source.text, spectorModel }),
      });
    }
  } catch {
    return { ok: false, error: startErrorCopy(null, undefined) };
  }

  const body = (await res.json().catch(() => null)) as { runId?: unknown; error?: unknown } | null;
  if (res.ok && typeof body?.runId === "string" && body.runId) return { ok: true, runId: body.runId };
  return { ok: false, error: startErrorCopy(res.ok ? 500 : res.status, typeof body?.error === "string" ? body.error : undefined) };
}

// ---------------------------------------------------------------------------------------------
// The current run's source, for Retry. Kept in memory only, never in storage: a pasted brief may be
// privileged. After a refresh, Retry asks for the document again (`retryUnavailableCopy`).

let remembered: { runId: string; source: CheckSource } | null = null;

export function rememberSource(runId: string, source: CheckSource): void {
  remembered = { runId, source };
}

export function recallSource(runId: string): CheckSource | null {
  return remembered?.runId === runId ? remembered.source : null;
}

export function forgetSource(): void {
  remembered = null;
}
