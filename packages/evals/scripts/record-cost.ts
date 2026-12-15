/**
 * Measures the cost and time of one 500-page record through ingestion (cr-case-review.md §4, "cost and time per
 * 500-page file"): the real verify service reads every page, and the production page reader (Claude vision) reads each
 * scanned page. Spends real model money: it needs the owner's yes in chat (EVALS_LIVE_CONFIRMED=yes) and a spend cap
 * (SPECTOR_SPEND_CAP_USD), and stops at the cap.
 *
 *   uv run --project services/verify python -I packages/evals/scripts/draw-scan-pages.py <dir> 150
 *   EVALS_LIVE_CONFIRMED=yes SPECTOR_SPEND_CAP_USD=… pnpm --filter @spector/evals record:cost -- <dir>
 *
 * The record: every 20 pages, 13 with a text layer (an EHR export), 6 scanned (typed notes drawn as 150 DPI images by
 * draw-scan-pages.py) and 1 blank; 500 pages in all, 150 of them scanned. Scanned-page text is compared with what was
 * drawn, as the share of its words the reading kept.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import {
  AnthropicModel,
  createRecordsClient,
  ingestRecord,
  ModelRouter,
  parseSpendCap,
  readPageImage,
  RECORD_BATCH_PAGES,
  spendFileFromEnv,
  type IngestDeps,
  type KnownPage,
  type PageToStore,
} from "@spector/brain";
import { startStorage } from "../src/records";
import { meteredModel, ObservedLedger } from "../src/run-store";
import { startVerifyServer } from "../src/verify-server";

const PAGES = 500;
const W = 1275;
const H = 1650;

const [scanDir] = process.argv.slice(2).filter((a) => a !== "--");
if (!scanDir) {
  console.error("Usage: record:cost -- <scan dir from draw-scan-pages.py>");
  process.exit(1);
}
if (process.env.EVALS_LIVE_CONFIRMED !== "yes") {
  console.error('Refusing to start: EVALS_LIVE_CONFIRMED is not "yes". A live run needs the owner\'s yes in chat.');
  process.exit(1);
}
const cap = parseSpendCap(process.env.SPECTOR_SPEND_CAP_USD);
if (cap === null) {
  console.error("Refusing to start: SPECTOR_SPEND_CAP_USD is not set.");
  process.exit(1);
}

type Kind = "text" | "scan" | "blank";
const kindOf = (pageNo: number): Kind => {
  const i = (pageNo - 1) % 20;
  return i === 19 ? "blank" : i % 3 === 2 && i < 18 ? "scan" : "text";
};
const textLines = (pageNo: number) => [
  "Riverside Orthopedics - EHR export",
  `Encounter ${pageNo}    Patient: Jordan Rivera    DOB: 05/12/1984`,
  `Medication list reviewed. Ibuprofen 600 mg as needed. Visit ${pageNo} of the treatment course.`,
  "Assessment: lumbar strain following motor vehicle collision on 03/03/2026.",
  "Plan: continue home exercise program; follow up in four weeks.",
];

/** Draws the 500-page record: text-layer pages in Helvetica, scans as Flate-compressed gray images. */
function drawPdf(): { pdf: Buffer; scans: Map<number, string> } {
  const objs: (Buffer | string)[] = ["", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const pageRefs: number[] = [];
  const scans = new Map<number, string>();
  let scanNo = 0;
  for (let p = 1; p <= PAGES; p++) {
    const ref = objs.length + 1;
    pageRefs.push(ref);
    const kind = kindOf(p);
    if (kind === "blank") {
      objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>");
      continue;
    }
    if (kind === "text") {
      const body = textLines(p).map((l, i) => `BT /F1 11 Tf 72 ${720 - i * 16} Td (${l.replace(/[\\()]/g, "\\$&")}) Tj ET`).join("\n");
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${ref + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
      objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      continue;
    }
    scanNo += 1;
    scans.set(p, readFileSync(join(scanDir!, `truth-${scanNo}.txt`), "utf8"));
    const img = deflateSync(readFileSync(join(scanDir!, `scan-${scanNo}.raw`)));
    const body = "q 612 0 0 792 0 0 cm /Im1 Do Q";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${ref + 1} 0 R /Resources << /XObject << /Im1 ${ref + 2} 0 R >> >> >>`);
    objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    objs.push(
      Buffer.concat([
        Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.length} >>\nstream\n`, "latin1"),
        img,
        Buffer.from("\nendstream", "latin1"),
      ]),
    );
  }
  objs[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[1] = `<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(" ")}] /Count ${pageRefs.length} >>`;
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  let length = chunks[0]!.length;
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(length);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), typeof o === "string" ? Buffer.from(o, "latin1") : o, Buffer.from("\nendobj\n", "latin1")]);
    chunks.push(b);
    length += b.length;
  });
  const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`, "latin1"));
  return { pdf: Buffer.concat(chunks), scans };
}

const words = (t: string) => t.toLowerCase().match(/[a-z0-9./:-]+/g) ?? [];
/** The share of the drawn words found in the reading (each word counted as often as it was drawn). */
function wordRecall(truth: string, read: string): number {
  const have = new Map<string, number>();
  for (const w of words(read)) have.set(w, (have.get(w) ?? 0) + 1);
  const want = words(truth);
  let hit = 0;
  for (const w of want) {
    const n = have.get(w) ?? 0;
    if (n > 0) {
      hit += 1;
      have.set(w, n - 1);
    }
  }
  return want.length ? hit / want.length : 1;
}

const ledger = new ObservedLedger({ file: spendFileFromEnv(), capUsd: cap });
const before = await ledger.status();
console.log(`Spend cap $${before.capUsd?.toFixed(2)}: $${before.spentUsd.toFixed(2)} spent, $${before.remainingUsd.toFixed(2)} remaining.`);

const { pdf, scans } = drawPdf();
console.log(`Record: ${PAGES} pages (${scans.size} scanned), ${(pdf.length / 1e6).toFixed(1)} MB.`);
const verify = await startVerifyServer();
const storage = await startStorage();
const metered = meteredModel("record-cost", new ModelRouter({ anthropic: new AnthropicModel(undefined, ledger) }));
const records = createRecordsClient({ url: verify.url, key: "", timeoutMs: 300_000 });
const id = "5e1ec7ed-0000-4000-8000-000000000500";
const storagePath = `eval/record-cost/${id}.pdf`;
storage.records.set(storagePath, pdf);
const claim = { id, workspaceId: "eval", matterId: "eval", sha256: createHash("sha256").update(pdf).digest("hex"), bytes: pdf.length, storagePath };
const stored: PageToStore[] = [];
let failure: string | null = null;
let batchStart = 0;
const batchMs: number[] = [];
const deps: IngestDeps = {
  claim: async () => claim,
  pagesWritten: async () => stored.length,
  sourceUrl: async (path) => `${storage.origin}/${path}`,
  uploadUrls: async (paths) => {
    batchStart = performance.now();
    return Object.fromEntries(paths.map((p) => [p, `${storage.origin}/${p}`]));
  },
  readPages: (req) => records.readPages(req),
  pageImage: async (path) => {
    const png = storage.images.get(path);
    if (!png) throw new Error(`No image stored at ${path}`);
    return png.toString("base64");
  },
  readImage: (png) => readPageImage(metered, png, {}),
  knownPages: async (_matter, hashes): Promise<KnownPage[]> =>
    stored
      .filter((p) => p.imageHash && hashes.includes(p.imageHash) && p.quality !== "duplicate")
      .map((p) => ({ pageId: `${id}:${p.pageNo}`, fileId: id, fileName: "cost.pdf", pageNo: p.pageNo, imageHash: p.imageHash!, text: p.text })),
  writePages: async (_file, pages) => {
    stored.push(...pages);
    batchMs.push(performance.now() - batchStart);
    console.log(`  pages ${pages[0]?.pageNo}-${pages.at(-1)?.pageNo}: ${Math.round(batchMs.at(-1)! / 1000)} s`);
  },
  finish: async () => {},
  fail: async (_file, reason) => {
    failure = reason;
  },
};

const t0 = performance.now();
try {
  await ingestRecord(deps, id, { batchSize: RECORD_BATCH_PAGES });
} finally {
  await storage.stop();
  await verify.stop();
}
const seconds = (performance.now() - t0) / 1000;
if (failure) console.error(`The record failed: ${failure}`);

const quality = stored.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.quality]: (acc[p.quality] ?? 0) + 1 }), {});
const recalls = [...scans].map(([pageNo, truth]) => wordRecall(truth, stored.find((p) => p.pageNo === pageNo)?.text ?? ""));
const s = Object.values(metered.stages).reduce(
  (a, x) => ({ calls: a.calls + x.calls, usd: a.usd + x.usd, inputTokens: a.inputTokens + x.inputTokens, outputTokens: a.outputTokens + x.outputTokens }),
  { calls: 0, usd: 0, inputTokens: 0, outputTokens: 0 },
);
const perScan = s.calls ? s.usd / s.calls : 0;
console.log(`
Pages stored: ${stored.length} of ${PAGES}; by quality ${JSON.stringify(quality)}.
Scanned pages read: ${s.calls} calls, ${s.inputTokens} input / ${s.outputTokens} output tokens, $${s.usd.toFixed(2)} ($${perScan.toFixed(4)} a page).
Scanned-page word recall: mean ${((recalls.reduce((a, b) => a + b, 0) / (recalls.length || 1)) * 100).toFixed(1)}%, lowest ${((recalls.length ? Math.min(...recalls) : 0) * 100).toFixed(1)}%.
Time: ${Math.round(seconds)} s for the record (${(seconds / PAGES).toFixed(2)} s a page), batches of ${RECORD_BATCH_PAGES}: ${batchMs.map((m) => Math.round(m / 1000)).join(", ")} s.
An all-scanned 500-page record at this rate: about $${(perScan * PAGES).toFixed(2)} for reading.`);
