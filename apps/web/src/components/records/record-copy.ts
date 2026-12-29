import type { PageQuality, PageTextSource } from "@spector/core";
import { recordKind, WORD_FILE, type RecordFileType } from "@/lib/record-files";
import type { BadgeTone } from "../ui";

/*
 * The words for a record's state and a page's quality, the same on the Records tab and in the page viewer.
 * A page is flagged when no one should rely on its text without looking at the image: the page reader
 * wasn't sure of it, it couldn't be read at all, or a person typed it in because it couldn't be.
 */

export type RecordStatus = "queued" | "processing" | "ready" | "failed";
export type { PageQuality };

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
  typed: { label: "Typed by a person", tone: "warn" },
};

export const isFlagged = (q: PageQuality) => q === "low_confidence" || q === "unreadable" || q === "typed";

/** Where a page's text is from. */
export function textSource(source: Exclude<PageTextSource, "typed">, type: RecordFileType): string {
  if (source === "layer") return `From the ${recordKind(type)}'s text`;
  return source === "ocr" ? "Transcribed from the page image" : "No text";
}

/** How a record's pages were read: "12 pages · 9 from the PDF's text · 3 transcribed from the image". */
export function readingSummary(r: { type: RecordFileType; pageCount: number; pagesText: number | null; pagesOcr: number | null; typed?: number }): string {
  const pages = plural(r.pageCount, "page");
  const typed = r.typed ? [`${r.typed} typed by a person`] : [];
  if (r.type === WORD_FILE) return [`${pages} from the Word file's text`, ...typed].join(" · ");
  // Nothing was transcribed when every page there is was typed in.
  const parts = r.typed && r.typed === r.pageCount ? [] : [`${r.pagesOcr ?? 0} transcribed from the image`];
  // A photo has no text of its own to read.
  if (r.type === "application/pdf" && parts.length) parts.unshift(`${r.pagesText ?? 0} from the PDF's text`);
  return [pages, ...parts, ...typed].join(" · ");
}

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
