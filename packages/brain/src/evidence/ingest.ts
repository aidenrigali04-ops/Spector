import type { PageQuality as StoredPageQuality, PageTextSource } from "@spector/core";
import { z } from "zod";
import { VerifyRejectedError } from "../citecheck/verify-client";
import { FIXED_ROLES } from "../profiles";
import type { SystemLayer } from "../prompt";
import { BrainError, type StructuredModel } from "../providers/types";

/**
 * Reading a matter's record into pages (track D, slice 1; docs/phases/cr-case-review.md).
 *
 * The verify service reads each batch of pages deterministically (text layer, rotation, blank, a page image).
 * Image-only pages go to the page reader (Claude vision). Then code, never the model, decides each page's
 * quality: a page is only `ok` when its text was read; a partly legible page is `low_confidence`; an illegible
 * page or a failed read is `unreadable` and keeps no text, so nothing on it can ever back a statement (PLAN.md §0).
 */

/** One page as the verify service reads it (`POST /v1/records/pages`). */
export interface VerifyRecordPage {
  page_no: number;
  text: string;
  chars: number;
  rotation: number;
  image_hash: string;
  blank: boolean;
  needs_ocr: boolean;
  /** A photo or a scan that looks too blurred, dark or faint to read, from its pixels. */
  hard_to_read?: boolean;
  image_uploaded: boolean;
  /** The number printed on the page, from its text layer; none when nothing on it is certain to be one. */
  printed_page?: string | null | undefined;
}

export interface VerifyRecordPagesRequest {
  source_url: string;
  sha256: string;
  first_page: number;
  last_page: number;
  image_upload_urls: Record<number, string>;
}

export interface VerifyRecordPagesResponse {
  page_count: number;
  pages: VerifyRecordPage[];
}

// ───────────────────────────── the page reader ─────────────────────────────

export const PageImageReading = z.object({
  text: z.string().max(20_000).describe("The page's text exactly as written, line by line, with [illegible] for words that can't be read."),
  legibility: z
    .enum(["clear", "partial", "illegible"])
    .describe("clear: every word readable. partial: some words illegible or uncertain. illegible: most of the page can't be read."),
  reason: z.string().max(300).nullable().describe("Why the page is not clear (faint fax, handwriting, cut off). Null when clear."),
});
export type PageImageReading = z.infer<typeof PageImageReading>;

const PAGE_READER_SYSTEM: SystemLayer[] = [
  {
    name: "page-reader",
    cache: true,
    text: `# Role: page reader
You transcribe one scanned page of a legal or medical record (a visit note, a bill, a report, a form, a letter).

Rules:
- Copy the text exactly as written, in reading order, one line per line. Keep numbers, dates, codes and amounts exactly.
- Never guess, complete, correct or summarize. Never add anything that is not on the page.
- Write [illegible] in place of every word you can't read with certainty.
- legibility is "clear" only if every word is readable; "partial" if any word is [illegible] or uncertain; "illegible" if most of the page can't be read.
- When the page is not clear, give a short reason a paralegal would understand (for example "Faint fax", "Handwritten notes in the margin", "Bottom of the page cut off").`,
  },
];

/** An over-estimate of a page image's tokens, as characters for the spend estimate (2 characters a token). */
const PAGE_IMAGE_CHARS = 12_000;

/** Transcribes one page image with the page reader. */
export async function readPageImage(
  model: StructuredModel,
  pngBase64: string,
  ids: { firmId?: string; matterId?: string; memberId?: string },
): Promise<PageImageReading> {
  const { data } = await model.generate({
    binding: FIXED_ROLES.pageReader,
    system: PAGE_READER_SYSTEM,
    user: [
      { type: "image", mediaType: "image/png", data: pngBase64, chars: PAGE_IMAGE_CHARS },
      { type: "text", text: "Transcribe this page." },
    ],
    schema: PageImageReading,
    maxTokens: 8_000,
    context: { purpose: "read_record_page", ...ids },
  });
  return data;
}

// ───────────────────────────── a page's quality ─────────────────────────────

/** What the reader makes of a page. It never types one in. */
export type PageQuality = Exclude<StoredPageQuality, "typed">;

export interface PageToStore {
  pageNo: number;
  text: string;
  textSource: Exclude<PageTextSource, "typed">;
  quality: PageQuality;
  qualityReason?: string;
  rotation?: 0 | 90 | 180 | 270;
  imageHash?: string;
  duplicateOfPage?: number;
  duplicateOfPageId?: string;
  imagePath?: string;
  /** The number printed on the page, read by code from the file's own text; never by the page reader. */
  printedPage?: string;
}

/** The earlier page a page repeats: on the same record (`pageNo`), or on another record of the matter. */
export type DuplicateOf = { pageNo: number } | { pageId: string; pageNo: number; fileName?: string };

/** The database's limit on a page's text. */
const MAX_PAGE_TEXT = 200_000;
/** NUL can't be stored in Postgres text; nothing else is changed. */
const clean = (t: string) => t.replace(/\u0000/g, "");
const shorten = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
/** The database's limit on why a page is as it is. */
const MAX_REASON = 300;
/** Which page a page repeats, in words. */
const sameAs = (d: DuplicateOf) => `Same as page ${d.pageNo}${"pageId" in d && d.fileName ? ` of ${shorten(d.fileName, 200)}` : ""}`;

/**
 * The page reader couldn't read this page: it declined, its answer was cut off or unusable, or there is no live
 * reader. The page is stored as unreadable. Any other failure (rate limit, outage, spend cap) is rethrown so the
 * batch is retried, never stored as a page no one could read.
 */
export class PageUnreadableError extends Error {
  constructor(message = "The page couldn't be read.") {
    super(message);
    this.name = "PageUnreadableError";
  }
}

const PAGE_LEVEL_CODES = new Set(["refusal", "truncated", "unparseable"]);
const pageLevel = (err: unknown) => err instanceof PageUnreadableError || (err instanceof BrainError && PAGE_LEVEL_CODES.has(err.code));

/** Page images read at once in a batch: enough to keep a batch quick, few enough not to trip rate limits. */
export const OCR_CONCURRENCY = 4;

/** Once one fails, the others finish what they're doing and take nothing more. */
async function eachLimited<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      try {
        await fn(items[next++]!);
      } catch (err) {
        next = items.length;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** A page reader that was busy or down, which it says without reading anything; not one that won't take the page. */
export function readerIsBusy(err: unknown): boolean {
  if (!(err instanceof BrainError) || err.code !== "provider") return false;
  const status = (err.cause as { status?: unknown } | undefined)?.status;
  return typeof status !== "number" || status >= 500 || [408, 409, 429].includes(status);
}

/** Seconds before a busy page reader is asked for the same page again. */
const READER_PAUSES = [3, 10];

/**
 * A page's reading, asked for again when the reader was busy: pages are stored a batch at a time, so a batch that
 * fails over one of them has all its others read, and paid for, again.
 */
async function patiently<T>(read: () => Promise<T>): Promise<T> {
  for (const seconds of READER_PAUSES) {
    try {
      return await read();
    } catch (err) {
      if (!readerIsBusy(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
  return read();
}

/** Fewer transcribed characters than this on an inked page is not a reading. */
const MIN_OCR_CHARS = 20;
const ILLEGIBLE = /\[illegible\]/i;

const rotationOf = (r: number): 0 | 90 | 180 | 270 => (r === 90 || r === 180 || r === 270 ? r : 0);

/** Decides a page's quality from its reading. Code decides; the model's own "clear" is not trusted alone. */
export function classifyPage(page: VerifyRecordPage, reading: PageImageReading | null, duplicate: DuplicateOf | null): PageToStore {
  const p = { ...page, text: clean(page.text) };
  const ocr = reading ? { ...reading, text: clean(reading.text) } : null;
  const base = { pageNo: p.page_no, rotation: rotationOf(p.rotation), imageHash: p.image_hash, ...(p.printed_page ? { printedPage: p.printed_page } : {}) };
  let stored: PageToStore;
  if (p.blank) {
    stored = { ...base, text: "", textSource: "none", quality: "blank", qualityReason: "Blank page" };
  } else if (!p.needs_ocr) {
    stored = { ...base, text: p.text, textSource: "layer", quality: "ok" };
  } else if (!ocr) {
    stored = { ...base, text: "", textSource: "none", quality: "unreadable", qualityReason: "Image only; it couldn't be read" };
  } else if (ocr.legibility === "illegible" || ocr.text.trim().length < MIN_OCR_CHARS) {
    stored = {
      ...base,
      text: "",
      textSource: "none",
      quality: "unreadable",
      qualityReason: ocr.reason?.trim() || "Image only; too little of it could be read",
    };
  } else if (ocr.legibility === "partial" || ILLEGIBLE.test(ocr.text) || p.hard_to_read) {
    const missing = ocr.legibility === "partial" || ILLEGIBLE.test(ocr.text);
    stored = {
      ...base,
      text: ocr.text,
      textSource: "ocr",
      quality: "low_confidence",
      qualityReason: ocr.reason?.trim() || (missing ? "Some words are illegible" : "The page is blurred, dark or faint"),
    };
  } else {
    stored = { ...base, text: ocr.text, textSource: "ocr", quality: "ok" };
  }

  if (stored.text.length > MAX_PAGE_TEXT) {
    // Never silently shortened: the page is flagged so someone reads the rest from the image.
    stored = { ...stored, text: stored.text.slice(0, MAX_PAGE_TEXT), quality: "low_confidence", qualityReason: "The page's text was too long to keep in full" };
  }
  if (duplicate && (stored.quality === "ok" || stored.quality === "low_confidence")) {
    return {
      ...stored,
      quality: "duplicate",
      qualityReason: sameAs(duplicate),
      ...("pageId" in duplicate ? { duplicateOfPageId: duplicate.pageId } : { duplicateOfPage: duplicate.pageNo }),
    };
  }
  return stored;
}

// ───────────────────────────── a whole record ─────────────────────────────

export interface RecordClaim {
  id: string;
  workspaceId: string;
  matterId: string;
  sha256: string;
  bytes: number;
  storagePath: string;
}

/** A page already stored on the matter whose image hash matches one being read. */
export interface KnownPage {
  pageId: string;
  fileId: string;
  fileName: string;
  pageNo: number;
  imageHash: string;
  text: string;
}

export interface IngestDeps {
  /** Claims a queued record, or resumes one already processing. Null when there is nothing to do. */
  claim(fileId: string): Promise<RecordClaim | null>;
  /** The highest page number already written for the record (0 when none). */
  pagesWritten(fileId: string): Promise<number>;
  /** A short-lived signed URL to read the original. */
  sourceUrl(storagePath: string): Promise<string>;
  /** Signed upload URLs for page images, by storage path. */
  uploadUrls(paths: string[]): Promise<Record<string, string>>;
  readPages(req: VerifyRecordPagesRequest): Promise<VerifyRecordPagesResponse>;
  /** A stored page image, base64. */
  pageImage(path: string): Promise<string>;
  /** Throws PageUnreadableError (or a model refusal) for a page that can't be read; any other throw retries the batch. */
  readImage(pngBase64: string, claim: RecordClaim, pageNo: number): Promise<PageImageReading>;
  /** Pages already stored on the matter with any of these image hashes. */
  knownPages(matterId: string, hashes: string[]): Promise<KnownPage[]>;
  writePages(fileId: string, pages: PageToStore[]): Promise<void>;
  finish(fileId: string): Promise<void>;
  fail(fileId: string, reason: string): Promise<void>;
}

export type IngestOutcome = { outcome: "ready"; pages: number } | { outcome: "failed"; reason: string } | { outcome: "skipped" };

export const RECORD_BATCH_PAGES = 50;

const normalized = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
/** A page repeats another only when the images match and the text is the same, and there is enough text to tell. */
const MIN_DUPLICATE_CHARS = 40;

/** Beside the original, whatever kind of file that is. */
export const pageImagePath = (claim: Pick<RecordClaim, "storagePath">, pageNo: number) =>
  `${claim.storagePath.replace(/\.\w+$/, "")}/p${pageNo}.png`;

/** A refusal about the file itself (it doesn't match, it doesn't open): fail the record rather than retry. */
const isRejection = (err: unknown) =>
  err instanceof VerifyRejectedError || (typeof err === "object" && err !== null && (err as { rejected?: unknown }).rejected === true);

/** Reads and stores one batch of pages. Returns the record's page count. */
export async function ingestBatch(deps: IngestDeps, claim: RecordClaim, first: number, last: number): Promise<number> {
  const { pageCount, pages } = await readBatch(deps, claim, first, last);
  await deps.writePages(claim.id, pages);
  return pageCount;
}

/**
 * What these pages of a stored record say now: ones whose image wasn't read before. They're judged as a first reading
 * is, by the same code. One that turns out to repeat another keeps its own text and says which page it repeats: what a
 * stored page points at never changes. The pages asked for are at most a batch apart; nothing is stored here.
 */
export async function readPagesAgain(deps: IngestDeps, claim: RecordClaim, pageNos: readonly number[]): Promise<PageToStore[]> {
  if (pageNos.length === 0) return [];
  const only = new Set(pageNos);
  const { pages } = await readBatch(deps, claim, Math.min(...pageNos), Math.max(...pageNos), only);
  return pages.filter((p) => only.has(p.pageNo));
}

async function readBatch(
  deps: IngestDeps,
  claim: RecordClaim,
  first: number,
  last: number,
  /** Read again: no other page's image is read, or paid for, a second time. */
  only?: ReadonlySet<number>,
): Promise<{ pageCount: number; pages: PageToStore[] }> {
  const pageNos = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const paths = pageNos.map((n) => pageImagePath(claim, n));
  const [source, uploads] = await Promise.all([deps.sourceUrl(claim.storagePath), deps.uploadUrls(paths)]);
  const reading = await deps.readPages({
    source_url: source,
    sha256: claim.sha256,
    first_page: first,
    last_page: last,
    image_upload_urls: Object.fromEntries(pageNos.map((n, i) => [n, uploads[paths[i]!]!])),
  });

  const ocr = new Map<number, PageImageReading | null>();
  await eachLimited(
    reading.pages.filter((p) => p.needs_ocr && !p.blank && (!only || only.has(p.page_no))),
    OCR_CONCURRENCY,
    async (p) => {
      const png = p.image_uploaded ? await deps.pageImage(pageImagePath(claim, p.page_no)) : null;
      try {
        ocr.set(p.page_no, png ? await patiently(() => deps.readImage(png, claim, p.page_no)) : null);
      } catch (err) {
        if (!pageLevel(err)) throw err; // a passing fault: the batch is retried
        ocr.set(p.page_no, null); // an unread page is unreadable, never a guess
      }
    },
  );

  const known = await deps.knownPages(
    claim.matterId,
    [...new Set(reading.pages.map((p) => p.image_hash))],
  );
  const inBatch: { pageNo: number; hash: string; text: string }[] = [];
  const stored: PageToStore[] = [];
  for (const p of reading.pages) {
    const first = classifyPage(p, ocr.get(p.page_no) ?? null, null);
    const text = normalized(first.text);
    let dup: DuplicateOf | null = null;
    if (text.length >= MIN_DUPLICATE_CHARS && (first.quality === "ok" || first.quality === "low_confidence")) {
      const earlier = inBatch.find((e) => e.hash === p.image_hash && e.text === text);
      if (earlier) dup = { pageNo: earlier.pageNo };
      else {
        const k = known.find((e) => e.imageHash === p.image_hash && normalized(e.text) === text && !(e.fileId === claim.id && e.pageNo >= p.page_no));
        if (k) dup = k.fileId === claim.id ? { pageId: k.pageId, pageNo: k.pageNo } : { pageId: k.pageId, pageNo: k.pageNo, fileName: k.fileName };
      }
    }
    const page = !dup ? first : only ? { ...first, qualityReason: shorten([first.qualityReason, sameAs(dup)].filter(Boolean).join(". "), MAX_REASON) } : classifyPage(p, ocr.get(p.page_no) ?? null, dup);
    if (!dup && text.length >= MIN_DUPLICATE_CHARS) inBatch.push({ pageNo: p.page_no, hash: p.image_hash, text });
    stored.push({ ...page, ...(p.image_uploaded ? { imagePath: pageImagePath(claim, p.page_no) } : {}) });
  }
  return { pageCount: reading.page_count, pages: stored };
}

/** Reads a whole record, resuming after pages already written, and marks it ready or failed. */
export async function ingestRecord(deps: IngestDeps, fileId: string, opts: { batchSize?: number } = {}): Promise<IngestOutcome> {
  const batch = opts.batchSize ?? RECORD_BATCH_PAGES;
  const claim = await deps.claim(fileId);
  if (!claim) return { outcome: "skipped" };
  try {
    let next = (await deps.pagesWritten(fileId)) + 1;
    let count = Number.POSITIVE_INFINITY;
    while (next <= count) {
      count = await ingestBatch(deps, claim, next, next + batch - 1);
      next += batch;
    }
    await deps.finish(fileId);
    return { outcome: "ready", pages: count };
  } catch (err) {
    if (!isRejection(err)) throw err;
    const reason = err instanceof Error && err.message ? err.message : "The record couldn't be read.";
    await deps.fail(fileId, reason);
    return { outcome: "failed", reason };
  }
}
