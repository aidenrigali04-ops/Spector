import { citationStatusWord, type Answer, type ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { CLIFFORD, CLIFFORD_QUOTE, extractCases, FAKE, fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { userText, type StructuredRequest, type StructuredResult } from "../providers/types";
import { answerAsBrief, checkAnswer, checkGeneralText, type CheckEvent, NO_CLAIM_COPY, QUOTE_CHECKS_AT_ONCE, UNFINISHED_CITATION_COPY } from "./check-answer";
import { context } from "./test-support";

type SourceEvent = Extract<ChatEvent, { type: "source" }>;
type MentionEvent = Extract<ChatEvent, { type: "mention" }>;

const LEASE = "The term of this lease ends on 31 March 2027. Rent is $4,000 a month, payable in advance.";

const ANSWER: Answer = {
  bottomLine: "b",
  why: [
    { point: "The Court weighed the powers the grantor kept.", source: { kind: "case", citation: CLIFFORD, quote: CLIFFORD_QUOTE } },
    { point: "A later court applied the rule to a ten-year trust.", source: { kind: "case", citation: FAKE, quote: null } },
    { point: "The lease runs to 2027.", source: { kind: "document", quote: "The term of this lease ends on 31 March 2027." } },
  ],
  missing: [
    { flag: "Rent is due in arrears.", severity: "high", source: { kind: "document", quote: "Rent is $4,000 a month, payable in arrears." } },
    { flag: "Landlord unknown", severity: "medium", source: { kind: "fact", factId: "f1" } },
    { flag: "Nothing", severity: "low", source: { kind: "none" } },
  ],
  nextStep: "n",
  notInRecord: false,
};

async function run(a: Answer = ANSWER, deps = fixtureCheckDeps()) {
  const events: CheckEvent[] = [];
  await checkAnswer(a, context({ documents: [{ name: "lease.pdf", text: LEASE }] }), deps, (e) => events.push(e));
  const sources = events.filter((e): e is SourceEvent => e.type === "source");
  const mentions = events.filter((e): e is MentionEvent => e.type === "mention");
  return { events, sources, mentions, deps };
}

describe("answerAsBrief", () => {
  it("writes each case source as its point, its quote and its citation, and records where the citation starts", () => {
    const { text, spans } = answerAsBrief(ANSWER);
    expect(spans.map((s) => [s.item, s.index])).toEqual([
      ["why", 0],
      ["why", 1],
    ]);
    expect(text.slice(spans[0]!.start, spans[0]!.end)).toBe(
      `The Court weighed the powers the grantor kept. "${CLIFFORD_QUOTE}" ${CLIFFORD}.`,
    );
    expect(text.slice(spans[1]!.citationStart, spans[1]!.end)).toBe(`${FAKE}.`);
  });

  it("writes every text field of the answer, so a citation anywhere in it is found", () => {
    const { text, fields } = answerAsBrief(ANSWER);
    expect(fields.map((f) => [f.field, f.index])).toEqual([
      ["bottomLine", null],
      ["why", 0],
      ["why", 1],
      ["why", 2],
      ["missing", 0],
      ["missing", 1],
      ["missing", 2],
      ["nextStep", null],
    ]);
    expect(text.slice(fields[3]!.start, fields[3]!.end)).toBe("The lease runs to 2027.");
  });
});

describe("checkAnswer", () => {
  it("shows a case that doesn't exist as Not found, and keeps it", async () => {
    const { sources } = await run();
    const fake = sources.find((e) => e.item === "why" && e.index === 1)!;
    expect(citationStatusWord(fake.citation!)).toBe("Not found");
    expect(fake.quote).toBeNull();
  });

  it("verifies a real case quoted from its opinion", async () => {
    const { sources } = await run();
    const real = sources.find((e) => e.item === "why" && e.index === 0)!;
    expect(real.citation!.rawText).toContain("309 U.S. 331");
    expect(citationStatusWord(real.citation!)).toBe("Verified");
  });

  it("never gives a source the badge of a case named in its point", async () => {
    const a: Answer = {
      ...ANSWER,
      why: [
        {
          point: `As in ${CLIFFORD}, a grantor who keeps control is taxed.`,
          source: { kind: "case", citation: FAKE, quote: null },
        },
      ],
      missing: [],
    };
    const { sources, mentions } = await run(a);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.citation!.rawText).toContain("999 U.S. 999");
    expect(citationStatusWord(sources[0]!.citation!)).toBe("Not found");
    // The case named in the point is checked on its own and reported as a mention of that point.
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ field: "why", index: 0 });
    expect(mentions[0]!.citation.rawText).toContain("309 U.S. 331");
    expect(citationStatusWord(mentions[0]!.citation)).not.toBeNull();
  });

  it("checks every citation in the answer's free text and gives each a status", async () => {
    const a: Answer = {
      bottomLine: `Yes, under ${CLIFFORD}.`,
      why: [{ point: `The file notes ${FAKE} as support.`, source: { kind: "fact", factId: "f1" } }],
      missing: [{ flag: `No copy of ${FAKE} is on file.`, severity: "high", source: { kind: "none" } }],
      nextStep: `Pull ${FAKE} before relying on it.`,
      notInRecord: false,
    };
    const { sources, mentions } = await run(a);
    expect(sources).toEqual([]);
    expect(mentions.map((m) => [m.field, m.index])).toEqual([
      ["bottomLine", null],
      ["why", 0],
      ["missing", 0],
      ["nextStep", null],
    ]);
    for (const m of mentions) expect(citationStatusWord(m.citation)).not.toBeNull();
    expect(mentions.slice(1).map((m) => citationStatusWord(m.citation))).toEqual(["Not found", "Not found", "Not found"]);
    expect(mentions[3]!.text).toContain("999 U.S. 999");
  });

  it("calls a case source it can't read Unchecked, never a blank status", async () => {
    const a: Answer = {
      ...ANSWER,
      why: [{ point: "The grantor is taxed.", source: { kind: "case", citation: "the Clifford case", quote: null } }],
      missing: [],
    };
    const { sources } = await run(a);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.citation).not.toBeNull();
    expect(citationStatusWord(sources[0]!.citation!)).toBe("Unchecked");
  });

  it("calls every case source Unchecked when the citations can't be read at all", async () => {
    const deps = fixtureCheckDeps();
    deps.verify.extract = async () => {
      throw new Error("unreachable");
    };
    const { sources } = await run(ANSWER, deps);
    const cases = sources.filter((e) => e.citation !== null);
    expect(cases).toHaveLength(2);
    for (const e of cases) expect(citationStatusWord(e.citation!)).toBe("Unchecked");
  });

  it("says once that the text's citations weren't checked when the finder fails", async () => {
    const deps = fixtureCheckDeps();
    deps.verify.extract = async () => {
      throw new Error("unreachable");
    };
    const { events } = await run({ ...ANSWER, bottomLine: `Yes, under ${CLIFFORD}.` }, deps);
    expect(events.filter((e) => e.type === "text_unchecked")).toHaveLength(1);
    expect(events.at(-1)).toEqual({ type: "text_unchecked" });
    expect(events.filter((e) => e.type === "mention")).toEqual([]);
  });

  it("does not add the note when the finder worked", async () => {
    const { events } = await run();
    expect(events.some((e) => e.type === "text_unchecked")).toBe(false);
  });

  it("calls every citation Unchecked, never blank, when the check fails after finding them", async () => {
    const deps = fixtureCheckDeps();
    // A source answer that cannot even be read: the look-up throws instead of answering "unavailable". (A
    // broken cache no longer does this: it is a miss, and the check carries on.)
    const broken = async () =>
      ({
        get ok(): boolean {
          throw new Error("source answer unreadable");
        },
      }) as Response;
    deps.sources = { ...deps.sources, fetch: broken as typeof fetch };
    const { sources, mentions } = await run({ ...ANSWER, bottomLine: `Yes, under ${CLIFFORD}.`, nextStep: `Pull ${FAKE}.` }, deps);
    const cases = sources.filter((e) => e.citation !== null);
    expect(cases).toHaveLength(2);
    expect(mentions).toHaveLength(2);
    for (const c of [...cases.map((e) => e.citation!), ...mentions.map((m) => m.citation)]) {
      expect(citationStatusWord(c)).toBe("Unchecked");
      expect(c.checks.existence!.reason).toBe("Spector couldn't finish checking this citation.");
    }
  });

  it("never drops a citation found between fields: it is Unchecked against the field before it", async () => {
    const deps = fixtureCheckDeps();
    deps.verify.extract = async (text) => {
      const gap = text.indexOf("\n\n");
      return [
        ...extractCases(text),
        {
          id: "gap",
          type: "other",
          rawText: "\n",
          normalized: "",
          span: { start: gap, end: gap + 1 },
          fullSpan: { start: gap, end: gap + 1 },
          fullText: "",
          resolvesTo: null,
        },
      ];
    };
    const { mentions } = await run(ANSWER, deps);
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ field: "bottomLine", index: null });
    expect(citationStatusWord(mentions[0]!.citation)).toBe("Unchecked");
  });

  it("gives two sources with the same citation each their own result", async () => {
    const a: Answer = {
      ...ANSWER,
      why: [
        { point: "The Court weighed the powers kept.", source: { kind: "case", citation: CLIFFORD, quote: CLIFFORD_QUOTE } },
        {
          point: "The Court also said this.",
          source: { kind: "case", citation: CLIFFORD, quote: "a grantor may never be taxed on any trust income whatsoever" },
        },
      ],
      missing: [],
    };
    const { sources, mentions } = await run(a);
    expect(sources).toHaveLength(2);
    expect(sources[0]!.citation!.id).not.toBe(sources[1]!.citation!.id);
    expect(citationStatusWord(sources[0]!.citation!)).toBe("Verified");
    expect(citationStatusWord(sources[1]!.citation!)).not.toBe("Verified");
    expect(citationStatusWord(sources[1]!.citation!)).not.toBeNull();
    expect(mentions).toEqual([]);
  });

  it("checks document quotations: exact, and a misquote as a mismatch", async () => {
    const { sources, deps } = await run();
    expect(sources.find((e) => e.item === "why" && e.index === 2)).toMatchObject({ citation: null, quote: "exact" });
    expect(sources.find((e) => e.item === "missing" && e.index === 0)).toMatchObject({ citation: null, quote: "mismatch" });
    expect(deps.verify.quotes).toContain("Rent is $4,000 a month, payable in arrears.");
  });

  it("says when a quotation matched only with alterations", async () => {
    const deps = fixtureCheckDeps();
    deps.verify.matchQuote = async () => ({
      status: "exact_with_alterations",
      similarity: 1,
      page: null,
      endPage: null,
      matchedText: null,
      diff: null,
    });
    const { sources } = await run({ ...ANSWER, why: ANSWER.why.slice(2), missing: [] }, deps);
    expect(sources).toEqual([{ type: "source", item: "why", index: 0, citation: null, quote: "exact_with_alterations" }]);
  });

  it("emits nothing for facts, checks, help and no source, and emits in answer order", async () => {
    const { sources } = await run();
    expect(sources.map((e) => `${e.item}${e.index}`)).toEqual(["why0", "why1", "why2", "missing0"]);
  });

  it("makes no model call for an answer with no citation", async () => {
    const deps = fixtureCheckDeps();
    const { events } = await run({ ...ANSWER, why: ANSWER.why.slice(2), missing: [] }, deps);
    expect((deps.model as unknown as { calls: number }).calls).toBe(0);
    expect(events).toEqual([{ type: "source", item: "why", index: 0, citation: null, quote: "exact" }]);
  });

  it("says a quotation couldn't be checked (null) when the verify service is down", async () => {
    const deps = fixtureCheckDeps();
    deps.verify.matchQuote = async () => {
      throw new Error("unreachable");
    };
    const { events } = await run({ ...ANSWER, why: ANSWER.why.slice(2), missing: [] }, deps);
    expect(events).toEqual([{ type: "source", item: "why", index: 0, citation: null, quote: null }]);
  });

  it("stops checking once the signal is aborted", async () => {
    const deps = fixtureCheckDeps();
    const controller = new AbortController();
    controller.abort();
    const events: CheckEvent[] = [];
    await checkAnswer(ANSWER, context({ documents: [{ name: "lease.pdf", text: LEASE }] }), deps, (e) => events.push(e), controller.signal);
    expect(events).toEqual([]);
    expect(deps.verify.extracted).toHaveLength(0);
    expect((deps.model as unknown as { calls: number }).calls).toBe(0);
  });
});

describe("document quotations are checked in parallel (brain phase 2)", () => {
  it("asks for every quotation at once, and still emits each in answer order", async () => {
    const quotes = ["The term of this lease ends on 31 March 2027.", "Rent is $4,000 a month, payable in advance.", "The term of this lease ends on 31 March 2027."];
    const a: Answer = {
      ...ANSWER,
      why: quotes.map((quote, i) => ({ point: `p${i}`, source: { kind: "document" as const, quote } })),
      missing: [],
    };
    const deps = fixtureCheckDeps();
    const matchQuote = deps.verify.matchQuote.bind(deps.verify);
    let inFlight = 0;
    let most = 0;
    let call = 0;
    deps.verify.matchQuote = async (...args: Parameters<typeof matchQuote>) => {
      const delay = [40, 5, 20][call++] ?? 0;
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, delay));
      inFlight -= 1;
      return matchQuote(...args);
    };
    const { sources } = await run(a, deps);
    expect(most).toBe(3);
    expect(sources.map((s) => [s.item, s.index, s.quote])).toEqual([
      ["why", 0, "exact"],
      ["why", 1, "exact"],
      ["why", 2, "exact"],
    ]);
  });

  it("never has more than QUOTE_CHECKS_AT_ONCE quotations out at a time", async () => {
    const quotes = Array.from({ length: 7 }, (_, i) => (i % 2 ? "Rent is $4,000 a month, payable in advance." : "The term of this lease ends on 31 March 2027."));
    const a: Answer = { ...ANSWER, why: quotes.map((quote, i) => ({ point: `p${i}`, source: { kind: "document" as const, quote } })), missing: [] };
    const deps = fixtureCheckDeps();
    const matchQuote = deps.verify.matchQuote.bind(deps.verify);
    let inFlight = 0;
    let most = 0;
    deps.verify.matchQuote = async (...args: Parameters<typeof matchQuote>) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      return matchQuote(...args);
    };
    const { sources } = await run(a, deps);
    expect(QUOTE_CHECKS_AT_ONCE).toBe(4);
    expect(most).toBe(QUOTE_CHECKS_AT_ONCE);
    expect(sources.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe("an answer's check ends at its deadline (the 2026-12-08 stall)", () => {
  it("emits what was finished once the deadline is reached, the unfinished citation Unchecked, even while a call never answers", async () => {
    const deps = fixtureCheckDeps();
    const deadline = new AbortController();
    const base = deps.model;
    // The auditor's call is sent, then never answers (it ignores its signal); the deadline is reached meanwhile.
    deps.model = {
      generate: <T,>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        if (req.binding !== FIXED_ROLES.auditor) return base.generate(req);
        deadline.abort();
        return new Promise<never>(() => {});
      },
    };
    const text = `A grantor who keeps control of a short-term trust is taxed on its income. ${CLIFFORD}.`;
    const events: CheckEvent[] = [];
    await checkGeneralText(text, extractCases(text), deps, (e) => events.push(e), undefined, deadline.signal);
    expect(events).toHaveLength(1);
    const mention = events[0] as Extract<CheckEvent, { type: "mention" }>;
    expect(mention.citation.badge).toBe("out_of_coverage");
    expect(mention.citation.checks.existence).toMatchObject({ reason: UNFINISHED_CITATION_COPY });
  });
});

describe("an answer's mentions (the 2026-12-08 marks)", () => {
  /**
   * The cite-check models, except the support reviewers find no support for a proposition that neither states
   * the grantor rule nor quotes the opinion: a lead-in like "The two cases are" (what a bottom line naming its
   * cases reads as).
   */
  function strictDeps() {
    const deps = fixtureCheckDeps();
    const base = deps.model;
    const audits: string[] = [];
    /** The citations the reviewers were asked about, by id. */
    const audited = new Set<string>();
    deps.model = {
      generate: <T,>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        if (req.binding !== FIXED_ROLES.auditor && req.binding !== FIXED_ROLES.tiebreaker) return base.generate(req);
        const proposition = /<proposition>([\s\S]*?)<\/proposition>/.exec(userText(req.user))?.[1] ?? "";
        if (req.binding === FIXED_ROLES.auditor) audits.push(proposition);
        audited.add(/<citation claim_id="([^"]*)">/.exec(userText(req.user))?.[1] ?? "");
        if (/grantor|There were/.test(proposition)) return base.generate(req);
        const data = { claimId: "x", verdict: "unsupported", supportingQuote: "", reason: "Fixture verdict: nothing is claimed." };
        return Promise.resolve({ data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false });
      },
    };
    return { deps, audits, audited };
  }

  // The production answer's shape: the bottom line names the cases, each reason's point opens with its case,
  // and each reason's source is that case.
  const NAMED: Answer = {
    bottomLine: `The two cases are ${CLIFFORD}, which taxed the grantor, and ${FAKE}, which applied it.`,
    why: [
      { point: `${CLIFFORD} held that a grantor who keeps control of a short-term trust is taxed on its income.`, source: { kind: "case", citation: CLIFFORD, quote: CLIFFORD_QUOTE } },
      { point: `${FAKE} applied the grantor rule to a ten-year trust.`, source: { kind: "case", citation: FAKE, quote: null } },
    ],
    missing: [],
    nextStep: `Pull ${CLIFFORD} before relying on it.`,
    notInRecord: false,
  };

  it("reviews each mention for its own claim, never the bare fragment before it (the 2026-12-08 marks)", async () => {
    const { deps, audits } = strictDeps();
    const { sources, mentions } = await run(NAMED, deps);
    const card = sources.find((s) => s.item === "why" && s.index === 0)!.citation!;
    expect(citationStatusWord(card)).toBe("Verified");
    // Production: "The two cases are" went to the reviewers and read Mismatch beside a Verified source.
    expect(audits).toContain("The two cases are Helvering v. Clifford, which taxed the grantor");
    expect(audits).not.toContain("The two cases are");
    const named = mentions.filter((m) => m.text.includes("309 U.S. 331"));
    expect(named.map((m) => [m.field, m.index])).toEqual([
      ["bottomLine", null],
      ["why", 0],
      ["nextStep", null],
    ]);
    expect(citationStatusWord(named[0]!.citation)).not.toBe("Mismatch");
    expect(named[0]!.citation.proposition).toBe("The two cases are Helvering v. Clifford, which taxed the grantor");
    const fake = mentions.filter((m) => m.text.includes("999 U.S. 999"));
    expect(fake.length).toBeGreaterThan(0);
    for (const m of fake) expect(citationStatusWord(m.citation)).toBe("Not found");
  });

  it("checks a mention's own pin cite", async () => {
    const { deps } = strictDeps();
    const pinned = CLIFFORD.replace("309 U.S. 331", "309 U.S. 331, 336");
    const a: Answer = { ...NAMED, bottomLine: `See ${pinned}.`, nextStep: "n" };
    const { sources, mentions } = await run(a, deps);
    const card = sources.find((s) => s.item === "why" && s.index === 0)!.citation!;
    const m = mentions.find((x) => x.field === "bottomLine")!;
    expect(m.citation.checks.proposition_support).toMatchObject({ reason: NO_CLAIM_COPY });
    expect(m.citation.checks.existence).toEqual(card.checks.existence);
    expect(m.citation.checks.pin_cite?.reason).not.toBe(card.checks.pin_cite?.reason);
  });

  // Review rounds 1-3: a mention's own name, year, court, quote, pin cite and support are always its own, so a
  // red or unchecked result is never hidden behind its source's green.
  const bottom = (bottomLine: string): Answer => ({ ...NAMED, bottomLine, nextStep: "n" });
  const bottomMention = (mentions: MentionEvent[]) => mentions.find((x) => x.field === "bottomLine")!;

  it("never shows a fabricated name on a real cite with its source's green", async () => {
    const { deps } = strictDeps();
    const { mentions } = await run(bottom(`See Smith v. Jones, 309 U.S. 331 (1940).`), deps);
    const m = bottomMention(mentions);
    expect(m.citation.checks.metadata?.outcome).toBe("fail");
    expect(citationStatusWord(m.citation)).toBe("Mismatch");
  });

  it("never shows a wrong year on a real cite with its source's green", async () => {
    const { deps } = strictDeps();
    const { mentions } = await run(bottom(`See ${CLIFFORD.replace("(1940)", "(1950)")}.`), deps);
    const m = bottomMention(mentions);
    expect(m.citation.checks.metadata?.outcome).toBe("fail");
    expect(citationStatusWord(m.citation)).toBe("Mismatch");
  });

  it("never shows a wrong court on a real cite with its source's green", async () => {
    const { deps } = strictDeps();
    const { mentions } = await run(bottom(`See ${CLIFFORD.replace("(1940)", "(2d Cir. 1940)")}.`), deps);
    const m = bottomMention(mentions);
    expect(m.citation.checks.metadata?.outcome).toBe("fail");
    expect(citationStatusWord(m.citation)).not.toBe("Verified");
  });

  it("checks a mention's own quotation, never taking its source's", async () => {
    const { deps } = strictDeps();
    const { sources, mentions } = await run(
      bottom(`The Court held that "a grantor may never be taxed on any trust income whatsoever" in ${CLIFFORD}.`),
      deps,
    );
    const card = sources.find((s) => s.item === "why" && s.index === 0)!.citation!;
    const m = bottomMention(mentions);
    expect(m.citation.checks.quote_fidelity?.outcome).not.toBe(card.checks.quote_fidelity?.outcome);
    expect(m.citation.checks.quote_fidelity?.outcome).not.toBe("pass");
    expect(citationStatusWord(m.citation)).not.toBe("Verified");
  });

  it("sends no pinned mention's bare lead-in to the reviewers", async () => {
    const { deps, audits } = strictDeps();
    const pinned = CLIFFORD.replace("309 U.S. 331", "309 U.S. 331, 336");
    await run(bottom(`The two cases are ${pinned}.`), deps);
    expect(audits.length).toBeGreaterThan(0);
    expect(audits.filter((a) => a.startsWith("The two cases are"))).toEqual([]);
  });

  it("shows a mention Unchecked, never its source's green, when the check's deadline is reached", async () => {
    const { deps } = strictDeps();
    const deadline = new AbortController();
    const base = deps.model;
    // The source's review is sent, then never answers; the deadline is reached meanwhile.
    deps.model = {
      generate: <T,>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        if (req.binding !== FIXED_ROLES.auditor) return base.generate(req);
        deadline.abort();
        return new Promise<never>(() => {});
      },
    };
    const events: CheckEvent[] = [];
    await checkAnswer(NAMED, context({ documents: [] }), deps, (e) => events.push(e), undefined, deadline.signal);
    const named = events.filter((e): e is MentionEvent => e.type === "mention" && e.text.includes("309 U.S. 331"));
    expect(named.length).toBeGreaterThan(0);
    for (const m of named) expect(citationStatusWord(m.citation)).toBe("Unchecked");
  });

  // A claim a mention makes itself is reviewed for that mention, never shown with its source's green; and the
  // reviews start together, ahead of the mentions that need none.
  it("reviews a mention that makes its own claim, never showing its source's green", async () => {
    const { deps, audits } = strictDeps();
    const { mentions } = await run(bottom(`Courts must accept legal conclusions as true, as held in ${CLIFFORD}.`), deps);
    const m = bottomMention(mentions);
    expect(citationStatusWord(m.citation)).not.toBe("Verified");
    expect(audits.some((a) => a.includes("legal conclusions"))).toBe(true);
  });

  it("never shows a claim written after a mention with its source's green", async () => {
    const { deps } = strictDeps();
    const { mentions } = await run(bottom(`${CLIFFORD} held that courts must accept legal conclusions as true.`), deps);
    expect(citationStatusWord(bottomMention(mentions).citation)).not.toBe("Verified");
  });

  it("starts every review together, ahead of the mentions that need none", async () => {
    const { deps } = strictDeps();
    const base = deps.model;
    let inFlight = 0;
    let most = 0;
    const started: (() => void)[] = [];
    deps.model = {
      generate: async <T,>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        if (req.binding !== FIXED_ROLES.auditor) return base.generate(req);
        inFlight += 1;
        most = Math.max(most, inFlight);
        // Each review waits until a second one has started, or 200 ms: run one after the other, most stays 1.
        await new Promise<void>((resolve) => {
          started.push(resolve);
          if (started.length >= 2) for (const r of started) r();
          setTimeout(resolve, 200);
        });
        inFlight -= 1;
        return base.generate(req);
      },
    };
    const a: Answer = {
      bottomLine: `The cases are ${CLIFFORD}, ${CLIFFORD} and ${CLIFFORD}.`,
      why: [
        { point: "The Court weighed the powers the grantor kept.", source: { kind: "case", citation: CLIFFORD, quote: CLIFFORD_QUOTE } },
        { point: "The grantor was taxed.", source: { kind: "case", citation: CLIFFORD, quote: CLIFFORD_QUOTE } },
      ],
      missing: [],
      nextStep: "n",
      notInRecord: false,
    };
    const { sources } = await run(a, deps);
    expect(sources).toHaveLength(2);
    expect(most).toBe(2);
  });

  // Round 3: no sharing. A mention's support is its own review, or, for a bare lead-in naming the case and
  // nothing more, a neutral "no claim to check": never green, never Mismatch, never another citation's verdict.
  it("never shows a false claim after a bare lead-in as Verified", async () => {
    const { deps } = strictDeps();
    const { mentions } = await run(bottom(`The two cases are ${CLIFFORD}, which held that trusts are never taxed.`), deps);
    expect(citationStatusWord(bottomMention(mentions).citation)).not.toBe("Verified");
  });

  it("reviews a claim written after a mention, whatever its verb", async () => {
    const { deps, audits } = strictDeps();
    const { mentions } = await run(bottom(`${CLIFFORD} eliminated the income tax on short trusts.`), deps);
    expect(audits.some((a) => a.includes("eliminated the income tax"))).toBe(true);
    expect(citationStatusWord(bottomMention(mentions).citation)).not.toBe("Verified");
  });

  it("shows a bare lead-in's support as no claim to check: neutral, never green, never Mismatch", async () => {
    const { deps, audits } = strictDeps();
    const { mentions } = await run(bottom(`The leading case is ${CLIFFORD}.`), deps);
    const m = bottomMention(mentions);
    expect(m.citation.checks.proposition_support).toEqual({ outcome: "out_of_coverage", reason: NO_CLAIM_COPY });
    expect(citationStatusWord(m.citation)).toBe("Unchecked");
    expect(audits.every((a) => !a.startsWith("The leading case is"))).toBe(true);
  });

  it("never shows a mention a support verdict it didn't get itself", async () => {
    const { deps, audited } = strictDeps();
    const { mentions } = await run(NAMED, deps);
    expect(mentions.length).toBeGreaterThan(0);
    for (const m of mentions) {
      const support = m.citation.checks.proposition_support!;
      const own = audited.has(m.citation.id) || support.reason === NO_CLAIM_COPY || support.outcome === "out_of_coverage";
      expect(own, `${m.text}: ${support.reason}`).toBe(true);
    }
  });

  it("emits nothing for a mention once the reader leaves", async () => {
    const { deps } = strictDeps();
    const stop = new AbortController();
    const base = deps.model;
    deps.model = {
      generate: <T,>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        if (req.binding === FIXED_ROLES.auditor) stop.abort();
        return base.generate(req);
      },
    };
    const events: CheckEvent[] = [];
    await checkAnswer(NAMED, context({ documents: [] }), deps, (e) => events.push(e), stop.signal);
    expect(events.filter((e) => e.type === "mention")).toEqual([]);
  });
});

describe("a general answer's mentions (round 3: no sharing)", () => {
  it("reviews a mention's own claim, and shows one that only names its case as no claim to check", async () => {
    const deps = fixtureCheckDeps();
    const text = `A grantor who keeps control of a short-term trust is taxed on its income, as in ${CLIFFORD}. The leading case is ${CLIFFORD}.`;
    const audits: string[] = [];
    const base = deps.model;
    deps.model = {
      generate: <T,>(req: StructuredRequest<T>): Promise<StructuredResult<T>> => {
        if (req.binding === FIXED_ROLES.auditor) audits.push(userText(req.user));
        return base.generate(req);
      },
    };
    const events: CheckEvent[] = [];
    await checkGeneralText(text, extractCases(text), deps, (e) => events.push(e));
    const mentions = events as Extract<CheckEvent, { type: "mention" }>[];
    expect(mentions).toHaveLength(2);
    expect(mentions[0]!.citation.checks.proposition_support?.reason).not.toBe(NO_CLAIM_COPY);
    expect(mentions[1]!.citation.checks.proposition_support).toMatchObject({ outcome: "out_of_coverage", reason: NO_CLAIM_COPY });
    expect(citationStatusWord(mentions[1]!.citation)).toBe("Unchecked");
    expect(audits).toHaveLength(1);
  });
});
