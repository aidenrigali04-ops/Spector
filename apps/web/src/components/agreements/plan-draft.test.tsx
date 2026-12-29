// @vitest-environment jsdom
import { markupToDoc, type AgreementPlan, type PMDoc } from "@spector/core/agreements";
import type { DocWriting } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { act, useCallback, useEffect, useState, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { default: AgreementEditor } = await import("./agreement-editor");
const { PlanDraft } = await import("./plan-draft");
const { keepPlan, planToKeep, stillIn, useKeptPlan, wordsOfReword, wordsOfWriting } = await import("./plan-rows");
const { IN_AN_AGREEMENT } = await import("./write-at");

/*
 * What was asked for of a new agreement and its template lacks, in Spector's panel, over the agreement's own editor: each
 * is written or changed only when it's pressed, in the card for that, and is done when the card's words go in. The cards
 * are stood in for here; they have tests of their own (write-card.test.tsx, reword-card.test.tsx).
 */

const DRAFT = markupToDoc(
  "# Letter\n\nDear Jordan:\n\n## Fees\n\nWe bill {{Fee.HourlyRate}} an hour.\n\nEach invoice is due within 30 days.\n\n## Ending\n\nEither side may end this.\n\n**Client**\n\n[[signature:client]]",
);
const PLAN: AgreementPlan = {
  template: { id: "t1", name: "House letter" },
  partly: false,
  called: "",
  parts: [
    { kind: "change", name: "Invoices", words: ["due in 15 days"], covers: "", section: "Fees" },
    { kind: "there", name: "Ending", words: ["either can end it"], covers: "", section: "Ending" },
    { kind: "add", name: "Late fees", words: ["a late fee of 1%"], covers: "", section: "Fees" },
    { kind: "add", name: "Mediation", words: [], covers: "How a dispute is settled.", section: null },
  ],
  values: [],
  signing: ["Jordan signs"],
  unplaced: ["in blue ink"],
};
const written = (heading: string, words: string) => ({ status: "written", blocks: [{ kind: "heading", text: heading }, { kind: "paragraph", text: words }], live: [], kept: null }) as unknown as Extract<DocWriting, { status: "written" }>;

const onWrite = vi.fn();
const onReword = vi.fn();
const notify = vi.fn();
let root: Root;
let editor: Editor;
let kept: ReturnType<typeof useKeptPlan>;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function Page({ id, why, writes, draft }: { id: string; why: string | null; writes: boolean; draft: PMDoc }) {
  const [, setDoc] = useState<PMDoc>(draft);
  const [ready, setReady] = useState<Editor | null>(null);
  const onReady = useCallback((e: Editor | null) => {
    setReady(e);
    if (e) editor = e;
  }, []);
  const plan = useKeptPlan(id);
  useEffect(() => {
    kept = plan;
  });
  return (
    <ShellContext.Provider value={{ notify } as unknown as ContextType<typeof ShellContext>}>
      <TooltipProvider>
        <AgreementEditor key={id} doc={draft} facts={{ variables: {}, recipients: [], roleLabels: {} }} onChange={setDoc} onReady={onReady} />
        <PlanDraft kept={plan} host={{ editor: ready, why, toText: (show) => show(), onWrite: writes ? onWrite : null, onReword: writes ? onReword : null, values: {} }} />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}

let n = 0;
let id = "";
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
async function open({ why = null as string | null, writes = true, plan = PLAN, draft = DRAFT } = {}) {
  id = `a-${(n += 1)}`;
  const keep = planToKeep(plan);
  if (keep) keepPlan(id, keep);
  act(() => root.render(<Page id={id} why={why} writes={writes} draft={draft} />));
  await settle();
}
const list = () => document.querySelector("section[aria-label='What you asked for']");
const row = (name: string) => [...list()!.querySelectorAll("li")].find((li) => li.querySelector("p")!.textContent === name)!;
const press = async (label: string) => {
  await act(async () => document.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click());
  await settle();
};
const has = (label: string) => document.querySelector(`button[aria-label="${label}"]`) !== null;
/** What the card does as its words are used: they go in, and the row is told. */
const goesIn = async (writing: ReturnType<typeof written>, { request, at }: { request: string; at: number }) => {
  await act(async () => {
    expect(IN_AN_AGREEMENT.putIn(editor, writing, at)).toBe(true);
    kept.wentIn(request, "spector", wordsOfWriting(writing));
  });
  await settle();
};

beforeEach(() => {
  window.sessionStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("what was asked for and the template lacks", () => {
  it("is listed until it's in, without what the template says already, and with who signs left to the lawyer", async () => {
    await open();
    expect([...list()!.querySelectorAll("li > p:first-child")].map((p) => p.textContent)).toEqual(["Invoices", "Late fees", "Mediation", "in blue ink"]);
    expect(list()!.textContent).toContain("4 to add or change");
    expect(row("Invoices").textContent).toContain("“due in 15 days”The template says otherwise under “Fees”.");
    expect(row("Mediation").textContent).toContain("How a dispute is settled.Spector suggests it.");
    expect(list()!.textContent).toContain("“Jordan signs”: set who signs in Recipients, and where in Fields.");
    // Nothing is written until it's asked for.
    expect(onWrite).not.toHaveBeenCalled();
    expect(onReword).not.toHaveBeenCalled();
  });

  it("says to look in the rest of a template that Spector read only part of, while there's something to add", async () => {
    await open({ plan: { ...PLAN, partly: true } });
    expect(list()!.textContent).toContain("Spector read only the first part of House letter. Look in the rest before you add anything.");
    expect(list()!.textContent).not.toContain("What House letter doesn’t say");
    await open({ plan: { ...PLAN, partly: true, parts: PLAN.parts.slice(0, 2), unplaced: [] } });
    expect(list()!.textContent).not.toContain("Spector read only");
    await open();
    expect(list()!.textContent).not.toContain("Spector read only");
  });

  it("is written one at a time, after its section or before the signatures, and is added when it goes in", async () => {
    await open();
    await press("Write it: Late fees");
    expect(onWrite).toHaveBeenCalledTimes(1);
    const { request, picks, at } = onWrite.mock.calls[0]![0] as { request: string; picks: unknown[]; at: number };
    expect([request, picks]).toEqual(["Late fees: a late fee of 1%", []]);
    await goesIn(written("Late payment", "A late invoice bears 1% a month."), { request, at });
    const text = () => editor.state.doc.textBetween(0, editor.state.doc.content.size, "|");
    expect(text().indexOf("Late payment")).toBeGreaterThan(text().indexOf("within 30 days"));
    expect(text().indexOf("Late payment")).toBeLessThan(text().indexOf("Ending"));
    expect(row("Late fees").textContent).toContain("Added, in Spector's words");
    expect(has("Write it: Late fees")).toBe(false);
    expect(list()!.textContent).toContain("3 to add or change");

    await press("Write it: Mediation");
    const second = onWrite.mock.calls[1]![0] as { request: string; at: number };
    expect(second.request).toBe("Mediation: How a dispute is settled.");
    await goesIn(written("Disputes", "The parties mediate first."), second);
    expect(text().indexOf("Disputes")).toBeGreaterThan(text().indexOf("Either side may end this."));
    expect(text().indexOf("Disputes")).toBeLessThan(text().indexOf("Client"));

    // The library's own is told from what Spector wrote.
    await press("Write it: in blue ink");
    act(() => kept.wentIn("in blue ink", "library", "The parties mediate first."));
    expect(row("in blue ink").textContent).toContain("Added, word for word from the clause library");

    // It says so once its words are gone again, and can be written anew.
    await act(async () => void editor.commands.undo());
    await settle();
    expect(row("Mediation").textContent).toContain("its words aren't in the text any more");
    expect(has("Write it: Mediation")).toBe(true);
  });

  it("is changed in the section that says otherwise, its heading left alone", async () => {
    await open();
    await press("Change it: Invoices");
    const { request, spots } = onReword.mock.calls[0]![0] as { request: string; spots: { from: number; to: number }[] };
    expect(request).toBe("Invoices: due in 15 days");
    expect(spots.map((s) => editor.state.doc.textBetween(s.from, s.to))).toEqual([expect.stringContaining("We bill"), "Each invoice is due within 30 days."]);
    const piece = { before: "Each invoice is due within 30 days.", after: "Each invoice is due within 15 days.", kept: [] };
    await act(async () => {
      editor.commands.insertContentAt(spots[1]!, piece.after);
      kept.wentIn(request, "spector", wordsOfReword([piece] as never));
    });
    await settle();
    expect(row("Invoices").textContent).toContain("Changed");
  });

  it("says so when the section isn't there under that name", async () => {
    await open();
    await act(async () => {
      let at = 0;
      editor.state.doc.forEach((node, pos) => {
        if (node.textContent === "Fees") at = pos;
      });
      editor.commands.insertContentAt(at + 1, "Our ");
    });
    await press("Change it: Invoices");
    expect(onReword).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("That section isn't in the agreement under that name now.");
    // A new clause goes at the end of the words instead.
    await press("Write it: Late fees");
    await goesIn(written("Late payment", "A late invoice bears 1% a month."), onWrite.mock.calls[0]![0] as { request: string; at: number });
    const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, "|");
    expect(text.indexOf("Late payment")).toBeGreaterThan(text.indexOf("Either side may end this."));
  });

  it("is marked only by what its own request put in, whenever the card is opened again for it", async () => {
    await open();
    await press("Write it: Late fees");
    act(() => kept.wentIn("a confidentiality clause", "spector", "Something else"));
    expect(has("Write it: Late fees")).toBe(true);
    // The card was closed, and its draft used later from the toolbar.
    act(() => kept.wentIn("Late fees: a late fee of 1%", "spector", ""));
    expect(has("Write it: Late fees")).toBe(false);
  });

  it("is changed in a section's own words, not in those of the smaller sections in it, and in one that opens in bold", async () => {
    const nested = markupToDoc("# Letter\n\n## Terms\n\nEach invoice is due within 30 days.\n\n### Costs\n\nThe client pays filing fees.\n\n## Ending\n\nEither side may end this.");
    const part = (section: string) => ({ ...PLAN, parts: [{ ...PLAN.parts[0]!, section }], unplaced: [], signing: [] });
    const said = () => (onReword.mock.lastCall![0] as { spots: { from: number; to: number }[] }).spots.map((s) => editor.state.doc.textBetween(s.from, s.to));
    await open({ plan: part("Terms"), draft: nested });
    await press("Change it: Invoices");
    expect(said()).toEqual(["Each invoice is due within 30 days."]);
    await open({ plan: part("Invoices"), draft: markupToDoc("Dear Jordan:\n\n**Work.** We review the lease.\n\n**Invoices.** Each invoice is due within 30 days.\n\n**Ending.** Either side may end this.") });
    await press("Change it: Invoices");
    expect(said()).toEqual(["Invoices. Each invoice is due within 30 days."]);
  });

  it("sends the lawyer to a fee table, which is changed in the text", async () => {
    await open({ draft: markupToDoc("# Letter\n\n## Fees\n\n[[fees]]\nReview | flat | 5,000 | One round\n\n## Ending\n\nEither side may end this.") });
    await press("Change it: Invoices");
    expect(onReword).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("There are no words to change there. If it's a fee table, change it in the table.");
  });

  it("can be left out and brought back, and the list put away once nothing's left", async () => {
    await open();
    for (const name of ["Invoices", "Late fees", "Mediation", "in blue ink"]) await press(`Leave out: ${name}`);
    expect(row("Mediation").textContent).toContain("Left out");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Bring back: in blue ink");
    await press("Bring back: Mediation");
    expect(has("Write it: Mediation")).toBe(true);
    expect(list()!.textContent).toContain("1 to add or change");
    await press("Leave out: Mediation");
    await act(async () => [...list()!.querySelectorAll("button")].find((b) => b.textContent === "Put this list away")!.click());
    expect(list()).toBeNull();
    expect(window.sessionStorage.getItem(`spector:agreements:plan:${id}`)).toBeNull();
  });

  it("only shows what it can do: nothing to press while the text can't change, nor where the cards are off", async () => {
    await open({ why: "Go back to Edit to make these." });
    expect(list()!.textContent).toContain("Go back to Edit to make these.");
    expect(document.querySelector<HTMLButtonElement>("button[aria-label='Write it: Late fees']")!.disabled).toBe(true);
    await open({ writes: false });
    expect(has("Write it: Late fees")).toBe(false);
    expect(has("Change it: Invoices")).toBe(false);
    expect(has("Show it: Invoices")).toBe(true);
  });
});

describe("what's kept of a plan", () => {
  it("is nothing when the template says all that was asked for", () => {
    expect(planToKeep({ ...PLAN, parts: [PLAN.parts[1]!], signing: [], unplaced: [] })).toBeNull();
  });

  it("knows what went in by words of its own, past a value's name", () => {
    expect(wordsOfWriting(written("[Fee] late charge", "x"))).toBe("late charge");
    expect(wordsOfReword([{ before: "Due in 30 days. Thank you.", after: "Due in 15 days. Thank you.", kept: [] }] as never)).toBe("Due in 15 days.");
    expect(stillIn(DRAFT, { put: "Either side may end" })).toBe(true);
    expect(stillIn(DRAFT, { put: "Neither side" })).toBe(false);
    expect(stillIn(DRAFT, { put: "" })).toBe(true);
  });
});
