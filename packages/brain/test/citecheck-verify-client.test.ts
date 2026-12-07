import { describe, expect, it } from "vitest";
import {
  createVerifyClient,
  VerifyRejectedError,
  VerifyUnavailableError,
} from "../src/citecheck/verify-client";

type Call = { url: string; init: RequestInit };

function stub(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const rawCitation = {
  id: "c0",
  type: "case",
  raw_text: "347 U.S. 483",
  normalized: "347 U.S. 483",
  span: { start: 10, end: 22 },
  full_span: { start: 0, end: 30 },
  full_text: "Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954)",
  volume: "347",
  reporter: "U.S.",
  page: "483",
  section: null,
  pin_cite: "495",
  year: "1954",
  court: "scotus",
  plaintiff: "Brown",
  defendant: "Bd. of Educ.",
  parenthetical: null,
  resolves_to: null,
};

function headersOf(init: RequestInit): Headers {
  return new Headers(init.headers);
}

describe("createVerifyClient", () => {
  it("sends the internal key and maps extract responses to camelCase", async () => {
    const { calls, fetchImpl } = stub(() => json({ citations: [rawCitation] }));
    const client = createVerifyClient({ url: "http://verify.test/", key: "k-123", fetch: fetchImpl });

    const out = await client.extract("some text");

    expect(calls[0]?.url).toBe("http://verify.test/v1/extract");
    expect(headersOf(calls[0]!.init).get("x-specter-internal-key")).toBe("k-123");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ text: "some text" });
    expect(out).toEqual([
      {
        id: "c0",
        type: "case",
        rawText: "347 U.S. 483",
        normalized: "347 U.S. 483",
        span: { start: 10, end: 22 },
        fullSpan: { start: 0, end: 30 },
        fullText: "Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954)",
        resolvesTo: null,
        volume: "347",
        reporter: "U.S.",
        page: "483",
        pinCite: "495",
        year: "1954",
        court: "scotus",
        plaintiff: "Brown",
        defendant: "Bd. of Educ.",
      },
    ]);
  });

  it("maps documentText, sending the file as multipart with the key", async () => {
    const { calls, fetchImpl } = stub(() =>
      json({ text: "hello", pages: 1, kind: "docx", warnings: ["page 2 is blank"] }),
    );
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });

    const out = await client.documentText(new Blob(["x"]), "brief.docx");

    expect(out).toEqual({ text: "hello", kind: "docx", warnings: ["page 2 is blank"] });
    expect(calls[0]?.url).toBe("http://verify.test/v1/documents/text");
    expect(headersOf(calls[0]!.init).get("x-specter-internal-key")).toBe("k");
    const body = calls[0]!.init.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get("file")).toBeInstanceOf(Blob);
    expect(((body as FormData).get("file") as File).name).toBe("brief.docx");
  });

  it("maps matchQuote responses to camelCase and sends pages when present", async () => {
    const { calls, fetchImpl } = stub(() =>
      json({
        status: "exact_with_alterations",
        similarity: 0.97,
        matched_text: "inherently unequal",
        start: 4,
        end: 22,
        diff: "- a\n+ b",
        page: 495,
        end_page: 496,
      }),
    );
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });

    const out = await client.matchQuote("inherently unequal", [{ page: 495, text: "x" }], "ignored");

    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      quote: "inherently unequal",
      pages: [{ page: 495, text: "x" }],
    });
    expect(out).toEqual({
      status: "exact_with_alterations",
      similarity: 0.97,
      page: 495,
      endPage: 496,
      matchedText: "inherently unequal",
      diff: "- a\n+ b",
    });
  });

  it("sends source_text when there are no pages", async () => {
    const { calls, fetchImpl } = stub(() =>
      json({ status: "not_found", similarity: 0, matched_text: null, start: null, end: null, diff: null, page: null, end_page: null }),
    );
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });

    const out = await client.matchQuote("q", null, "the opinion");

    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ quote: "q", source_text: "the opinion" });
    expect(out.status).toBe("not_found");
    expect(out.page).toBeNull();
  });

  it("throws VerifyUnavailableError on a network failure", async () => {
    const { fetchImpl } = stub(() => {
      throw new TypeError("fetch failed");
    });
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
    await expect(client.extract("x")).rejects.toBeInstanceOf(VerifyUnavailableError);
  });

  it("throws VerifyUnavailableError on a timeout", async () => {
    const { fetchImpl } = stub(() => {
      throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
    });
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
    await expect(client.matchQuote("q", null, "t")).rejects.toBeInstanceOf(VerifyUnavailableError);
  });

  it("throws VerifyUnavailableError on a 5xx and on 401", async () => {
    for (const status of [500, 502, 401]) {
      const { fetchImpl } = stub(() => json({ detail: "boom" }, status));
      const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
      await expect(client.extract("x")).rejects.toBeInstanceOf(VerifyUnavailableError);
    }
  });

  it("surfaces the service's detail for 413, 415 and 422 on documentText", async () => {
    for (const [status, detail] of [
      [413, "The file is larger than 4 MB."],
      [415, "Unsupported file type."],
      [422, "This PDF has no text layer. It looks scanned."],
    ] as const) {
      const { fetchImpl } = stub(() => json({ detail }, status));
      const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
      const error = await client.documentText(new Blob(["x"]), "a.pdf").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(VerifyRejectedError);
      expect(error).not.toBeInstanceOf(VerifyUnavailableError);
      expect((error as VerifyRejectedError).status).toBe(status);
      expect((error as VerifyRejectedError).message).toBe(detail);
    }
  });

  it("gives a rejection a plain message when the detail is not a string", async () => {
    const { fetchImpl } = stub(() => json({ detail: [{ loc: ["body"] }] }, 422));
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
    const error = await client.documentText(new Blob(["x"]), "a.pdf").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VerifyRejectedError);
    expect((error as VerifyRejectedError).message.length).toBeGreaterThan(0);
  });

  it("treats malformed JSON as unavailable", async () => {
    const { fetchImpl } = stub(() => new Response("<html>not json</html>", { status: 200 }));
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
    await expect(client.extract("x")).rejects.toBeInstanceOf(VerifyUnavailableError);
  });

  it("treats a response that fails validation as unavailable, never an empty result", async () => {
    const bad = [
      json({ nope: true }),
      json({ citations: [{ id: "c0" }] }),
    ];
    for (const response of bad) {
      const { fetchImpl } = stub(() => response);
      const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
      await expect(client.extract("x")).rejects.toBeInstanceOf(VerifyUnavailableError);
    }
    const { fetchImpl } = stub(() => json({ status: "maybe", similarity: 1 }));
    const client = createVerifyClient({ url: "http://verify.test", key: "k", fetch: fetchImpl });
    await expect(client.matchQuote("q", null, "t")).rejects.toBeInstanceOf(VerifyUnavailableError);
    const docs = stub(() => json({ text: 5 }));
    const c2 = createVerifyClient({ url: "http://verify.test", key: "k", fetch: docs.fetchImpl });
    await expect(c2.documentText(new Blob(["x"]), "a.txt")).rejects.toBeInstanceOf(VerifyUnavailableError);
  });
});
