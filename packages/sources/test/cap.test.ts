import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  capReporterSlug,
  fetchJson,
  findCapCase,
  getCapOpinion,
  getCapOpinionByCitations,
  opinionToRead,
  getCapVolume,
  MemoryCache,
  parseCapHtml,
  parseCapLayout,
  reporterIsInCap,
  type SourceDeps,
} from "../src/index";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/cap/${name}`, import.meta.url), "utf8");

const FILES: Record<string, string> = {
  "https://static.case.law/us/347/CasesMetadata.json": fixture("us-347-CasesMetadata.json"),
  "https://static.case.law/us/347/html/0483-01.html": fixture("us-347-0483-01.html"),
};

function makeDeps(
  routes: Record<string, string | Response> = FILES,
): SourceDeps & { calls: string[] } {
  const calls: string[] = [];
  const fakeFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const hit = routes[url];
    if (hit === undefined) return new Response("not found", { status: 404 });
    return typeof hit === "string" ? new Response(hit) : hit;
  }) as typeof fetch;
  return {
    fetch: fakeFetch,
    cache: new MemoryCache(),
    now: () => new Date("2026-12-04T12:00:00Z"),
    calls,
  };
}

describe("capReporterSlug", () => {
  it("maps reporter abbreviations to CAP slugs", () => {
    expect(capReporterSlug("U.S.")).toBe("us");
    expect(capReporterSlug("F.3d")).toBe("f3d");
    expect(capReporterSlug("F. 3d")).toBe("f3d");
    expect(capReporterSlug("N.Y.")).toBe("ny");
    expect(capReporterSlug("S. Ct.")).toBe("s-ct");
    expect(capReporterSlug("F. Supp. 2d")).toBe("f-supp-2d");
  });

  it("returns null for reporters CAP does not publish", () => {
    expect(capReporterSlug("Westlaw")).toBeNull();
    expect(capReporterSlug("WL")).toBeNull();
    expect(capReporterSlug("")).toBeNull();
  });

  it("reporterIsInCap needs a known reporter and a numeric volume", () => {
    expect(reporterIsInCap("U.S.", "347")).toBe(true);
    expect(reporterIsInCap("U.S.", "three")).toBe(false);
    expect(reporterIsInCap("Westlaw", "347")).toBe(false);
  });
});

describe("findCapCase", () => {
  it("finds Brown v. Board of Education by first page", async () => {
    const res = await findCapCase("U.S.", "347", 483, makeDeps());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.name).toContain("BROWN");
    expect(res.value.firstPage).toBe(483);
    expect(res.value.lastPage).toBe(496);
    expect(res.value.id).toBe(11301409);
    expect(res.value.reporterSlug).toBe("us");
    expect(res.value.htmlPath).toBe("us/347/html/0483-01.html");
    expect(res.value.citations.some((c) => c.cite === "347 U.S. 483")).toBe(true);
    expect(res.value.court.abbreviation).toBe("U.S.");
  });

  it("is not_found when no case starts on the page (a pin page is not a first page)", async () => {
    const res = await findCapCase("U.S.", "347", 484, makeDeps());
    expect(res).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("is unknown_reporter for a reporter CAP does not publish", async () => {
    const res = await findCapCase("Westlaw", "347", 483, makeDeps());
    expect(res).toMatchObject({ ok: false, reason: "unknown_reporter" });
  });

  it("is ambiguous, never a guess, when two cases start on the same page", async () => {
    const meta = JSON.parse(FILES["https://static.case.law/us/347/CasesMetadata.json"]!) as {
      file_name: string;
    }[];
    const twin = { ...meta.find((c) => c.file_name === "0483-01")!, file_name: "0483-02", id: 1 };
    const deps = makeDeps({
      "https://static.case.law/us/347/CasesMetadata.json": JSON.stringify([...meta, twin]),
    });
    expect(await findCapCase("U.S.", "347", 483, deps)).toMatchObject({
      ok: false,
      reason: "ambiguous",
    });
  });

  it("is unavailable, never not_found, when the volume metadata is malformed", async () => {
    const deps = makeDeps({
      "https://static.case.law/us/347/CasesMetadata.json": JSON.stringify([{ id: "nope" }]),
    });
    expect(await findCapCase("U.S.", "347", 483, deps)).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });
});

describe("getCapVolume", () => {
  it("serves the second call from the cache", async () => {
    const deps = makeDeps();
    await getCapVolume("U.S.", "347", deps);
    await getCapVolume("U.S.", "347", deps);
    await findCapCase("U.S.", "347", 483, deps);
    expect(deps.calls).toEqual(["https://static.case.law/us/347/CasesMetadata.json"]);
  });

  it("does not cache failures", async () => {
    const deps = makeDeps({});
    expect(await getCapVolume("U.S.", "347", deps)).toMatchObject({
      ok: false,
      reason: "not_found",
    });
    expect(await getCapVolume("U.S.", "347", deps)).toMatchObject({
      ok: false,
      reason: "not_found",
    });
    expect(deps.calls).toHaveLength(2);
  });

  it("maps a 404 volume to not_found", async () => {
    const res = await getCapVolume("U.S.", "9999", makeDeps());
    expect(res).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("maps a throwing fetch to unavailable, not not_found", async () => {
    const deps: SourceDeps = {
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
      cache: new MemoryCache(),
    };
    expect(await getCapVolume("U.S.", "347", deps)).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });

  it("maps a 5xx to unavailable", async () => {
    const deps = makeDeps({
      "https://static.case.law/us/347/CasesMetadata.json": new Response("boom", { status: 503 }),
    });
    expect(await getCapVolume("U.S.", "347", deps)).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });
});

describe("fetchJson", () => {
  const url = "https://example.test/x";

  it("maps 429 to rate_limited with retryAt from Retry-After seconds", async () => {
    const deps = makeDeps({
      [url]: new Response("slow down", { status: 429, headers: { "retry-after": "30" } }),
    });
    expect(await fetchJson(url, deps)).toEqual({
      ok: false,
      reason: "rate_limited",
      detail: "HTTP 429",
      retryAt: "2026-12-04T12:00:30.000Z",
    });
  });

  it("gives a retryAt even without a Retry-After header", async () => {
    const deps = makeDeps({ [url]: new Response("", { status: 429 }) });
    const res = await fetchJson(url, deps);
    expect(res).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: "2026-12-04T12:01:00.000Z",
    });
  });

  it("maps a timeout to unavailable", async () => {
    const deps: SourceDeps = {
      fetch: ((_url: string | URL | Request, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })) as typeof fetch,
      cache: new MemoryCache(),
      timeoutMs: 20,
    };
    expect(await fetchJson(url, deps)).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("treats invalid JSON as unavailable", async () => {
    expect(await fetchJson(url, makeDeps({ [url]: "<html>" }))).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });
});

describe("parseCapHtml", () => {
  const pages = parseCapHtml(fixture("us-347-0483-01.html"), 483);
  const pageOf = (n: number) => pages.find((p) => p.page === n)?.text ?? "";

  it("puts 'inherently unequal' on page 495 and nowhere else", async () => {
    expect(pageOf(495)).toContain("inherently unequal");
    expect(pages.filter((p) => p.text.includes("inherently unequal")).map((p) => p.page)).toEqual([
      495,
    ]);
  });

  it("starts at the first page and covers 483 through 496 once each", () => {
    expect(pages.map((p) => p.page)).toEqual(Array.from({ length: 14 }, (_, i) => 483 + i));
    expect(pageOf(483)).toContain("BROWN et al.");
  });

  it("returns plain text with no tags, page labels or footnote markers", () => {
    for (const p of pages) {
      expect(p.text).not.toMatch(/<[a-z/]/i);
      expect(p.text).not.toMatch(/\*\d{3}/);
    }
  });

  it("keeps footnote text on the page that references it", () => {
    expect(pages.map((p) => p.text).join("\n")).toContain("In the Kansas case");
    expect(pageOf(486)).toContain("In the Kansas case");
  });

  it("assigns text before the first marker to firstPage", () => {
    const out = parseCapHtml(
      '<p>Alpha</p><a class="page-label" href="#p6">*6</a><p>Beta &amp; gamma</p>',
      5,
    );
    expect(out).toEqual([
      { page: 5, text: "Alpha" },
      { page: 6, text: "Beta & gamma" },
    ]);
  });
});

describe("parseCapLayout (fix 6)", () => {
  // The shape CAP really gives: a page label inside a word, and the footnote printed after the body.
  const label = (n: number) =>
    `<a id="p${n}" href="#p${n}" data-label="${n}" class="page-label">*${n}</a>`;
  const html =
    `<p>If you choose to answer questions or make a state${label(896)}ment, you have the right to stop.` +
    `<a class="footnotemark" href="#footnote_1_1" id="ref_footnote_1_1">1</a></p>` +
    `<p>An inter-${label(897)}ested party may speak. The word well-${label(898)}known stands.</p>` +
    `<p>Then, ${label(899)}Alpha begins the page. Here ${label(900)}the next page starts.</p>` +
    `<aside data-label="1" class="footnote" id="footnote_1_1"><a href="#ref_footnote_1_1">1</a><p>Officers were also present.</p></aside>`;
  const layout = parseCapLayout(html, 895);

  it("keeps each page's body apart from the footnotes it cites", () => {
    expect(layout.map((l) => l.page)).toEqual([895, 896, 897, 898, 899, 900]);
    expect(layout[0]).toMatchObject({ page: 895, body: "If you choose to answer questions or make a state", notes: [] });
    expect(layout[1]!.body).toBe("ment, you have the right to stop.\nAn inter-");
    expect(layout[1]!.notes).toEqual(["Officers were also present."]);
  });

  it("marks a page that opens by finishing a word, and says whether it broke at a hyphen", () => {
    expect(layout[0]!.continues).toBeUndefined();
    expect(layout[1]!.continues).toBe("word");
    expect(layout[2]!.continues).toBe("hyphen");
    expect(layout[3]!.continues).toBe("hyphen");
  });

  it("does not mark a break between two words, or one that opens a capitalised word", () => {
    expect(layout[4]!.continues).toBeUndefined();
    expect(layout[5]!.continues).toBeUndefined();
  });

  it("leaves parseCapHtml's pages as they were: footnotes follow the body", () => {
    const pages = parseCapHtml(html, 895);
    expect(pages[1]!.text).toBe("ment, you have the right to stop.\nAn inter-\nOfficers were also present.");
  });

  it("is kept on the opinion getCapOpinion returns", async () => {
    const deps = makeDeps();
    const found = await findCapCase("U.S.", "347", 483, deps);
    if (!found.ok) throw new Error("fixture lookup failed");
    const res = await getCapOpinion(found.value, deps);
    if (!res.ok) throw new Error("fixture opinion failed");
    expect(res.value.layout?.map((l) => l.page)).toEqual(res.value.pages?.map((p) => p.page));
    expect(res.value.layout?.find((l) => l.page === 486)?.notes.join(" ")).toContain("In the Kansas case");
    expect(res.value.layout?.find((l) => l.page === 486)?.body).not.toContain("In the Kansas case");
  });
});

describe("getCapOpinion", () => {
  it("returns the whole opinion with pages, and caches it", async () => {
    const deps = makeDeps();
    const found = await findCapCase("U.S.", "347", 483, deps);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    const res = await getCapOpinion(found.value, deps);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.sourceId).toBe("cap:11301409");
    expect(res.value.url).toBe("https://static.case.law/us/347/html/0483-01.html");
    expect(res.value.text).toContain("Separate educational facilities are inherently unequal.");
    expect(res.value.pages).toHaveLength(14);
    expect(res.value.truncated).toBe(false);
    await getCapOpinion(found.value, deps);
    expect(deps.calls.filter((u) => u.endsWith(".html"))).toHaveLength(1);
  });

  it("is unavailable when the HTML cannot be fetched", async () => {
    const deps = makeDeps();
    const found = await findCapCase("U.S.", "347", 483, deps);
    if (!found.ok) throw new Error("fixture lookup failed");
    const down = makeDeps({
      "https://static.case.law/us/347/html/0483-01.html": new Response("", { status: 502 }),
    });
    expect(await getCapOpinion(found.value, down)).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });
});

describe("opinionToRead", () => {
  const page = (n: number, body: string) => `<a class="page-label">*${n}</a>${body}`;
  const html = `<section class="casebody"><section class="head-matter"><p>Syllabus.</p></section><article class="opinion" data-type="majority"><p>The court holds the rule.<a class="footnotemark" href="#footnote_1_1" id="ref_footnote_1_1">1</a></p>${page(484, "<p>Affirmed.</p>")}</article><article class="opinion" data-type="dissent"><p>I would hold otherwise.<a class="footnotemark" href="#footnote_2_1" id="ref_footnote_2_1">1</a></p></article><article class="opinion" data-type="rehearing"><p>On rehearing, the court adheres.</p></article><aside data-label="1" class="footnote" id="footnote_1_1"><p>A note of the court.</p></aside><aside data-label="1" class="footnote" id="footnote_2_1"><p>A note of the dissent.</p></aside></section>`;

  it("leaves out the head matter and puts a dissent, with its notes, under a line that says it is not the court's", async () => {
    const deps = makeDeps({ ...FILES, "https://static.case.law/us/347/html/0483-01.html": html });
    const res = await getCapOpinionByCitations(["347 U.S. 483"], deps, { year: "1954" });
    if (!res.ok) throw new Error(JSON.stringify(res));
    const text = opinionToRead(res.value);
    const label = text.indexOf("[Dissenting opinion, not the opinion of the court]");
    expect(text).not.toContain("Syllabus");
    for (const own of ["The court holds the rule.", "Affirmed.", "On rehearing, the court adheres.", "A note of the court."]) expect(text.slice(0, label)).toContain(own);
    for (const theirs of ["I would hold otherwise.", "A note of the dissent."]) expect(text.slice(label)).toContain(theirs);
  });

  it("is the text from the opinion's start when no separate opinion is marked", () => expect(opinionToRead({ text: "Head. Opinion.", opinionFrom: 6 })).toBe("Opinion."));
});

describe("getCapOpinionByCitations", () => {
  it("reads the opinion at a citation CAP holds, with its pages, and skips a reporter it does not publish without a request", async () => {
    const deps = makeDeps();
    const res = await getCapOpinionByCitations(["12 F.4th 345", "347 U.S. 483"], deps, { year: "1954" });
    expect(res.ok && res.value.sourceLabel).toBe("Caselaw Access Project");
    expect(res.ok && res.value.pages?.[0]?.page).toBe(483);
    // The opinion starts after the head matter (the syllabus and counsel), at the court's own first words.
    const from = res.ok ? (res.value.opinionFrom ?? 0) : 0;
    expect(from).toBeGreaterThan(0);
    expect(res.ok && res.value.text.slice(0, from)).toContain("Thurgood Marshall");
    expect(res.ok && res.value.text.slice(from, from + 400)).toMatch(/Chief Justice Warren/i);
    expect(res.ok && res.value.text.slice(from)).not.toContain("argued the cause");
    expect(deps.calls.every((u) => u.startsWith("https://static.case.law/us/347/"))).toBe(true);
  });

  it("does not read a case decided in another year as this one, or one CAP lacks", async () => {
    const deps = makeDeps();
    expect((await getCapOpinionByCitations(["347 U.S. 483"], deps, { year: "1999" })).ok).toBe(false);
    expect((await getCapOpinionByCitations(["999 U.S. 1", "not a citation"], deps)).ok).toBe(false);
  });
});
