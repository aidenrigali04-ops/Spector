import { describe, expect, it } from "vitest";
import { VerifyRejectedError, VerifyUnavailableError } from "../citecheck/verify-client";
import { createRecordsClient, VerifyBusyError } from "./records-client";

/** What the verify service's answer means for a record: read, refused for good, read later, or a fault. */

const request = { source_url: "https://files.example/r.pdf", sha256: "a".repeat(64), first_page: 1, last_page: 50, image_upload_urls: {} };
const answering = (respond: () => Response | Promise<Response>) => createRecordsClient({ url: "https://verify.example/", key: "k", fetch: async () => respond() }).readPages(request);
const kind = (p: Promise<unknown>) => p.then(() => "read", (e: Error) => e.name);

describe("reading a record's pages", () => {
  it("gives the pages, and says why a file can't be read", async () => {
    expect(await answering(() => Response.json({ page_count: 0, pages: [] }))).toEqual({ page_count: 0, pages: [] });
    const page = { page_no: 1, text: "Notes", chars: 5, rotation: 0, image_hash: "0".repeat(16), blank: false, needs_ocr: false, image_uploaded: true };
    // The number printed on a page, and a service from before it said one.
    const said = await answering(() => Response.json({ page_count: 3, pages: [{ ...page, printed_page: "12" }, { ...page, page_no: 2, printed_page: null }, { ...page, page_no: 3 }] }));
    expect(said.pages.map((p) => p.printed_page ?? null)).toEqual(["12", null, null]);
    await expect(answering(() => Response.json({ detail: "The file is not a readable PDF." }, { status: 422 }))).rejects.toThrow(new VerifyRejectedError(422, "The file is not a readable PDF."));
  });

  it("tells a service that's busy or starting from one that couldn't read these pages", async () => {
    const busy = [
      () => new Response("busy", { status: 503, headers: { "retry-after": "5" } }),
      () => new Response("starting", { status: 502 }),
      () => new Response("slow to start", { status: 504 }),
      () => Promise.reject(new TypeError("fetch failed")),
    ];
    for (const respond of busy) expect(await kind(answering(respond))).toBe("VerifyBusyError");
    const faults = [
      () => new Response("These pages took too long to read.", { status: 503 }),
      () => new Response("broken", { status: 500 }),
      () => Response.json({ pages: "?" }),
      () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")),
    ];
    for (const respond of faults) expect(await kind(answering(respond))).toBe("VerifyUnavailableError");
    expect(new VerifyBusyError("x")).toBeInstanceOf(VerifyUnavailableError);
  });
});

describe("asking where a page's words stand", () => {
  const asked: { url: string; body: unknown }[] = [];
  const places = (respond: () => Response) =>
    createRecordsClient({
      url: "https://verify.example/",
      key: "k",
      fetch: async (url, init) => {
        asked.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return respond();
      },
    }).readPlaces({ sourceUrl: "https://files.example/r.pdf", sha256: "a".repeat(64), pageNo: 4 });

  it("gives each word's place, and the number printed on the page", async () => {
    const said = { text: "Left elbow", words: [[0, 4, 100, 200, 300, 260]], printed_page: "SMITH 000123" };
    expect(await places(() => Response.json(said))).toEqual({ text: "Left elbow", words: [[0, 4, 100, 200, 300, 260]], printedPage: "SMITH 000123" });
    expect(asked).toEqual([{ url: "https://verify.example/v1/records/places", body: { source_url: "https://files.example/r.pdf", sha256: "a".repeat(64), page_no: 4 } }]);
  });

  it("takes no place that's off the page", async () => {
    expect(await kind(places(() => Response.json({ text: "x", words: [[0, 1, 0, 0, 10_001, 5]], printed_page: null })))).toBe("VerifyUnavailableError");
  });
});
