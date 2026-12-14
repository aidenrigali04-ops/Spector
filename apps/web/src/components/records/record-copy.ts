import type { BadgeTone } from "../ui";

/*
 * The words for a record's state and a page's quality, the same on the Records tab and in the page viewer.
 * A page is flagged when no one should rely on its text without looking at the image: the page reader
 * wasn't sure of it, or it couldn't be read at all.
 */

export type RecordStatus = "queued" | "processing" | "ready" | "failed";
export type PageQuality = "ok" | "low_confidence" | "unreadable" | "blank" | "duplicate";

export const RECORD_STATUS: Record<RecordStatus, { label: string; tone: BadgeTone }> = {
  queued: { label: "Waiting", tone: "neutral" },
  processing: { label: "Reading pages", tone: "blue" },
  ready: { label: "Ready", tone: "ok" },
  failed: { label: "Couldn't read", tone: "danger" },
};

export const PAGE_QUALITY: Record<PageQuality, { label: string; tone: BadgeTone }> = {
  ok: { label: "Read", tone: "ok" },
  low_confidence: { label: "Needs review", tone: "warn" },
  unreadable: { label: "Unreadable", tone: "danger" },
  blank: { label: "Blank", tone: "neutral" },
  duplicate: { label: "Duplicate", tone: "outline" },
};

export const isFlagged = (q: PageQuality) => q === "low_confidence" || q === "unreadable";

export const TEXT_SOURCE: Record<"layer" | "ocr" | "none", string> = {
  layer: "From the PDF's text",
  ocr: "Transcribed from the page image",
  none: "No text",
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A cited span from `s=<start>-<end>`, when it lies within the page's text; null otherwise (the page opens unmarked). */
export function passageSpan(s: string | undefined, length: number): { start: number; end: number } | null {
  const m = /^(\d{1,7})-(\d{1,7})$/.exec(s ?? "");
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]);
  return start < end && end <= length ? { start, end } : null;
}
