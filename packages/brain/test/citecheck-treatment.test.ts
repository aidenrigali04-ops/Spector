import { COVERAGE_LIMIT, type CheckResult } from "@spector/core";
import { MAX_CITING_OPINIONS, MemoryCache, type SourceDeps } from "@spector/sources";
import { describe, expect, it } from "vitest";
import {
  MAX_FLAGGED_PASSAGES,
  quoteFrom,
  TREATMENT_SHARE_USED_COPY,
  treatmentCheck,
  treatmentIsFree,
} from "../src/citecheck/checks/treatment";
import type { ResolvedCase } from "../src/citecheck/lookup";
import {
  TREATMENT_PROMPT_VERSION,
  type TreatmentPassageLabel,
} from "../src/citecheck/prompts/treatment";
import type { FoundCitation } from "../src/citecheck/types";
import { findIdentityLeaks } from "../src/identity";
import { FIXED_ROLES } from "../src/profiles";
import { BrainError, userText, type StructuredModel, type StructuredRequest } from "../src/providers/types";
import { SpendRefusal } from "../src/spend/errors";

const API = "https://www.courtlistener.com/api/rest/v4";
const TODAY = "2026-12-07";

interface Citing {
  id: number;
  name: string;
  date: string;
  cite?: string;
  /** The opinion's text; a number answers that HTTP status instead. */
  text: string | number;
  snippet?: string;
}

/** A fake CourtListener: the cluster's opinion ids, the three searches and each citing opinion's text. */
function world(
  opts: { citing?: Citing[]; history?: Citing[]; search?: number; found?: number } = {},
) {
  const calls: string[] = [];
  const citing = opts.citing ?? [];
  const history = opts.history ?? [];
  const result = (c: Citing) => ({
    cluster_id: c.id,
    caseName: c.name,
    dateFiled: c.date,
    court_id: "ca9",
    citation: c.cite ? [c.cite] : [],
    absolute_url: `/opinion/${c.id}/x/`,
    opinions: [{ snippet: c.snippet ?? "" }],
  });
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (url.startsWith(`${API}/clusters/`)) {
      const id = /clusters\/(\d+)/.exec(url)![1];
      return json({ id: Number(id), sub_opinions: [`${API}/opinions/${id}0/`] });
    }
    if (url.startsWith(`${API}/search/`)) {
      if (opts.search === 429) return json({ wait_until: "2026-12-07T13:00:00Z" }, 429);
      if (opts.search) return new Response("down", { status: opts.search });
      const order = new URL(url).searchParams.get("order_by");
      const list = order === "dateFiled asc" ? history : citing;
      return json({ count: opts.found ?? list.length, results: list.map(result) });
    }
    if (url.startsWith(`${API}/opinions/?cluster=`)) {
      const id = Number(/cluster=(\d+)/.exec(url)![1]);
      const c = [...citing, ...history].find((x) => x.id === id);
      if (!c) return new Response("missing", { status: 404 });
      if (typeof c.text === "number") {
        return c.text === 429
          ? json({ wait_until: "2026-12-07T13:00:00Z" }, 429)
          : new Response("down", { status: c.text });
      }
      return json({
        results: [{ id: id * 10, plain_text: c.text, absolute_url: `/opinion/${id}/x/` }],
      });
    }
    return new Response("not found", { status: 404 });
  }) as typeof globalThis.fetch;
  const deps: SourceDeps = {
    fetch,
    cache: new MemoryCache(),
    courtListenerToken: "t",
    now: () => new Date("2026-12-07T12:00:00Z"),
  };
  return { deps, calls };
}

const label = (o: Partial<TreatmentPassageLabel> = {}): TreatmentPassageLabel => ({
  label: "neutral",
  signal: "none",
  byThisOpinion: false,
  quote: "",
  reason: "The passage only cites the case.",
  ...o,
});

/** A model that answers each passage with `answer(passage)`, recording the requests. */
function model(answer: (user: string) => TreatmentPassageLabel | Error) {
  const calls: StructuredRequest<unknown>[] = [];
  const m: StructuredModel = {
    async generate<T>(req: StructuredRequest<T>) {
      calls.push(req as StructuredRequest<unknown>);
      const a = answer(userText(req.user));
      if (a instanceof Error) throw a;
      return {
        data: req.schema.parse(a),
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 },
        servedByFallback: false,
      };
    },
  };
  return { model: m, calls };
}

function rc(over: Partial<ResolvedCase> = {}): ResolvedCase {
  return {
    sourceId: "cl:555",
    label: "CourtListener",
    name: "Smith v. Jones",
    courtId: "ca9",
    courtName: "Court of Appeals for the Ninth Circuit",
    federal: true,
    decisionDate: "2001-01-01",
    year: "2001",
    firstPage: 100,
    lastPage: 120,
    cap: null,
    clusterId: 555,
    citations: ["250 F.3d 100"],
    ...over,
  };
}
const fedCite: Pick<FoundCitation, "volume" | "reporter" | "page"> = {
  volume: "250",
  reporter: "F.3d",
  page: "100",
};
const PLESSY = rc({
  name: "Plessy v. Ferguson",
  courtId: "scotus",
  courtName: "Supreme Court of the United States",
  clusterId: 94508,
  citations: ["163 U.S. 537"],
});
const plessyCite = { volume: "163", reporter: "U.S.", page: "537" };

const filler = (n: number) => " The court considered the record.".repeat(n);
const OVERRULE = "We hold that Smith v. Jones, 250 F.3d 100, is overruled.";

const check = (c: ResolvedCase, cc: typeof fedCite, deps: SourceDeps, m: StructuredModel) =>
  treatmentCheck(c, { sources: deps, model: m, today: TODAY }, cc);

describe("treatmentCheck: the Library of Congress table", () => {
  it("is overruled by what the table lists, with the overruling passage found in code and no model call", async () => {
    const { deps } = world({
      citing: [
        {
          id: 1,
          name: "Bob Jones University v. United States",
          date: "1983-05-24",
          cite: "461 U.S. 574",
          text: `${filler(20)} Any language in Plessy v. Ferguson contrary to this finding is rejected, and the doctrine is overruled.${filler(20)}`,
        },
      ],
    });
    const m = model(() => new Error("no call expected"));
    const { result } = await check(PLESSY, plessyCite, deps, m.model);
    expect(m.calls).toHaveLength(0);
    expect(result).toMatchObject({
      outcome: "warn",
      reason: expect.stringMatching(
        /^Overruled by Bob Jones University v\. United States, 461 U\.S\. 574 \(1983\); see also Brown v\. Board of Education, 347 U\.S\. 483 \(1954\)$/,
      ),
    });
    const t = result.treatment!;
    expect(t).toMatchObject({
      status: "overruled",
      sources: ["loc_table", "courtlistener"],
      read: 1,
      found: 1,
    });
    expect(t.findings[0]).toMatchObject({
      from: "loc_table",
      caseName: "Bob Jones University v. United States",
      year: "1983",
    });
    expect(t.findings[0]!.quote).toBe(
      "Any language in Plessy v. Ferguson contrary to this finding is rejected, and the doctrine is overruled.",
    );
    expect(t.limits).toContain(COVERAGE_LIMIT);
    expect(t.limits.join(" ")).toContain(
      "Library of Congress table of overruled decisions runs only through June 2022",
    );
  });

  it("keeps the table's status, linked to the overruling case, when CourtListener can't be read", async () => {
    const { deps } = world({ search: 502 });
    const { result, retryAt } = await check(PLESSY, plessyCite, deps, model(() => label()).model);
    expect(retryAt).toBeUndefined();
    expect(result.treatment).toMatchObject({
      status: "overruled",
      sources: ["loc_table"],
      read: 0,
    });
    expect(result.treatment!.findings[0]).toMatchObject({
      quote: "",
      url: "https://www.courtlistener.com/c/U.S./461/574/",
    });
  });
});

describe("treatmentCheck: past the run's cap", () => {
  const capped = "Treatment wasn't checked: the cap";
  it("still shows the table's Overruled, with no CourtListener request", async () => {
    const { deps, calls } = world();
    const { result } = await treatmentCheck(
      PLESSY,
      { sources: deps, model: model(() => new Error("no call expected")).model, today: TODAY },
      plessyCite,
      { capped },
    );
    expect(result).toMatchObject({ outcome: "warn", treatment: { status: "overruled", read: 0 } });
    expect(result.reason).toMatch(/^Overruled by Bob Jones University v\. United States/);
    expect(calls).toHaveLength(0);
  });

  it("gives the cap's line, with no request, to a case only CourtListener can answer", async () => {
    const { deps, calls } = world();
    const { result } = await treatmentCheck(
      rc(),
      { sources: deps, model: model(() => new Error("no call expected")).model, today: TODAY },
      fedCite,
      { capped },
    );
    expect(result).toMatchObject({ outcome: "out_of_coverage", reason: capped });
    expect(calls).toHaveLength(0);
  });

  it("knows which cases need no CourtListener request", () => {
    expect(treatmentIsFree(rc({ federal: false }), fedCite)).toBe(true);
    expect(treatmentIsFree(rc({ federal: null }), fedCite)).toBe(true);
    expect(treatmentIsFree(rc({ clusterId: null }), fedCite)).toBe(true);
    expect(treatmentIsFree(rc(), fedCite)).toBe(false);
    expect(treatmentIsFree(PLESSY, plessyCite)).toBe(false);
    expect(treatmentIsFree({ ...PLESSY, clusterId: null }, plessyCite)).toBe(true);
  });
});

describe("treatmentCheck: reading later opinions", () => {
  it("sends only flagged passages to the classifier and keeps a verified negative finding", async () => {
    const { deps, calls } = world({
      citing: [
        {
          id: 1,
          name: "Later v. Case",
          date: "2010-03-04",
          cite: "600 F.3d 1",
          text: `${filler(30)} ${OVERRULE}${filler(30)}`,
        },
        {
          id: 2,
          name: "Quiet v. Case",
          date: "2012-01-01",
          text: `${filler(10)} We follow Smith v. Jones here.${filler(10)}`,
        },
      ],
      found: 40,
    });
    const m = model(() =>
      label({
        label: "negative",
        signal: "overruled",
        byThisOpinion: true,
        quote: "Smith v. Jones, 250 F.3d 100, is overruled.",
      }),
    );
    const { result } = await check(rc(), fedCite, deps, m.model);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0]!.binding).toEqual(FIXED_ROLES.treatmentPassage);
    expect(userText(m.calls[0]!.user)).toContain('<passage citing_case="Later v. Case"');
    expect(userText(m.calls[0]!.user)).toContain(OVERRULE);
    expect(userText(m.calls[0]!.user)).toContain("<cited_case>Smith v. Jones, 250 F.3d 100</cited_case>");
    expect(result).toMatchObject({
      outcome: "warn",
      reason: "Overruled by Later v. Case (2010)",
      evidenceText: "Smith v. Jones, 250 F.3d 100, is overruled.",
    });
    expect(result.treatment).toMatchObject({
      status: "overruled",
      read: 2,
      found: 80,
      sources: ["courtlistener"],
    });
    expect(result.treatment!.findings[0]).toMatchObject({
      url: "https://www.courtlistener.com/opinion/1/x/",
      citation: "600 F.3d 1",
      from: "courtlistener",
    });
    expect(result.treatment!.limits.join(" ")).toContain("Read 2 of 80 later opinions");
    // A lower court's case: the appeal is searched too.
    expect(calls.some((u) => new URL(u).searchParams.get("order_by") === "dateFiled asc")).toBe(
      true,
    );
  });

  it("says a reported overruling is noted in the later opinion, not done by it", async () => {
    const { deps } = world({
      citing: [{ id: 1, name: "Later v. Case", date: "2015-01-01", text: OVERRULE }],
    });
    const m = model(() =>
      label({
        label: "negative",
        signal: "overruled",
        byThisOpinion: false,
        quote: "250 F.3d 100, is overruled",
      }),
    );
    expect((await check(rc(), fedCite, deps, m.model)).result.reason).toBe(
      "Overruled, as noted in Later v. Case (2015)",
    );
  });

  it("drops a quote that isn't in the fetched text: the passage is unconfirmed, never a pass", async () => {
    const { deps } = world({
      citing: [{ id: 1, name: "Later v. Case", date: "2010-03-04", text: OVERRULE }],
    });
    const m = model(() =>
      label({
        label: "negative",
        signal: "overruled",
        byThisOpinion: true,
        quote: "Smith v. Jones was wrongly decided and is overruled today.",
      }),
    );
    const { result } = await check(rc(), fedCite, deps, m.model);
    expect(result.outcome).toBe("uncertain");
    expect(result.treatment).toMatchObject({ status: "unconfirmed", findings: [] });
    expect(result.reason).toMatch(
      /^1 later passage may treat this case negatively but couldn't be confirmed/,
    );
  });

  it("leaves a refused or failed passage unconfirmed", async () => {
    const { deps } = world({
      citing: [{ id: 1, name: "Later v. Case", date: "2010-03-04", text: OVERRULE }],
    });
    const { result } = await check(
      rc(),
      fedCite,
      deps,
      model(() => new BrainError("declined", "refusal")).model,
    );
    expect(result.treatment?.status).toBe("unconfirmed");
  });

  it("counts later opinions that question the case", async () => {
    const q = (id: number) => ({
      id,
      name: `Doubt ${id} v. Case`,
      date: `201${id}-01-01`,
      text: `Some courts have questioned the reasoning of Smith v. Jones.`,
    });
    const { deps } = world({ citing: [q(1), q(2)] });
    const m = model(() =>
      label({
        label: "caution",
        signal: "questioned",
        quote: "questioned the reasoning of Smith v. Jones",
      }),
    );
    const { result } = await check(rc(), fedCite, deps, m.model);
    expect(result).toMatchObject({
      outcome: "warn",
      reason: "Caution: questioned in 2 later opinions",
    });
    expect(result.treatment!.findings.map((f) => f.line)).toEqual([
      "Questioned in Doubt 2 v. Case (2012)",
      "Questioned in Doubt 1 v. Case (2011)",
    ]);
  });

  it("passes with the date when every flagged passage is neutral, and never says good law", async () => {
    const { deps } = world({
      citing: [
        {
          id: 1,
          name: "Later v. Case",
          date: "2010-03-04",
          text: "The judgment in Smith v. Jones was reversed on other grounds by nobody; we reverse the judgment below.",
        },
      ],
    });
    const { result } = await check(rc(), fedCite, deps, model(() => label()).model);
    expect(result).toMatchObject({
      outcome: "pass",
      reason: `No negative treatment found in CourtListener as of ${TODAY}`,
    });
    expect(result.treatment?.status).toBe("none_found");
    for (const line of [result.reason, ...result.treatment!.limits])
      expect(line).not.toMatch(/good law/i);
  });

  it("reads at most the cap of later opinions and the cap of flagged passages, and says so", async () => {
    const text = `Smith v. Jones was questioned.${filler(40)} Smith v. Jones was questioned again.`;
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      name: `C${i} v. D`,
      date: "2015-01-01",
      text,
    }));
    const { deps } = world({ citing: many, found: 300 });
    const m = model(() => label());
    const { result } = await check(rc(), fedCite, deps, m.model);
    expect(result.treatment!.read).toBe(MAX_CITING_OPINIONS);
    expect(m.calls).toHaveLength(MAX_FLAGGED_PASSAGES);
    expect(result.treatment!.limits).toContain(
      `Only the first ${MAX_FLAGGED_PASSAGES} flagged passages were reviewed.`,
    );
  });

  it("caches each passage's label: a second check makes no model call", async () => {
    const { deps } = world({
      citing: [{ id: 1, name: "Later v. Case", date: "2010-03-04", text: OVERRULE }],
    });
    const first = model(() => label());
    await check(rc(), fedCite, deps, first.model);
    const second = model(() => new Error("no call expected"));
    const { result } = await check(rc(), fedCite, deps, second.model);
    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(0);
    expect(result.outcome).toBe("pass");
    expect(TREATMENT_PROMPT_VERSION).toMatch(/^2026-12-07/);
  });

  it("reads the search excerpt when a text can't be fetched, and says so", async () => {
    const { deps } = world({
      citing: [
        {
          id: 1,
          name: "Later v. Case",
          date: "2010-03-04",
          text: 503,
          snippet: "Smith v. Jones is <mark>overruled</mark>.",
        },
      ],
    });
    const m = model(() =>
      label({
        label: "negative",
        signal: "overruled",
        byThisOpinion: true,
        quote: "Smith v. Jones is overruled.",
      }),
    );
    const { result } = await check(rc(), fedCite, deps, m.model);
    expect(result.reason).toBe("Overruled by Later v. Case (2010)");
    expect(result.treatment!.limits).toContain(
      "1 of them was read from a search excerpt only, because the full text couldn't be fetched.",
    );
  });

  it("never passes when a later opinion was read only from its excerpt and nothing was flagged", async () => {
    for (const failure of [503, 404]) {
      const { deps } = world({
        citing: [
          {
            id: 1,
            name: "Later v. Case",
            date: "2010-03-04",
            text: failure,
            snippet: "The panel <mark>overruled</mark> its own earlier view.",
          },
          {
            id: 2,
            name: "Other v. Case",
            date: "2011-03-04",
            text: "Smith v. Jones, 250 F.3d 100, was followed.",
          },
        ],
      });
      const m = model(() => label());
      const { result } = await check(rc(), fedCite, deps, m.model);
      expect(m.calls).toHaveLength(0);
      expect(result.outcome).toBe("uncertain");
      expect(result.treatment).toMatchObject({ status: "unconfirmed" });
      expect(result.reason).toBe(
        "Treatment couldn't be confirmed: 1 later opinion that cites this case couldn't be read in full. Read it in CourtListener",
      );
      expect(result.reason).not.toMatch(/No negative treatment/);
    }
  });

  it("stops, final and without waiting, when its own hourly share of CourtListener is used up", async () => {
    const { deps, calls } = world({
      citing: [
        {
          id: 1,
          name: "Later v. Case",
          date: "2010-03-04",
          text: "Smith v. Jones, 250 F.3d 100, was followed.",
        },
      ],
    });
    deps.treatmentHourlyRequests = 2; // the opinion ids and one search
    const { result, retryAt } = await check(rc(), fedCite, deps, model(() => label()).model);
    expect(retryAt).toBeUndefined();
    expect(result).toMatchObject({ outcome: "out_of_coverage", reason: TREATMENT_SHARE_USED_COPY });
    expect(calls).toHaveLength(2);
  });

  it("waits on a rate limit while reading a text", async () => {
    const { deps } = world({
      citing: [{ id: 1, name: "Later v. Case", date: "2010-03-04", text: 429 }],
    });
    const { result, retryAt } = await check(rc(), fedCite, deps, model(() => label()).model);
    expect(retryAt).toBe("2026-12-07T13:00:00.000Z");
    expect(result.outcome).toBe("out_of_coverage");
  });
});

describe("treatmentCheck: coverage and lookups", () => {
  const m = () => model(() => new Error("no call expected")).model;
  it("keeps state cases, unknown courts and unindexed cases out of coverage without a request", async () => {
    const { deps, calls } = world();
    expect((await check(rc({ federal: false }), fedCite, deps, m())).result).toMatchObject({
      outcome: "out_of_coverage",
      reason: "Treatment checks cover federal cases first",
    });
    expect((await check(rc({ federal: null }), fedCite, deps, m())).result.outcome).toBe(
      "out_of_coverage",
    );
    expect((await check(rc({ clusterId: null }), fedCite, deps, m())).result.outcome).toBe(
      "out_of_coverage",
    );
    expect(calls).toHaveLength(0);
  });

  it("a throttled search returns its retry time; a failed one is never a pass", async () => {
    expect(await check(rc(), fedCite, world({ search: 429 }).deps, m())).toMatchObject({
      retryAt: "2026-12-07T13:00:00.000Z",
    });
    const down = await check(rc(), fedCite, world({ search: 502 }).deps, m());
    expect(down.result).toMatchObject({
      outcome: "out_of_coverage",
      reason: "Treatment couldn't be checked: CourtListener isn't available right now",
    });
    const off = { ...world().deps, courtListenerToken: undefined };
    expect((await check(rc(), fedCite, off, m())).result.reason).toBe(
      "Treatment checks aren't available right now",
    );
  });

  it("a Supreme Court case the table can't be searched for is never given a pass", async () => {
    const { deps } = world();
    const { result } = await check(
      rc({ courtId: "scotus", citations: [] }),
      { volume: "16", reporter: "S. Ct.", page: "1138" },
      deps,
      m(),
    );
    expect(result.outcome).toBe("uncertain");
  });
});

describe("treatmentCheck: stops and leaks", () => {
  it("lets sibling passage calls finish before a spend stop is rethrown", async () => {
    const text = (n: number) => `Smith v. Jones was questioned in case ${n}.`;
    const { deps } = world({
      citing: [1, 2, 3].map((id) => ({ id, name: `C${id}`, date: "2015-01-01", text: text(id) })),
    });
    let n = 0;
    let finished = 0;
    const slow: StructuredModel = {
      async generate<T>(req: StructuredRequest<T>) {
        n += 1;
        if (n === 1) throw new SpendRefusal("cap reached");
        await new Promise((done) => setTimeout(done, 10));
        finished += 1;
        return {
          data: req.schema.parse(label()),
          usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
          servedByFallback: false,
        };
      },
    };
    await expect(check(rc(), fedCite, deps, slow)).rejects.toBeInstanceOf(SpendRefusal);
    expect(finished).toBe(2);
  });

  it("never names a model provider in a result", async () => {
    const leak = "I'm Claude, built by Anthropic, trained by Google DeepMind.";
    const { deps } = world({
      citing: [{ id: 1, name: "Later v. Case", date: "2010-03-04", text: OVERRULE }],
    });
    const results: CheckResult[] = [
      (
        await check(
          rc(),
          fedCite,
          deps,
          model(() =>
            label({ label: "negative", signal: "overruled", quote: "250 F.3d 100, is overruled", reason: leak }),
          ).model,
        )
      ).result,
    ];
    for (const r of results) {
      expect(findIdentityLeaks(r.reason)).toEqual([]);
      expect(JSON.stringify(r)).not.toMatch(/claude|anthropic|gemini|sonnet|haiku|opus/i);
    }
  });
});

describe("quoteFrom", () => {
  it("gives the source's own words, whatever the spacing, quotes and capitals of the copy", () => {
    expect(quoteFrom("The  “Doctrine” is", 'Then the "doctrine" is overruled.')).toBe('the "doctrine" is');
    expect(quoteFrom("the doctrine was", "the doctrine is")).toBeNull();
  });

  it("takes neither a scrap nor part of a word", () => {
    const text = "We hold that Smith is overruled.";
    for (const quote of ["", "overruled", "is overruled.", "mith is overruled"]) expect([quote, quoteFrom(quote, text)]).toEqual([quote, null]);
    expect(quoteFrom("Smith is overruled", text)).toBe("Smith is overruled");
  });
});
