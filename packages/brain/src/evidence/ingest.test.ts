import { afterEach, describe, expect, it, vi } from "vitest";
import { BrainError, type StructuredModel, type StructuredRequest } from "../providers/types";
import {
  OCR_CONCURRENCY,
  PageUnreadableError,
  classifyPage,
  ingestRecord,
  readPageImage,
  readPagesAgain,
  type IngestDeps,
  type PageImageReading,
  type VerifyRecordPage,
} from ".";

const page = (over: Partial<VerifyRecordPage> = {}): VerifyRecordPage => ({
  page_no: 1,
  text: "VALLEY ORTHOPEDICS visit note 03/12/2025, lumbar strain, follow up two weeks.",
  chars: 78,
  rotation: 0,
  image_hash: "00ff00ff00ff00ff",
  blank: false,
  needs_ocr: false,
  image_uploaded: true,
  ...over,
});
const ocr = (over: Partial<PageImageReading> = {}): PageImageReading => ({
  text: "Patient seen for follow up. Lumbar strain improving. Return in two weeks.",
  legibility: "clear",
  reason: null,
  ...over,
});

describe("classifyPage: what a page is, never guessed", () => {
  it("keeps the number that's printed on it as text, however the rest of it was read", () => {
    expect(classifyPage(page({ printed_page: "12" }), null, null)).toMatchObject({ textSource: "layer", printedPage: "12" });
    // A scan with a production number stamped on it: the number is text, the page is a picture.
    const scan = page({ needs_ocr: true, text: "", chars: 0, printed_page: "SMITH 000123" });
    expect(classifyPage(scan, ocr(), null)).toMatchObject({ textSource: "ocr", printedPage: "SMITH 000123" });
    expect(classifyPage(scan, null, null)).toMatchObject({ quality: "unreadable", printedPage: "SMITH 000123" });
    for (const none of [page(), page({ printed_page: null })]) expect(classifyPage(none, null, null)).not.toHaveProperty("printedPage");
  });

  it("a page with a text layer is ok, from the layer", () => {
    expect(classifyPage(page(), null, null)).toMatchObject({ quality: "ok", textSource: "layer", text: page().text });
  });

  it("a blank page is blank, with no text", () => {
    expect(classifyPage(page({ blank: true, text: "", chars: 0 }), null, null)).toMatchObject({
      quality: "blank",
      textSource: "none",
      text: "",
      qualityReason: "Blank page",
    });
  });

  it("an image-only page read clearly is ok, from OCR", () => {
    expect(classifyPage(page({ needs_ocr: true, text: "", chars: 0 }), ocr(), null)).toMatchObject({
      quality: "ok",
      textSource: "ocr",
    });
  });

  it("a page the model calls clear but marks words illegible is low confidence: code overrides the model", () => {
    const r = classifyPage(page({ needs_ocr: true, text: "", chars: 0 }), ocr({ text: "Patient [illegible] lumbar strain improving over the period." }), null);
    expect(r).toMatchObject({ quality: "low_confidence", textSource: "ocr" });
    expect(r.qualityReason).toMatch(/illegible/i);
  });

  it("a page too blurred, dark or faint to rely on is low confidence, whatever the model says of it", () => {
    const blurred = page({ needs_ocr: true, hard_to_read: true, text: "", chars: 0 });
    expect(classifyPage(blurred, ocr(), null)).toMatchObject({ quality: "low_confidence", textSource: "ocr", text: ocr().text, qualityReason: "The page is blurred, dark or faint" });
    expect(classifyPage(blurred, ocr({ legibility: "partial" }), null)).toMatchObject({ quality: "low_confidence", qualityReason: "Some words are illegible" });
    expect(classifyPage(blurred, null, null)).toMatchObject({ quality: "unreadable", text: "" });
  });

  it("a partly legible page keeps its text and says why it's low confidence", () => {
    expect(
      classifyPage(page({ needs_ocr: true, text: "", chars: 0 }), ocr({ legibility: "partial", reason: "Handwriting in the margin" }), null),
    ).toMatchObject({ quality: "low_confidence", qualityReason: "Handwriting in the margin" });
  });

  it("an illegible page, a failed read or a near-empty read is unreadable, and its text is never kept", () => {
    const img = page({ needs_ocr: true, text: "", chars: 0 });
    for (const r of [
      classifyPage(img, ocr({ legibility: "illegible", reason: "Fax too faint", text: "some guess" }), null),
      classifyPage(img, null, null),
      classifyPage(img, ocr({ text: "Pt." }), null),
    ]) {
      expect(r).toMatchObject({ quality: "unreadable", text: "", textSource: "none" });
      expect(r.qualityReason).toBeTruthy();
    }
  });

  it("a page whose text repeats an earlier page is a duplicate, keeps its text, and names the page it repeats", () => {
    expect(classifyPage(page({ page_no: 4 }), null, { pageNo: 1 })).toMatchObject({
      quality: "duplicate",
      textSource: "layer",
      text: page().text,
      duplicateOfPage: 1,
      qualityReason: "Same as page 1",
    });
    expect(
      classifyPage(page({ page_no: 4 }), null, { pageId: "p-1", pageNo: 7, fileName: "ER records.pdf" }),
    ).toMatchObject({ quality: "duplicate", duplicateOfPageId: "p-1", qualityReason: "Same as page 7 of ER records.pdf" });
  });
});

describe("readPageImage", () => {
  it("sends the page image to the page reader with the OCR purpose and returns its reading", async () => {
    let seen: StructuredRequest<unknown> | null = null;
    const model: StructuredModel = {
      async generate<T>(req: StructuredRequest<T>) {
        seen = req as StructuredRequest<unknown>;
        return { data: ocr() as T, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    const r = await readPageImage(model, "iVBORw0KGgo=", { firmId: "f", matterId: "m" });
    expect(r.legibility).toBe("clear");
    const req = seen as unknown as StructuredRequest<unknown>;
    expect(req.context).toMatchObject({ purpose: "read_record_page", firmId: "f", matterId: "m" });
    expect(Array.isArray(req.user) && req.user[0]).toMatchObject({ type: "image", mediaType: "image/png", data: "iVBORw0KGgo=" });
    expect(req.system.map((l) => l.text).join("\n")).toMatch(/never guess/i);
  });
});

describe("ingestRecord", () => {
  const VISIT = page().text;
  function fakeDeps(over: Partial<IngestDeps> = {}) {
    const written: Parameters<IngestDeps["writePages"]>[1] = [];
    const calls: string[] = [];
    let state: "queued" | "processing" | "ready" | "failed" = "queued";
    const deps: IngestDeps = {
      claim: async () => (state === "queued" || state === "processing" ? ((state = "processing"), { id: "r1", workspaceId: "f", matterId: "m", sha256: "a".repeat(64), bytes: 10, storagePath: "f/m/r1.pdf" }) : null),
      pagesWritten: async () => written.reduce((n, p) => Math.max(n, p.pageNo), 0),
      sourceUrl: async (path) => `https://storage/${path}`,
      uploadUrls: async (paths) => Object.fromEntries(paths.map((p) => [p, `https://storage/up/${p}`])),
      readPages: async (req) => {
        calls.push(`read ${req.first_page}-${req.last_page}`);
        const all = [
          page({ page_no: 1, text: VISIT }),
          page({ page_no: 2, text: "", chars: 0, needs_ocr: true, image_hash: "1111111111111111" }),
          page({ page_no: 3, text: "", chars: 0, blank: true, image_hash: "ffffffffffffffff" }),
          page({ page_no: 4, text: VISIT }),
        ];
        return { page_count: all.length, pages: all.filter((p) => p.page_no >= req.first_page && p.page_no <= req.last_page) };
      },
      pageImage: async () => "iVBORw0KGgo=",
      readImage: async () => ocr(),
      knownPages: async (_m, hashes) =>
        written
          .filter((p) => p.imageHash && hashes.includes(p.imageHash))
          .map((p) => ({ pageId: `id-${p.pageNo}`, fileId: "r1", fileName: "r.pdf", pageNo: p.pageNo, imageHash: p.imageHash!, text: p.text })),
      writePages: async (_id, pages) => {
        written.push(...pages);
      },
      finish: async () => {
        state = "ready";
        calls.push("finish");
      },
      fail: async (_id, reason) => {
        state = "failed";
        calls.push(`fail ${reason}`);
      },
      ...over,
    };
    return { deps, written, calls };
  }

  it("reads every batch, OCRs image pages, flags blanks and duplicates, writes pages and finishes", async () => {
    const { deps, written, calls } = fakeDeps();
    expect(await ingestRecord(deps, "r1", { batchSize: 2 })).toEqual({ outcome: "ready", pages: 4 });
    expect(calls).toEqual(["read 1-2", "read 3-4", "finish"]);
    expect(written.map((p) => [p.pageNo, p.quality, p.textSource])).toEqual([
      [1, "ok", "layer"],
      [2, "ok", "ocr"],
      [3, "blank", "none"],
      [4, "duplicate", "layer"],
    ]);
    expect(written[3]!.duplicateOfPageId ?? written[3]!.duplicateOfPage).toBeTruthy();
    expect(written.every((p) => p.imagePath === `f/m/r1/p${p.pageNo}.png`)).toBe(true);
  });

  it("resumes after the pages already written", async () => {
    const { deps, written, calls } = fakeDeps();
    written.push({ pageNo: 1, text: VISIT, textSource: "layer", quality: "ok" }, { pageNo: 2, text: "x".repeat(50), textSource: "ocr", quality: "ok" });
    await ingestRecord(deps, "r1", { batchSize: 2 });
    expect(calls[0]).toBe("read 3-4");
  });

  it("fails the record with a reason a person can read when the file can't be read", async () => {
    const { deps, calls } = fakeDeps({
      readPages: async () => {
        throw Object.assign(new Error("The uploaded file doesn't match the record that was filed."), { rejected: true });
      },
    });
    expect(await ingestRecord(deps, "r1")).toEqual({ outcome: "failed", reason: "The uploaded file doesn't match the record that was filed." });
    expect(calls.at(-1)).toBe("fail The uploaded file doesn't match the record that was filed.");
  });

  it("a page the reader declines or can't read is unreadable, not a failed record", async () => {
    for (const err of [new BrainError("Model declined the request", "refusal"), new PageUnreadableError("No live AI key")]) {
      const { deps, written } = fakeDeps({
        readImage: async () => {
          throw err;
        },
      });
      expect((await ingestRecord(deps, "r1")).outcome).toBe("ready");
      expect(written.find((p) => p.pageNo === 2)).toMatchObject({ quality: "unreadable", textSource: "none" });
    }
  });

  it("a passing reader fault (rate limit, outage) retries the batch rather than storing an unreadable page", async () => {
    const { deps, written } = fakeDeps({
      readImage: async () => {
        throw new Error("429 rate limited");
      },
    });
    await expect(ingestRecord(deps, "r1")).rejects.toThrow("429 rate limited");
    expect(written.find((p) => p.pageNo === 2)).toBeUndefined();
  });

  describe("a page reader that's busy", () => {
    afterEach(() => void vi.useRealTimers());
    const fault = (status?: number) => new BrainError("Model request failed", "provider", { cause: status ? { status } : new Error("dropped") });

    it("is asked for that page again, so the batch's other pages aren't read twice", async () => {
      vi.useFakeTimers();
      const asked: number[] = [];
      const { deps, written, calls } = fakeDeps({
        readImage: async (_png, _claim, pageNo) => {
          asked.push(pageNo);
          if (asked.length < 3) throw fault(asked.length === 1 ? 429 : undefined);
          return ocr();
        },
      });
      const done = ingestRecord(deps, "r1");
      await vi.runAllTimersAsync();
      expect(await done).toEqual({ outcome: "ready", pages: 4 });
      expect(asked).toEqual([2, 2, 2]);
      expect(calls).toEqual(["read 1-50", "finish"]);
      expect(written.find((p) => p.pageNo === 2)).toMatchObject({ quality: "ok", textSource: "ocr" });
    });

    it("is asked three times, and once when it won't take the page", async () => {
      vi.useFakeTimers();
      for (const [status, times] of [[529, 3], [400, 1], [413, 1]] as const) {
        const readImage = vi.fn(async () => {
          throw fault(status);
        });
        const { deps, written } = fakeDeps({ readImage });
        const done = expect(ingestRecord(deps, "r1")).rejects.toThrow("Model request failed");
        await vi.runAllTimersAsync();
        await done;
        expect(readImage, String(status)).toHaveBeenCalledTimes(times);
        expect(written).toEqual([]);
      }
    });
  });

  it("reads no more of a batch's pages once one has failed", async () => {
    const pages = Array.from({ length: 20 }, (_, i) => page({ page_no: i + 1, text: "", chars: 0, needs_ocr: true }));
    const readImage = vi.fn(async (_png: string, _claim: unknown, pageNo: number) => {
      if (pageNo === 1) throw new BrainError("The month's limit was reached", "spend_cap");
      return ocr();
    });
    const { deps } = fakeDeps({ readPages: async () => ({ page_count: pages.length, pages }), readImage });
    await expect(ingestRecord(deps, "r1")).rejects.toThrow("The month's limit was reached");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(readImage.mock.calls.length).toBeLessThanOrEqual(OCR_CONCURRENCY);
  });

  it("keeps what the database can store: no NUL, text cut with a flag, a repeat's reason within its limit", () => {
    const page = { page_no: 1, text: "a\u0000b".repeat(30), chars: 90, rotation: 0, image_hash: "0".repeat(16), blank: false, needs_ocr: false, image_uploaded: true };
    expect(classifyPage(page, null, null).text).toBe("ab".repeat(30));
    const long = classifyPage({ ...page, text: "x".repeat(200_001) }, null, null);
    expect(long).toMatchObject({ quality: "low_confidence", qualityReason: "The page's text was too long to keep in full" });
    expect(long.text).toHaveLength(200_000);
    const dup = classifyPage(page, null, { pageId: "p", pageNo: 3, fileName: "n".repeat(300) });
    expect(dup.quality).toBe("duplicate");
    expect(dup.qualityReason!.length).toBeLessThanOrEqual(300);
  });

  describe("reading some of a record's pages again", () => {
    const claim = { id: "r1", workspaceId: "f", matterId: "m", sha256: "a".repeat(64), bytes: 10, storagePath: "f/m/r1.pdf" };
    const scans = (n: number) => Array.from({ length: n }, (_, i) => page({ page_no: i + 1, text: "", chars: 0, needs_ocr: true, image_hash: String(i + 1).padStart(16, "0") }));
    const from = (pages: VerifyRecordPage[]) => async (req: { first_page: number; last_page: number }) => ({ page_count: pages.length, pages: pages.filter((p) => p.page_no >= req.first_page && p.page_no <= req.last_page) });

    it("reads the images of those pages only, stores nothing, and gives back what each says now", async () => {
      const readImage = vi.fn(async (_png: string, _claim: unknown, pageNo: number) => ocr({ text: `Page ${pageNo}. ${ocr().text}` }));
      const { deps, written } = fakeDeps({ readPages: from(scans(6)), readImage });
      const pages = await readPagesAgain(deps, claim, [5, 2]);
      expect(pages.map((p) => [p.pageNo, p.quality, p.text.slice(0, 7)])).toEqual([[2, "ok", "Page 2."], [5, "ok", "Page 5."]]);
      expect(readImage.mock.calls.map((c) => c[2]).sort()).toEqual([2, 5]);
      expect(written).toEqual([]);
      expect(await readPagesAgain(deps, claim, [])).toEqual([]);
    });

    it("one that repeats another keeps its own text and says which: what a stored page points at doesn't change", async () => {
      const [first, second] = scans(2);
      const { deps } = fakeDeps({
        readPages: from([first!, { ...second!, hard_to_read: true }]),
        knownPages: async () => [{ pageId: "p-9", fileId: "r9", fileName: "ER records.pdf", pageNo: 7, imageHash: second!.image_hash, text: ocr().text }],
      });
      const [page] = await readPagesAgain(deps, claim, [2]);
      expect(page).toMatchObject({ quality: "low_confidence", text: ocr().text, qualityReason: "The page is blurred, dark or faint. Same as page 7 of ER records.pdf" });
      expect(page).not.toHaveProperty("duplicateOfPageId");
    });
  });

  it("does nothing for a record that isn't queued or processing", async () => {
    const { deps, calls } = fakeDeps({ claim: async () => null });
    expect(await ingestRecord(deps, "r1")).toEqual({ outcome: "skipped" });
    expect(calls).toEqual([]);
  });
});
