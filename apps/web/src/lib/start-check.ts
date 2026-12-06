"use client";

import { formatBytes } from "./run-ui";

/** What a check runs on: pasted or typed text, or one uploaded file. */
export type CheckSource = { kind: "text"; text: string; name: string } | { kind: "file"; file: File };

export function describeSource(source: CheckSource): { name: string; size: string } {
  if (source.kind === "file") return { name: source.file.name, size: formatBytes(source.file.size) };
  return { name: source.name, size: formatBytes(new TextEncoder().encode(source.text).byteLength) };
}
