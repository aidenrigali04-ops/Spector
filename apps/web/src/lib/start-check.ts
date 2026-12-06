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
// The current run's source, for Retry. A file stays in memory only; text is also kept for the tab's
// session, so Retry still works after a refresh when storage allows it.

const SOURCE_KEY = "spector:run-text";
let remembered: { runId: string; source: CheckSource } | null = null;

export function rememberSource(runId: string, source: CheckSource): void {
  remembered = { runId, source };
  try {
    if (source.kind === "text") window.sessionStorage.setItem(SOURCE_KEY, JSON.stringify({ runId, ...source }));
    else window.sessionStorage.removeItem(SOURCE_KEY);
  } catch {
    // Too large or blocked: Retry works until the page is refreshed.
  }
}

export function recallSource(runId: string): CheckSource | null {
  if (remembered?.runId === runId) return remembered.source;
  try {
    const raw = window.sessionStorage.getItem(SOURCE_KEY);
    const saved = raw ? (JSON.parse(raw) as { runId?: string; text?: unknown; name?: unknown }) : null;
    if (saved?.runId === runId && typeof saved.text === "string" && typeof saved.name === "string") {
      return { kind: "text", text: saved.text, name: saved.name };
    }
  } catch {
    // Nothing usable saved.
  }
  return null;
}

export function forgetSource(): void {
  remembered = null;
  try {
    window.sessionStorage.removeItem(SOURCE_KEY);
  } catch {
    // Nothing to remove.
  }
}
