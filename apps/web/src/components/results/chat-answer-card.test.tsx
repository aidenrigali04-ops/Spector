// @vitest-environment jsdom
import {
  GENERAL_ANSWER_LABEL,
  GENERAL_STOPPED_COPY,
  NOT_A_CITATOR,
  NOT_IN_RECORD_COPY,
  TEXT_NOT_CHECKED_COPY,
  type Answer,
  type ChatAnswer,
  type CitationView,
  type RecordScope,
} from "@spector/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import { TooltipProvider } from "@/components/ui";
import { sourceKey, type Mention, type SourceState } from "@/lib/chat-turns";
import type { PagesNow } from "@/lib/defense-report";
import { ANSWERING_COPY, ChatAnswerCard, RecordPagesProvider, supportBadge } from "./chat-answer-card";
import { decideEvidence, decideSupport } from "@spector/core";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const CLIFFORD = "Helvering v. Clifford, 309 U.S. 331 (1940)";
const FAKE = "Smith v. Jones, 999 U.S. 999 (2031)";

const ANSWER: Answer = {
  bottomLine: `Yes. ${CLIFFORD} says so.`,
  why: [
    { point: "The rule.", source: { kind: "case", citation: CLIFFORD, quote: null } },
    { point: "A later case.", source: { kind: "case", citation: FAKE, quote: null } },
    {
      point: "The lease term.",
      source: { kind: "document", quote: "The term of this lease ends on 31 March 2027." },
    },
  ],
  missing: [
    { flag: "Flag one.", severity: "high", source: { kind: "none" } },
    { flag: "Flag two.", severity: "medium", source: { kind: "none" } },
    { flag: "Flag three.", severity: "low", source: { kind: "none" } },
    { flag: "Flag four.", severity: "low", source: { kind: "none" } },
  ],
  nextStep: "Attach the trust instrument.",
  notInRecord: false,
};

const view = (id: string, rawText: string, badge: CitationView["badge"]): CitationView => ({
  id,
  rawText,
  checks: {},
  badge,
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function Frame({ children }: { children: ReactNode }) {
  const preview = usePreviewState("sources", null);
  return (
    <PreviewContext.Provider value={preview}>
      <TooltipProvider>{children}</TooltipProvider>
    </PreviewContext.Provider>
  );
}

function render(props: {
  answer?: ChatAnswer;
  sources?: Record<string, SourceState>;
  final?: boolean;
  mentions?: Mention[];
  textUnchecked?: boolean;
  interrupted?: boolean;
  onOpenQuote?: (quote: string) => void;
  recordScope?: RecordScope | null;
}) {
  if (!root) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() =>
    root!.render(
      <Frame>
        <ChatAnswerCard
          answer={props.answer ?? ANSWER}
          sources={props.sources ?? {}}
          final={props.final ?? false}
          mentions={props.mentions}
          textUnchecked={props.textUnchecked}
          interrupted={props.interrupted}
          onOpenQuote={props.onOpenQuote}
          recordScope={props.recordScope ?? null}
        />
      </Frame>,
    ),
  );
  return document.body;
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>("[data-testid=why] > li"));

describe("ChatAnswerCard", () => {
  it("renders the parts in the fixed order: bottom line, Why, What you might be missing, Next step", () => {
    const body = render({});
    const order = Array.from(body.querySelectorAll("[data-testid=bottom-line], h3")).map(
      (el) => el.textContent,
    );
    expect(order).toEqual([ANSWER.bottomLine, "Why", "What you might be missing", "Next step"]);
    expect(body.querySelector("[data-testid=bottom-line]")!.className).toContain("text-lg");
  });

  it("is frameless: plain text on the page, with quiet caption labels", () => {
    const body = render({
      final: true,
      sources: { [sourceKey("why", 0)]: { citation: null, quote: "exact" } },
    });
    const region = body.querySelector<HTMLElement>("[role=region][aria-label=Answer]")!;
    expect(region.className).not.toMatch(/\bborder\b|bg-card|rounded/);
    for (const h of body.querySelectorAll("h3"))
      expect(h.className).toMatch(/text-xs.*font-medium.*text-muted/);
    expect(body.querySelector("[data-testid=answer-foot]")!.className).toContain("text-xs");
  });

  it("shows every case and quote as Checking until its event arrives, never a status guess", () => {
    render({});
    expect(rows().map((r) => r.querySelector("[data-testid=source-status]")?.textContent)).toEqual([
      "Checking",
      "Checking",
      "Checking",
    ]);
    expect(document.body.textContent).not.toMatch(/Verified|Not found/);
    expect(document.body.textContent).toContain("Checking 3 sources");
  });

  it("turns a source from Checking to its status when its event arrives", () => {
    render({});
    render({
      sources: {
        [sourceKey("why", 0)]: { citation: view("m/c0", "309 U.S. 331", "verified"), quote: null },
      },
    });
    expect(rows()[0]!.querySelector("[data-testid=source-status]")!.textContent).toBe("Verified");
    expect(rows()[1]!.querySelector("[data-testid=source-status]")!.textContent).toBe("Checking");
  });

  it("shows a fabricated case as Not found with its icon and word", () => {
    const fake = {
      ...view("m/c1", "999 U.S. 999", "unverified"),
      checks: { existence: { outcome: "fail" as const, reason: "No such case." } },
    };
    render({ sources: { [sourceKey("why", 1)]: { citation: fake, quote: null } } });
    const status = rows()[1]!.querySelector("[data-testid=source-status]")!;
    expect(status.textContent).toBe("Not found");
    expect(status.querySelector("svg")).not.toBeNull();
  });

  it("says how a document quote compared", () => {
    const cases: [SourceState["quote"], string, string][] = [
      ["exact", "Quote matches", "Verified"],
      ["exact_with_alterations", "Quote matches, with marked changes", "Verified"],
      ["mismatch", "Quote doesn't match the document", "Mismatch"],
      ["not_found", "Quote not found in the document", "Not found"],
      [null, "Quote couldn't be checked", "Unchecked"],
    ];
    for (const [quote, line, word] of cases) {
      render({ sources: { [sourceKey("why", 2)]: { citation: null, quote } } });
      const row = rows()[2]!;
      expect(row.textContent).toContain("From the document");
      expect(row.textContent).toContain(line);
      expect(row.querySelector("[data-testid=source-status]")!.textContent).toBe(word);
    }
  });

  it("shows Not from the record muted, and the fact sheet and filed check sources by name", () => {
    render({
      answer: {
        ...ANSWER,
        why: [
          { point: "A.", source: { kind: "none" } },
          { point: "B.", source: { kind: "fact", factId: "f1" } },
          { point: "C.", source: { kind: "check", runRef: "r1" } },
        ],
      },
    });
    expect(rows().map((r) => r.querySelector("[data-testid=source-line]")!.textContent)).toEqual([
      NOT_IN_RECORD_COPY,
      "From the fact sheet",
      "From a filed check",
    ]);
  });

  it("gives a record quote the support review's status, with its reason when it isn't a pass", () => {
    const span = { matterId: "m1", fileId: "f1", fileName: "ER notes.pdf", page: 4, start: 10, end: 52, quality: "ok" as const, revision: 1 };
    const answer: ChatAnswer = {
      ...ANSWER,
      why: [{ point: "Seen the same day.", source: { kind: "record", recordRef: "r1", quote: "seen in the emergency department", span } }],
    };
    const status = () => rows()[0]!.querySelector("[data-testid=source-status]")!.textContent;
    const support = (outcome: "pass" | "warn" | "fail", reason: string) => ({
      [sourceKey("why", 0)]: { citation: null, quote: null, support: { kind: "proposition_support" as const, outcome, performedBy: "auditor_model" as const, reason } },
    });
    render({ answer });
    expect(status()).toBe("Checking");
    render({ answer, sources: support("pass", "Confirmed.") });
    expect(status()).toBe("Verified");
    expect(rows()[0]!.textContent).not.toContain("Confirmed.");
    render({ answer, sources: support("fail", "The passage is about a different visit."), final: true });
    expect(status()).toBe("Mismatch");
    expect(rows()[0]!.textContent).toContain("The passage is about a different visit.");
    render({ answer, sources: { [sourceKey("why", 0)]: { citation: null, quote: null, support: null } }, final: true });
    expect(status()).toBe("Needs review");
  });

  it("never shows Verified for a quote on a doubtful page, until a member compares it with the image (D, Slice 3)", () => {
    const span = { matterId: "m1", fileId: "f1", fileName: "ER notes.pdf", page: 4, start: 10, end: 52, quality: "low_confidence" as const, revision: 1 };
    const quoted = (s: Record<string, unknown>): ChatAnswer => ({
      ...ANSWER,
      why: [{ point: "Seen the same day.", source: { kind: "record", recordRef: "r1", quote: "seen in the emergency department", span: s as never } }],
    });
    const passed = { [sourceKey("why", 0)]: { citation: null, quote: null, support: { kind: "proposition_support" as const, outcome: "pass" as const, performedBy: "auditor_model" as const, reason: "Confirmed." } } };
    const status = () => rows()[0]!.querySelector("[data-testid=source-status]")!.textContent;
    const shown = (answer: ChatAnswer, pages?: PagesNow) => {
      render({}); // makes the root
      act(() =>
        root!.render(
          <RecordPagesProvider value={pages}>
            <Frame>
              <ChatAnswerCard answer={answer} sources={passed} final />
            </Frame>
          </RecordPagesProvider>,
        ),
      );
      return { status: status(), text: rows()[0]!.textContent! };
    };
    // The reviewer said "supports": the page's doubt still caps it.
    expect(shown(quoted(span))).toMatchObject({ status: "Needs review", text: expect.stringContaining("hard to read") });
    // An older answer that never recorded the reading.
    const { quality: _q, revision: _r, ...old } = span;
    expect(shown(quoted(old))).toMatchObject({ status: "Needs review", text: expect.stringContaining("Nothing shows how well this page was read") });
    // A member's comparison of this reading, covering the quote, lifts it.
    const page = (over: Record<string, unknown>) => ({ "f1:4": { quality: "low_confidence", revision: 1, comparisons: [], ...over } }) as PagesNow;
    expect(shown(quoted(span), page({ comparisons: [{ start: 0, end: 60, outcome: "matches" }] })).status).toBe("Verified");
    expect(shown(quoted(span), page({ comparisons: [{ start: 0, end: 60, outcome: "differs" }] }))).toMatchObject({ status: "Needs review", text: expect.stringContaining("found the text differs") });
    // The page was corrected after the answer.
    expect(shown(quoted(span), page({ revision: 2 }))).toMatchObject({ status: "Needs review", text: expect.stringContaining("corrected after this answer") });
    // The number printed on the page goes with it, and an answer from before it was known gets it too.
    const label = () => rows()[0]!.querySelector("a")!.textContent;
    shown(quoted({ ...span, quality: "ok", printedPage: "12" }));
    expect(label()).toContain("ER notes.pdf, p. 4 (printed p. 12)");
    shown(quoted({ ...span, quality: "ok" }), page({ quality: "ok", printedPage: "SMITH 000123" }));
    expect(label()).toContain("ER notes.pdf, p. 4 (printed SMITH 000123)");
    shown(quoted({ ...span, quality: "ok" }), page({ quality: "ok" }));
    expect(label()).not.toContain("printed");
    // The link names the reading its offsets are in.
    expect(rows()[0]!.querySelector("a")!.getAttribute("href")).toBe("/matters/m1/records/f1?p=4&s=10-52&r=1#passage");
  });

  it("shows three flags and the rest under More (1)", () => {
    render({});
    const flags = document.querySelectorAll("[data-testid=missing] > li");
    expect(flags).toHaveLength(3);
    const more = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.startsWith("More"),
    )!;
    expect(more.textContent).toBe("More (1)");
    act(() => more.click());
    expect(document.querySelectorAll("[data-testid=missing] > li")).toHaveLength(4);
  });

  it("marks a mention in place with its status, and only once its event arrives", () => {
    render({});
    expect(document.querySelector("[data-testid=bottom-line] [data-citation-chip]")).toBeNull();
    render({
      mentions: [
        {
          field: "bottomLine",
          index: null,
          text: CLIFFORD,
          citation: view("m/c9", CLIFFORD, "verified"),
        },
      ],
    });
    const chip = document.querySelector("[data-testid=bottom-line] [data-citation-chip]")!;
    expect(chip.textContent).toBe(CLIFFORD);
    expect(chip.getAttribute("aria-label")).toMatch(/: Verified\./);
    expect(document.querySelector("[data-testid=bottom-line]")!.textContent).toBe(
      ANSWER.bottomLine,
    );
  });

  it("says once when the answer's text couldn't be checked", () => {
    render({ final: true, textUnchecked: true });
    expect(document.body.textContent!.split(TEXT_NOT_CHECKED_COPY)).toHaveLength(2);
  });

  it("when over: counts the checked sources, shows the citator line, and reads Not finished for a source that never got a result", () => {
    render({
      final: true,
      sources: {
        [sourceKey("why", 0)]: { citation: view("m/c0", "309 U.S. 331", "verified"), quote: null },
      },
    });
    expect(document.body.textContent).toContain("1 source checked");
    expect(document.body.textContent).toContain(NOT_A_CITATOR);
    expect(rows()[1]!.querySelector("[data-testid=source-status]")!.textContent).toBe(
      "Not finished",
    );
  });

  it("an off-topic answer is its bottom line alone, with no empty sections", () => {
    render({
      final: true,
      answer: {
        bottomLine: "Outside that.",
        why: [],
        missing: [],
        nextStep: "",
        notInRecord: false,
      },
    });
    expect(document.querySelectorAll("h3")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("sources checked");
    expect(document.body.textContent).not.toContain(NOT_A_CITATOR);
  });

  it("an answer stored before its checks finished says Not finished on the answer itself, even with no source rows", () => {
    render({
      final: true,
      interrupted: true,
      answer: { bottomLine: "Short.", why: [], missing: [], nextStep: "", notInRecord: false },
    });
    const note = document.querySelector("[data-testid=answer-unfinished]")!;
    expect(note.textContent).toContain("Not finished");
  });

  it("shows at most three reasons under Why, whatever arrives", () => {
    const four = [1, 2, 3, 4].map((n) => ({
      point: `Reason ${n}.`,
      source: { kind: "none" as const },
    }));
    render({ final: true, answer: { ...ANSWER, why: four } });
    expect(rows()).toHaveLength(3);
    expect(document.body.textContent).not.toContain("Reason 4.");
  });

  it("a quote row opens the document at the quoted passage", () => {
    const opened: string[] = [];
    render({ onOpenQuote: (q) => opened.push(q) });
    const open = [...rows()[2]!.querySelectorAll("button")].find(
      (b) => b.textContent === "From the document",
    )!;
    act(() => open.click());
    expect(opened).toEqual(["The term of this lease ends on 31 March 2027."]);
  });
});

describe("ChatAnswerCard: a general answer (chat phase 1)", () => {
  const general = {
    kind: "general" as const,
    text: `Read ${CLIFFORD} first.`,
    general: true,
    citations: [CLIFFORD],
    quotes: [],
  };

  it("shows the label above the text, and no fixed-order parts", () => {
    render({ answer: general });
    expect(document.querySelector('[data-testid="general-label"]')!.textContent).toBe(
      GENERAL_ANSWER_LABEL,
    );
    expect(document.querySelector('[data-testid="general-text"]')!.textContent).toBe(general.text);
    expect(document.querySelector('[data-testid="bottom-line"]')).toBeNull();
    expect(document.querySelector('[data-testid="answer-foot"]')!.textContent).toContain(
      "Checking 1 citation",
    );
  });

  it("marks each citation in the text with its status once its check arrives", () => {
    render({
      answer: general,
      final: true,
      mentions: [
        {
          field: "text",
          index: null,
          text: CLIFFORD,
          citation: view("m/c0", CLIFFORD, "verified"),
        },
      ],
    });
    const chip = document.querySelector('[data-testid="general-text"] [data-citation-chip]')!;
    expect(chip.getAttribute("aria-label")).toMatch(/: Verified\./);
    expect(document.querySelector('[data-testid="answer-foot"]')!.textContent).toContain(
      NOT_A_CITATOR,
    );
  });

  it("stopped before it finished: the text stays under the label, marked unchecked; no citation reads as checked", () => {
    const partial = { ...general, text: `Read ${CLIFFORD} and`, citations: [] };
    render({ answer: partial, final: true, interrupted: true, textUnchecked: true });
    expect(document.querySelector('[data-testid="general-label"]')!.textContent).toBe(
      GENERAL_ANSWER_LABEL,
    );
    expect(document.querySelector('[data-testid="general-text"]')!.textContent).toBe(partial.text);
    expect(document.querySelector('[data-testid="answer-unfinished"]')!.textContent).toContain(
      GENERAL_STOPPED_COPY,
    );
    expect(document.querySelector("[data-citation-chip]")).toBeNull();
    expect(document.querySelector('[data-testid="answer-foot"]')).toBeNull();
  });

  it("a text written from documents says which, while it's written and after; one written from none is a general answer", () => {
    const label = () => document.querySelector('[data-testid="general-label"]')!.textContent;
    render({ answer: { ...general, writtenFrom: ["Lease amendment"] } });
    expect(label()).toBe("Written from Lease amendment, not checked against it");
    render({ answer: { ...general, writtenFrom: ["Lease amendment", "Demand letter"] }, final: true });
    expect(label()).toBe("Written from Lease amendment and Demand letter, not checked against them");
    render({ answer: { ...general, writtenFrom: [] }, final: true });
    expect(label()).toBe(GENERAL_ANSWER_LABEL);
  });

  it("the label shows whatever the answer's flag says", () => {
    render({ answer: { ...general, general: false } });
    expect(document.querySelector('[data-testid="general-label"]')!.textContent).toBe(
      GENERAL_ANSWER_LABEL,
    );
  });
});

describe("the working mark", () => {
  const turning = () => document.querySelectorAll('[data-working-mark="moving"].spector-working');
  const general = {
    kind: "general" as const,
    text: "Streaming so far",
    general: true,
    citations: [],
    quotes: [],
  };

  it("turns while the answer streams, beside the words that say so", () => {
    render({ answer: general, final: false });
    expect(turning()).toHaveLength(1);
    const line = document.querySelector('[data-testid="answer-working"]')!;
    expect(line.textContent).toBe(ANSWERING_COPY);
    // Decorative: the words are the accessible name.
    expect(line.querySelector("[data-working-mark]")!.getAttribute("aria-hidden")).toBe("true");
    expect(line.querySelector("[data-spector-mark]")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("turns while the sources are checked, and names the check", () => {
    render({ final: false });
    expect(turning()).toHaveLength(1);
    expect(document.querySelector('[data-testid="answer-working"]')!.textContent).toBe(
      "Checking 3 sources",
    );
  });

  it("stops the moment the answer is final", () => {
    render({ answer: general, final: false });
    expect(turning()).toHaveLength(1);
    render({ answer: general, final: true });
    expect(document.querySelector("[data-working-mark]")).toBeNull();
    expect(document.querySelector('[data-testid="answer-working"]')).toBeNull();
  });

  it("stops when the answer fails or is cut off", () => {
    render({ answer: general, final: false });
    expect(turning()).toHaveLength(1);
    // An error mid-stream marks the answer final and interrupted (chat-turns).
    render({ answer: general, final: true, interrupted: true, textUnchecked: true });
    expect(document.querySelector("[data-working-mark]")).toBeNull();
    render({ final: false, interrupted: true });
    expect(document.querySelector("[data-working-mark]")).toBeNull();
  });
});

describe("the working mark's motion (globals.css)", () => {
  const css = readFileSync(resolve(process.cwd(), "src/app/(paper)/globals.css"), "utf8");

  it("turns with a transform: one calm, linear turn every 1.2 to 1.6 seconds", () => {
    const rule = css.match(/\.spector-working\s*\{([^}]*)\}/)![1];
    const [, seconds] = rule.match(/animation:\s*spector-turn\s+([\d.]+)s\s+linear\s+infinite/)!;
    expect(Number(seconds)).toBeGreaterThanOrEqual(1.2);
    expect(Number(seconds)).toBeLessThanOrEqual(1.6);
    expect(css).toMatch(/@keyframes spector-turn\s*\{\s*to\s*\{\s*transform:\s*rotate\(360deg\)/);
  });

  it("with reduced motion, doesn't turn: it breathes (opacity only)", () => {
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    const rule = reduced.match(/\.spector-working\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/animation-name:\s*breathe\s*!important/);
    expect(rule).not.toMatch(/spector-turn|rotate/);
    const breathe = css.match(/@keyframes breathe\s*\{([\s\S]*?)\n\}/)![1];
    expect(breathe).toMatch(/opacity/);
    expect(breathe).not.toMatch(/transform/);
  });
});

describe("the card's badge for a support decision", () => {
  it("keeps the card's words for each status, as decided by decideSupport", () => {
    expect(supportBadge(decideEvidence({ kind: "quote", result: "exact", final: true }))).toEqual({ kind: "verified", word: "Verified" });
    expect(supportBadge(decideEvidence({ kind: "quote", result: "not_found", final: true }))).toEqual({ kind: "not_found", word: "Not found" });
    expect(supportBadge(decideEvidence({ kind: "quote", result: "mismatch", final: true }))).toEqual({ kind: "mismatch", word: "Mismatch" });
    expect(supportBadge(decideEvidence({ kind: "quote", result: null, final: true }))).toEqual({ kind: "unchecked", word: "Unchecked" });
    expect(supportBadge(decideEvidence({ kind: "quote", result: undefined, final: true })).kind).toBe("unfinished");
    expect(supportBadge(decideEvidence({ kind: "quote", result: undefined, final: false })).kind).toBe("pending");
    expect(supportBadge(decideEvidence({ kind: "record", placed: true, support: undefined, reading: { quality: "ok" } }))).toEqual({ kind: "review", word: "Needs review" });
    // A changed fact never reads Verified.
    expect(supportBadge(decideSupport(["fact_current", "source_changed"]))).toEqual({ kind: "review", word: "Needs review" });
  });
});

describe("an answer from a search of the matter's records (D, Slice 5)", () => {
  const SEARCHED: RecordScope = { quoted: 6, pages: 8, review: null };
  const COVERED: RecordScope = { ...SEARCHED, review: { id: "rv1", covers: true, finishedAt: "2026-12-13T09:00:00.000Z" } };
  const ABSENT: Answer = { ...ANSWER, bottomLine: "There is no record of back pain before the collision.", why: [], missing: [] };
  const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;

  it("says how many pages it could quote, and that it is not a full review", () => {
    render({ answer: ANSWER, final: true, recordScope: SEARCHED });
    expect(text("record-scope")).toBe("Focused search: quoted 6 pages of 8 readable on this matter. Not a full review of the records.");
  });

  it("holds back a claim that something isn't in the records until a review covers every page", () => {
    render({ answer: ABSENT, final: true, recordScope: SEARCHED });
    expect(document.body.textContent).not.toContain("no record of back pain");
    expect(text("absence-withheld")).toMatch(/only 6 pages of 8 were searched/);
  });

  it("under a covering review the claim is shown, marked unchecked, never verified", () => {
    render({ answer: ABSENT, final: true, recordScope: COVERED });
    expect(document.body.textContent).toContain("no record of back pain");
    expect(text("absence-unchecked")).toMatch(/Unchecked/);
    expect(text("record-scope")).toMatch(/A full review of every page has also finished/);
  });

  it("a quote can't show absence: the claim's source line and badge go with it, held back or not", () => {
    const quoted: Answer = {
      ...ANSWER,
      bottomLine: "The term ends in 2027.",
      why: [{ point: "The records do not mention a renewal option.", source: { kind: "document", quote: "The term of this lease ends on 31 March 2027." } }],
      missing: [],
    };
    const sources = { [sourceKey("why", 0)]: { citation: null, quote: "exact" } as SourceState };
    for (const recordScope of [SEARCHED, COVERED]) {
      render({ answer: quoted, final: true, sources, recordScope });
      const why = document.querySelector('[data-testid="why"]')!;
      expect(why.textContent).not.toContain("From the document");
      expect(why.textContent).not.toContain("Verified");
    }
    // Without a scope the same point keeps its source.
    render({ answer: quoted, final: true, sources });
    expect(document.querySelector('[data-testid="why"]')!.textContent).toContain("From the document");
  });

  it("holds back the sentence in a general answer's text, and leaves the rest", () => {
    render({ answer: { kind: "general", text: "The visit was on March 12. The records do not mention prior treatment.", general: true, citations: [], quotes: [] }, final: true, recordScope: SEARCHED });
    const shown = text("general-text")!;
    expect(shown).toContain("The visit was on March 12.");
    expect(shown).not.toContain("do not mention prior treatment");
    expect(shown).toMatch(/Held back/);
  });

  it("an answer outside a matter's records has no scope line and holds nothing back", () => {
    render({ answer: ABSENT, final: true });
    expect(text("record-scope")).toBeNull();
    expect(document.body.textContent).toContain("no record of back pain");
  });
});
