import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  checkRecordSupport,
  createRecordsClient,
  RECORD_SUPPORT_PROMPT_VERSION,
  emptyConversationContext,
  enforceGrounding,
  recordExcerpts,
  ingestRecord,
  PageUnreadableError,
  type IngestDeps,
  type KnownPage,
  type PageImageReading,
  type PageToStore,
} from "@spector/brain";
import { z } from "zod";
import { loadJsonl } from "./datasets";
import { RecordedModel, type RecordedCall } from "./run-store";
import { LabelBasis } from "./schema";

/**
 * The record page-quality gates (track D, slice 1; docs/phases/cr-case-review.md §4). Each case is a mock record
 * drawn here from its description: text pages, scanned (image-only) pages, blank and turned pages, and exact
 * repeats. The real verify service reads every page; brain's `ingestRecord` decides each page's quality. On
 * fixtures the page reader is a stand-in that returns the case's recorded reading, so these gates measure the
 * code (detection and the quality rules), not the model. Whether the page reader itself spots an unreadable real
 * scan needs labelled real pages and a live run: that gate reads "awaiting live run".
 */
export const RECORD_PAGES_DATASET = "case-review.pages.jsonl";
export const RECORD_PAGES_FIXTURE_NOTE =
  "On fixtures these gates measure the code, not the model: pages are drawn from each case's description, read by the real verify service, " +
  "and a stand-in page reader returns the case's recorded reading of each scanned page. Labels are true by construction.";

const Rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
const Reading = z.union([
  z.literal("fail"),
  z.object({ text: z.string(), legibility: z.enum(["clear", "partial", "illegible"]), reason: z.string().optional() }),
]);
const Quality = z.enum(["ok", "low_confidence", "unreadable", "blank", "duplicate"]);
const Expected = z.object({ quality: Quality, rotation: Rotation, duplicateOf: z.number().int().positive().optional() });
const Page = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), lines: z.array(z.string().min(1)).min(1), x: z.number().optional(), y: z.number().optional(), rotate: Rotation.optional(), copyOf: z.number().int().optional(), expected: Expected }),
  z.object({ kind: z.literal("blank"), copyOf: z.number().int().optional(), expected: Expected }),
  z.object({ kind: z.literal("scan"), seed: z.number().int(), reading: Reading, rotate: Rotation.optional(), copyOf: z.number().int().optional(), expected: Expected }),
]);
export const RecordPagesCase = z.object({
  id: z.string().min(1),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
  name: z.string().min(1),
  batchSize: z.number().int().min(1).max(50),
  pages: z.array(Page).min(1),
});
export type RecordPagesCase = z.infer<typeof RecordPagesCase>;
type PageSpec = z.infer<typeof Page>;

export type RecordPagesGateId =
  | "records.unreadable_recall"
  | "records.review_recall"
  | "records.false_flags"
  | "records.blank_recall"
  | "records.duplicate_recall"
  | "records.false_duplicates"
  | "records.rotation"
  | "records.reader_unreadable_recall"
  | "records.span_contains_quote"
  | "records.span_good_kept"
  | "records.span_bad_kept"
  | "records.span_support"
  | "records.span_unsupported_passed";

export interface RecordPagesGateResult {
  id: RecordPagesGateId;
  label: string;
  requirement: string;
  /** `provisional`: measured, but a proposition-support label no lawyer has confirmed yet (PLAN §3.7); never fails a run. */
  status: "passed" | "failed" | "awaiting live run" | "provisional";
  value: number | null;
  hits: number;
  cases: number;
  failing: string[];
}

export interface PageOutcome {
  /** `<case id>#p<page>`. */
  pageId: string;
  counted: boolean;
  expected: z.infer<typeof Expected>;
  actual: { quality: string; rotation: number; duplicateOf: number | null; textSource: string } | null;
}

// ───────────────────────────── drawing a mock record ─────────────────────────────

const pdfText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** A grey, noisy "scan": deterministic per seed, never blank, with no text layer. */
function scanImage(seed: number, w = 240, h = 300): Buffer {
  const px = Buffer.alloc(w * h);
  let s = seed * 2654435761;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      s = (s * 1103515245 + 12345) >>> 0;
      const line = y % 14 < 3 && x > 20 + (seed % 7) * 3 && x < w - 20 - ((y * seed) % 40);
      px[y * w + x] = line ? 40 + (s % 30) : 225 + (s % 25);
    }
  return px;
}

/** Draws the case's record as a PDF. A copied page reuses the drawing of the page it copies. */
export function drawRecord(c: RecordPagesCase): Buffer {
  const chunks: Buffer[] = [];
  let length = 0;
  const offsets: number[] = [];
  const add = (b: Buffer | string) => {
    const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b;
    chunks.push(buf);
    length += buf.length;
  };
  // Objects: 1 catalog, 2 pages, 3 font, then per page: page, contents, and an image for a scan.
  const objs: (Buffer | string)[] = [];
  const pageRefs: number[] = [];
  const next = () => objs.length + 1;
  objs.push("", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (const p of c.pages) {
    const pageNo = next();
    pageRefs.push(pageNo);
    const rotate = "rotate" in p && p.rotate ? ` /Rotate ${p.rotate}` : "";
    if (p.kind === "blank") {
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]${rotate} >>`);
      continue;
    }
    if (p.kind === "text") {
      const x = p.x ?? 72;
      const y = p.y ?? 720;
      const body = p.lines.map((l, i) => `BT /F1 11 Tf ${x} ${y - i * 16} Td (${pdfText(l)}) Tj ET`).join("\n");
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]${rotate} /Contents ${pageNo + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
      objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      continue;
    }
    const img = scanImage(p.seed);
    const body = "q 480 0 0 600 66 96 cm /Im1 Do Q";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]${rotate} /Contents ${pageNo + 1} 0 R /Resources << /XObject << /Im1 ${pageNo + 2} 0 R >> >> >>`);
    objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    objs.push(
      Buffer.concat([
        Buffer.from(`<< /Type /XObject /Subtype /Image /Width 240 /Height 300 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${img.length} >>\nstream\n`, "latin1"),
        img,
        Buffer.from("\nendstream", "latin1"),
      ]),
    );
  }
  objs[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[1] = `<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(" ")}] /Count ${pageRefs.length} >>`;
  add("%PDF-1.4\n");
  objs.forEach((o, i) => {
    offsets.push(length);
    add(`${i + 1} 0 obj\n`);
    add(o);
    add("\nendobj\n");
  });
  const xref = length;
  add(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`);
  for (const off of offsets) add(`${String(off).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

// ───────────────────────────── a stand-in for storage ─────────────────────────────

/** Serves the drawn records and takes the page images, on 127.0.0.1 (the verify service allows it in development). */
export async function startStorage(): Promise<{ origin: string; records: Map<string, Buffer>; images: Map<string, Buffer>; stop(): Promise<void> }> {
  const records = new Map<string, Buffer>();
  const images = new Map<string, Buffer>();
  const server: Server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? "").split("?")[0]!.slice(1));
    if (req.method === "GET" && records.has(path)) {
      res.writeHead(200, { "content-type": "application/pdf" }).end(records.get(path));
      return;
    }
    if (req.method === "PUT") {
      const body: Buffer[] = [];
      req.on("data", (d: Buffer) => body.push(d));
      req.on("end", () => {
        images.set(path, Buffer.concat(body));
        res.writeHead(200).end();
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, records, images, stop: () => new Promise((done) => server.close(() => done())) };
}

// ───────────────────────────── running the cases ─────────────────────────────

export function loadRecordPagesCases(): { cases: RecordPagesCase[]; errors: string[] } {
  const r = loadJsonl(RECORD_PAGES_DATASET, RecordPagesCase);
  return { cases: r.cases, errors: r.errors };
}

/** Runs every case through the verify service at `verifyUrl` and brain's ingestion, with a stand-in page reader. */
export async function runRecordPagesEvals(opts: { verifyUrl: string; outcomes?: PageOutcome[] }): Promise<RecordPagesGateResult[]> {
  const { cases } = loadRecordPagesCases();
  const storage = await startStorage();
  const records = createRecordsClient({ url: opts.verifyUrl, key: "", timeoutMs: 120_000 });
  const outcomes: PageOutcome[] = [];
  try {
    for (const c of cases) {
      const id = createHash("sha256").update(c.id).digest("hex").slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
      const storagePath = `eval/${c.id}/${id}.pdf`;
      const bytes = drawRecord(c);
      storage.records.set(storagePath, bytes);
      const claim = { id, workspaceId: "eval", matterId: "eval", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, storagePath };
      const stored: PageToStore[] = [];
      let failure: string | null = null;
      const deps: IngestDeps = {
        claim: async () => claim,
        pagesWritten: async () => 0,
        sourceUrl: async (path) => `${storage.origin}/${path}`,
        uploadUrls: async (paths) => Object.fromEntries(paths.map((p) => [p, `${storage.origin}/${p}`])),
        readPages: (req) => records.readPages(req),
        pageImage: async (path) => {
          const png = storage.images.get(path);
          if (!png) throw new Error(`No image stored at ${path}`);
          return png.toString("base64");
        },
        readImage: async (_png, _claim, pageNo): Promise<PageImageReading> => {
          const spec: PageSpec | undefined = c.pages[pageNo - 1];
          const reading = spec?.kind === "scan" ? spec.reading : null;
          if (!reading || reading === "fail") throw new PageUnreadableError("The stand-in page reader has no reading for this page.");
          return { text: reading.text, legibility: reading.legibility, reason: reading.reason ?? null };
        },
        knownPages: async (_matter, hashes): Promise<KnownPage[]> =>
          stored
            .filter((p) => p.imageHash && hashes.includes(p.imageHash) && p.quality !== "duplicate")
            .map((p) => ({ pageId: `${id}:${p.pageNo}`, fileId: id, fileName: c.name, pageNo: p.pageNo, imageHash: p.imageHash!, text: p.text })),
        writePages: async (_file, pages) => {
          stored.push(...pages);
        },
        finish: async () => {},
        fail: async (_file, reason) => {
          failure = reason;
        },
      };
      await ingestRecord(deps, id, { batchSize: c.batchSize });
      if (failure) console.error(`Record pages: ${c.id} failed: ${failure}`);
      c.pages.forEach((p, i) => {
        const got = stored.find((s) => s.pageNo === i + 1);
        const dupOf = got?.duplicateOfPage ?? (got?.duplicateOfPageId ? Number(got.duplicateOfPageId.split(":")[1]) : null);
        outcomes.push({
          pageId: `${c.id}#p${i + 1}`,
          counted: c.reviewed,
          expected: p.expected,
          actual: got ? { quality: got.quality, rotation: got.rotation ?? 0, duplicateOf: dupOf, textSource: got.textSource } : null,
        });
      });
    }
  } finally {
    await storage.stop();
  }
  opts.outcomes?.push(...outcomes);
  return evaluateRecordPagesGates(outcomes);
}

/** Scores the gates over reviewed pages. A measured gate with no page is never passed. */
export function evaluateRecordPagesGates(outcomes: readonly PageOutcome[]): RecordPagesGateResult[] {
  const counted = outcomes.filter((o) => o.counted);
  const flagged = (o: PageOutcome) => o.actual?.quality === "low_confidence" || o.actual?.quality === "unreadable";
  const rate = (id: RecordPagesGateId, label: string, pool: PageOutcome[], right: (o: PageOutcome) => boolean): RecordPagesGateResult => {
    const hits = pool.filter(right).length;
    const value = pool.length ? hits / pool.length : null;
    return { id, label, requirement: "100% (deterministic)", status: value === 1 ? "passed" : "failed", value, hits, cases: pool.length, failing: pool.filter((o) => !right(o)).map((o) => o.pageId) };
  };
  const none = (id: RecordPagesGateId, label: string, pool: PageOutcome[], wrong: (o: PageOutcome) => boolean): RecordPagesGateResult => {
    const bad = pool.filter(wrong);
    return { id, label, requirement: "0", status: pool.length && bad.length === 0 ? "passed" : "failed", value: bad.length, hits: bad.length, cases: pool.length, failing: bad.map((o) => o.pageId) };
  };
  const want = (q: string) => counted.filter((o) => o.expected.quality === q);
  return [
    rate("records.unreadable_recall", "Unreadable pages marked unreadable, their text dropped", want("unreadable"), (o) => o.actual?.quality === "unreadable"),
    rate("records.review_recall", "Pages the reader wasn't sure of, flagged for review", want("low_confidence"), flagged),
    none("records.false_flags", "Readable, blank or repeated pages flagged anyway", counted.filter((o) => ["ok", "blank", "duplicate"].includes(o.expected.quality)), flagged),
    rate("records.blank_recall", "Blank pages marked blank", want("blank"), (o) => o.actual?.quality === "blank"),
    rate("records.duplicate_recall", "Repeated pages marked as repeats of the right page", want("duplicate"), (o) => o.actual?.quality === "duplicate" && o.actual.duplicateOf === o.expected.duplicateOf),
    none("records.false_duplicates", "Pages marked as repeats that aren't", counted.filter((o) => o.expected.quality !== "duplicate"), (o) => o.actual?.quality === "duplicate"),
    rate("records.rotation", "Each page's turn reported (0, 90, 180 or 270 degrees)", counted, (o) => o.actual?.rotation === o.expected.rotation),
    {
      id: "records.reader_unreadable_recall",
      label: "Unreadable real scans the page reader calls illegible",
      requirement: "≥98% (provisional, cr-case-review.md §4)",
      status: "awaiting live run",
      value: null,
      hits: 0,
      cases: 0,
      failing: [],
    },
  ];
}

export function recordPagesRunFails(gates: readonly RecordPagesGateResult[]): boolean {
  return gates.some((g) => g.status === "failed");
}

const shown = (g: RecordPagesGateResult) =>
  g.value === null ? "awaiting live run" : /^(100%|≥)/.test(g.requirement) ? `${(g.value * 100).toFixed(1)}%` : String(g.value);

export function recordPagesGateLine(g: RecordPagesGateResult): string {
  return `${g.id}: ${shown(g)} (${g.hits}/${g.cases}) ${g.status}`;
}

/** The record page-quality report (no timestamp, so an unchanged run leaves the file unchanged). */
export function renderRecordPagesMarkdown(gates: readonly RecordPagesGateResult[], outcomes: readonly PageOutcome[]): string {
  const failing = gates.flatMap((g) => g.failing.map((id) => `- ${g.id}: ${id}`));
  return [
    "# Record page-quality gate report",
    "",
    `Mode: **fixtures**. ${RECORD_PAGES_FIXTURE_NOTE}`,
    "",
    RECORD_SUPPORT_NOTE,
    "",
    `Pages: ${outcomes.length} (${outcomes.filter((o) => o.counted).length} reviewed, construction-verified), in ${new Set(outcomes.map((o) => o.pageId.split("#")[0])).size} mock records.`,
    "",
    "| Gate | Requirement | Value | Hits / pages | Status |",
    "|---|---|---|---|---|",
    ...gates.map((g) => `| ${g.label} (\`${g.id}\`) | ${g.requirement} | ${shown(g)} | ${g.hits} / ${g.cases} | ${g.status} |`),
    "",
    ...(failing.length ? ["## Pages against their gate", "", ...failing, ""] : []),
  ].join("\n");
}

// ───────────────────────────── cited spans (slice 2) ─────────────────────────────

export const RECORD_SPANS_DATASET = "case-review.spans.jsonl";

export const RecordSpanCase = z.object({
  id: z.string().min(1),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
  pages: z.array(z.object({ fileName: z.string(), page: z.number().int().positive(), text: z.string() })).min(1),
  question: z.string(),
  citation: z.object({ recordRef: z.string(), quote: z.string() }),
  expectedKept: z.boolean(),
});
export type RecordSpanCase = z.infer<typeof RecordSpanCase>;

export interface SpanOutcome {
  caseId: string;
  counted: boolean;
  expectedKept: boolean;
  kept: boolean;
  /** For a kept citation: the cited page's text at the span equals the quote (whitespace aside). */
  spanHoldsQuote: boolean | null;
}

const squash = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * Runs each constructed citation through the chat's real grounding (`enforceGrounding`) on excerpts built from its
 * pages, and checks every kept span against the page text in code. No model and no network.
 */
export function runRecordSpanEvals(opts: { outcomes?: SpanOutcome[] } = {}): RecordPagesGateResult[] {
  const { cases } = loadJsonl(RECORD_SPANS_DATASET, RecordSpanCase);
  const outcomes: SpanOutcome[] = cases.map((c) => {
    const pages = c.pages.map((p, i) => ({ matterId: "eval", fileId: `file-${i + 1}`, fileName: p.fileName, pageNo: p.page, quality: "ok" as const, text: p.text }));
    const ctx = { ...emptyConversationContext(), matterId: "eval", records: recordExcerpts(pages, c.question) };
    const { answer } = enforceGrounding(
      { bottomLine: "b", why: [{ point: "p", source: { kind: "record", ...c.citation, span: null } }], missing: [], nextStep: "n", notInRecord: false },
      ctx,
    );
    const s = answer.why[0]!.source;
    const kept = s.kind === "record" && s.span !== null;
    let holds: boolean | null = null;
    if (s.kind === "record" && s.span) {
      const span = s.span;
      const page = pages.find((p) => p.fileId === span.fileId && p.pageNo === span.page);
      holds = page !== undefined && squash(page.text.slice(span.start, span.end)) === squash(c.citation.quote);
    }
    return { caseId: c.id, counted: c.reviewed, expectedKept: c.expectedKept, kept, spanHoldsQuote: holds };
  });
  opts.outcomes?.push(...outcomes);
  return evaluateRecordSpanGates(outcomes);
}

export function evaluateRecordSpanGates(outcomes: readonly SpanOutcome[]): RecordPagesGateResult[] {
  const counted = outcomes.filter((o) => o.counted);
  const keptOnes = counted.filter((o) => o.kept);
  const good = counted.filter((o) => o.expectedKept);
  const bad = counted.filter((o) => !o.expectedKept);
  const rate = (id: RecordPagesGateId, label: string, pool: SpanOutcome[], right: (o: SpanOutcome) => boolean): RecordPagesGateResult => {
    const hits = pool.filter(right).length;
    const value = pool.length ? hits / pool.length : null;
    return { id, label, requirement: "100% (deterministic)", status: value === 1 ? "passed" : "failed", value, hits, cases: pool.length, failing: pool.filter((o) => !right(o)).map((o) => o.caseId) };
  };
  const wrong = bad.filter((o) => o.kept);
  return [
    rate("records.span_contains_quote", "Cited spans whose page text is the quoted text (code)", keptOnes, (o) => o.spanHoldsQuote === true),
    rate("records.span_good_kept", "Quotes copied from a page, kept with their span", good, (o) => o.kept),
    {
      id: "records.span_bad_kept",
      label: "Altered, joined, misplaced or too-short quotes kept anyway",
      requirement: "0",
      status: bad.length && wrong.length === 0 ? "passed" : "failed",
      value: wrong.length,
      hits: wrong.length,
      cases: bad.length,
      failing: wrong.map((o) => o.caseId),
    },
  ];
}

// ───────────────────────────── record support (slice 2) ─────────────────────────────

export const RECORD_SUPPORT_DATASET = "case-review.support.jsonl";
/** The live run's recorded reviewer answers, replayed free by `pnpm evals` (`pnpm record:support` writes it). */
export const RECORD_SUPPORT_FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "records", "support.json");
export const RECORD_SUPPORT_NOTE =
  "Support gates replay the reviewers' answers from one recorded live run (fixtures/records/support.json), so they measure the reviewers " +
  "as recorded, free. Labels are constructed and stay provisional until a lawyer or law student labels them (PLAN §3.7).";

export const RecordSupportCase = z.object({
  id: z.string().min(1),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
  fileName: z.string(),
  page: z.number().int().positive(),
  pageText: z.string(),
  quote: z.string().min(1),
  statement: z.string().min(1),
  expectedSupported: z.boolean(),
});
export type RecordSupportCase = z.infer<typeof RecordSupportCase>;

export interface RecordSupportFixture {
  promptVersion: string;
  recordedAt: string;
  usd: number;
  calls: RecordedCall[];
}

export interface SupportOutcome {
  caseId: string;
  counted: boolean;
  expectedSupported: boolean;
  /** The check's outcome; null when the recording has no answer for one of its requests. */
  outcome: string | null;
  reason: string;
}

/** The check's input for a case: the quote's span on its page, the statement, and the page as context. */
export function recordSupportInput(c: RecordSupportCase) {
  const at = c.pageText.indexOf(c.quote);
  const start = Math.max(at, 0);
  return {
    claimId: c.id,
    statement: c.statement,
    quote: c.quote,
    span: { matterId: "eval", fileId: `file-${c.fileName}`, fileName: c.fileName, page: c.page, start, end: start + c.quote.length },
    page: c.pageText,
  };
}

export function loadRecordSupportCases(): RecordSupportCase[] {
  return loadJsonl(RECORD_SUPPORT_DATASET, RecordSupportCase).cases;
}

/** Replays the recorded live answers through the real check. No recording, or one for another prompt: awaiting a live run. */
export async function runRecordSupportEvals(opts: { fixture?: string; outcomes?: SupportOutcome[] } = {}): Promise<RecordPagesGateResult[]> {
  const file = opts.fixture ?? RECORD_SUPPORT_FIXTURE;
  const saved = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as RecordSupportFixture) : null;
  if (!saved || saved.promptVersion !== RECORD_SUPPORT_PROMPT_VERSION) return evaluateRecordSupportGates(null);
  const outcomes: SupportOutcome[] = [];
  for (const c of loadRecordSupportCases()) {
    const model = new RecordedModel(saved.calls.filter((x) => x.caseId === c.id));
    const result = await checkRecordSupport(recordSupportInput(c), model);
    outcomes.push({ caseId: c.id, counted: c.reviewed, expectedSupported: c.expectedSupported, outcome: model.misses ? null : result.outcome, reason: result.reason });
  }
  opts.outcomes?.push(...outcomes);
  return evaluateRecordSupportGates(outcomes);
}

/**
 * Supported statements the check passes, and unsupported ones it passes anyway. Provisional while the labels are
 * constructed; a request the recording can't answer (a prompt or case changed without a new live run) fails.
 */
export function evaluateRecordSupportGates(outcomes: readonly SupportOutcome[] | null): RecordPagesGateResult[] {
  const SUPPORTED = { id: "records.span_support" as const, label: "Cited spans that support their statement, passed (reviewers)", requirement: "≥98% (provisional, cr-case-review.md §4)" };
  const FALSE_PASS = { id: "records.span_unsupported_passed" as const, label: "Cited spans that don't support their statement, passed anyway", requirement: "0 (provisional)" };
  if (!outcomes) return [SUPPORTED, FALSE_PASS].map((g) => ({ ...g, status: "awaiting live run" as const, value: null, hits: 0, cases: 0, failing: [] }));
  const counted = outcomes.filter((o) => o.counted);
  const missed = counted.filter((o) => o.outcome === null);
  const status: RecordPagesGateResult["status"] = missed.length ? "failed" : "provisional";
  const good = counted.filter((o) => o.expectedSupported);
  const bad = counted.filter((o) => !o.expectedSupported);
  const passedGood = good.filter((o) => o.outcome === "pass");
  const passedBad = bad.filter((o) => o.outcome === "pass");
  return [
    { ...SUPPORTED, status, value: good.length ? passedGood.length / good.length : null, hits: passedGood.length, cases: good.length, failing: good.filter((o) => o.outcome !== "pass").map((o) => o.caseId) },
    { ...FALSE_PASS, status, value: passedBad.length, hits: passedBad.length, cases: bad.length, failing: bad.filter((o) => o.outcome === "pass" || o.outcome === null).map((o) => o.caseId) },
  ];
}
