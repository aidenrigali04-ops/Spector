// @vitest-environment jsdom
import { agreementPassages, allPieces, fixIn, markupToDoc, partyNames, sectionsMissing, type DraftGaps, type PMDoc } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { act, useCallback, useState, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";
import { GONE } from "./card-words";
import { ImproveDraft, useLooseEnds } from "./improve-draft";

/*
 * A draft's loose ends in Spector's panel (AI in Agreements, part 4): each with the change that puts it right, made in
 * the open text and undone from the same row. What's found, and which changes are offered, is the server's.
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));
const { default: AgreementEditor } = await import("./agreement-editor");

const MARKUP = "# Terms\n\n## Fees\n\n{{Client.Name}} pays $4,500 per month. The Customer pays by wire.\n\n## Payment\n\nThe monthly fee of $4,000 is due at once. See Section 9 on the Customer's delay.\n\n## Notices\n\nBy email.";
const DRAFT = markupToDoc(MARKUP);
const TEMPLATE = markupToDoc("# Terms\n\n## Payment\n\nX.\n\n## Disputes\n\nThe parties meet to settle a dispute before either one files a claim. [[initials:client]]\n\n## Notices\n\nBy email.");
const VALUES = { "Client.Name": "Tidewell" };
const RECIPIENTS = [{ role_key: "client", name: "Jordan Pike" }];
const READS = { values: VALUES, roles: partyNames(RECIPIENTS) };
const { content, passages } = agreementPassages(DRAFT, VALUES);
const pieces = allPieces(content);
const at = (words: string, now: string) => {
  const piece = pieces.find((p) => p.text.includes(words))!;
  const from = piece.text.indexOf(words);
  return fixIn(piece, from, from + words.length, now);
};
const place = (words: string) => {
  const { index, label, text } = passages.find((p) => p.text.includes(words))!;
  return { index, label, text };
};
const DISPUTES = { ...sectionsMissing(DRAFT, VALUES, TEMPLATE)[0]!, lines: [{ kind: "heading" as const, text: "Disputes" }, { kind: "paragraph" as const, text: "The parties meet to settle a dispute before either one files a claim." }] };
const FOUND: DraftGaps = {
  status: "checked",
  template: "Standard terms",
  gaps: [
    {
      kind: "value",
      says: "The monthly fee isn't the same in two places.",
      places: [place("$4,500"), place("$4,000")],
      ways: [
        { label: "Use “$4,000”", fixes: [at("$4,500 per month", "$4,000 per month")], rests: { place: 1, words: "$4,000" } },
        { label: "Use “$4,500 per month”", fixes: [at("$4,000", "$4,500 per month")], rests: { place: 0, words: "$4,500 per month" } },
      ],
    },
    { kind: "term", says: "“Customer” isn't defined. It may be “Client”.", places: [place("Customer pays")], ways: [{ label: "Use “Client”", fixes: [at("Customer pays", "Client pays"), at("Customer's", "Client's")] }], define: "Customer" },
    { kind: "reference", says: "It points to Section 9, and there's no Section 9 in it.", places: [place("Section 9")], ways: [] },
    { kind: "missing", says: "The template has “Disputes”, and this agreement doesn't.", places: [], ways: [], section: DISPUTES },
  ],
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onShow = vi.fn();
const onWrite = vi.fn();
const notify = vi.fn();
let root: Root;
let editor: Editor;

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

function Page({ asks, why, writes, values, doc = DRAFT }: { asks: number; why: string | null; writes: boolean; values: Record<string, string>; doc?: PMDoc }) {
  const [ready, setReady] = useState<Editor | null>(null);
  const onReady = useCallback((e: Editor | null) => {
    setReady(e);
    if (e) editor = e;
  }, []);
  const checking = useLooseEnds("a1", asks, async () => true);
  return (
    <ShellContext.Provider value={{ notify } as unknown as ContextType<typeof ShellContext>}>
      <TooltipProvider>
        <AgreementEditor doc={doc} facts={{ variables: VALUES, recipients: [], roleLabels: {} }} onChange={() => {}} onReady={onReady} />
        <ImproveDraft checking={checking} host={{ editor: ready, why, onShow, toText: (show) => show(), onWrite: writes ? onWrite : null, values }} />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
const show = async (props: Partial<Parameters<typeof Page>[0]> = {}) => {
  await act(async () => root.render(<Page asks={1} why={null} writes values={VALUES} {...props} />));
  await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
};
const rows = () => [...document.querySelectorAll<HTMLElement>("li[data-gap]")];
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").startsWith(name));
const press = (name: string, within?: ParentNode) => act(async () => button(name, within)!.click());
const body = () => editor.getText({ blockSeparator: "\n" });

beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
  fetched.mockImplementation(async () => Response.json({ found: FOUND, reads: READS }));
  document.body.innerHTML = "<div id=r></div>";
  root = createRoot(document.getElementById("r")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.clearAllMocks();
});

describe("a draft's loose ends", () => {
  it("are listed with where they are, and what was looked at, and never that it's sound", async () => {
    await show();
    expect(fetched.mock.calls[0]![0]).toBe("/api/agreements/a1/improve");
    expect(rows()).toHaveLength(4);
    const said = document.querySelector("section[aria-label='Improve it']")!.textContent!;
    expect(said).toContain("4 things to look at.");
    expect(said).toContain("its sections against “Standard terms”. It isn't a legal review");
    await press("Show it in the text: “Customer”");
    expect(editor.state.selection.empty).toBe(false);
    // A section of the template that wasn't compared is named, and not passed over.
    fetched.mockImplementation(async () => Response.json({ found: { status: "checked", gaps: [], template: "Standard terms", skipped: ["Disputes"] }, reads: READS }));
    await press("Check it again");
    expect(document.body.textContent).toContain("Spector didn’t compare “Disputes” from the template: look at that one yourself. It isn't a legal review");
    fetched.mockImplementation(async () => Response.json({ found: { status: "checked", gaps: [], template: null }, reads: READS }));
    await press("Check it again");
    expect(document.body.textContent).toContain("Spector found no loose ends.");
    expect(document.body.textContent).toContain("It has no template to compare it with.");
  });

  it("are put right one way or the other, and undone from the same row", async () => {
    await show();
    await press("Use “$4,500 per month”");
    expect(body()).toContain("The monthly fee of $4,500 per month is due at once.");
    expect(body()).toContain("pays $4,500 per month.");
    expect(rows()[0]!.textContent).toContain("Changed");
    expect(button("Use “$4,000”")).toBeUndefined();
    expect(document.activeElement).toBe(button("Undo", rows()[0]!));
    await press("Show the change", rows()[0]!);
    expect(onShow).toHaveBeenCalledOnce();
    await press("Undo", rows()[0]!);
    expect(body()).toContain("The monthly fee of $4,000 is due at once.");
    await press("Use “$4,000”");
    expect(body()).toContain("pays $4,000 per month.");
  });

  it("don't offer a value the other place no longer has, changed by hand, by another of these or in its variable", async () => {
    await show();
    const type = (was: string, now: string) =>
      act(async () => {
        let from = 0;
        editor.state.doc.descendants((n, pos) => void (n.isText && n.text!.includes(was) && (from = pos + n.text!.indexOf(was))));
        editor.commands.insertContentAt({ from, to: from + was.length }, now);
      });
    await type("$4,500", "$5,200");
    expect(button("Use “$4,500 per month”")).toBeUndefined();
    expect(rows()[0]!.textContent).toContain("These words have changed.");
    await act(async () => void editor.commands.undo());
    expect(button("Use “$4,500 per month”")).toBeDefined();
    // Other words of its paragraph may change.
    await type("pays by wire", "pays by check");
    expect(button("Use “$4,500 per month”")).toBeDefined();
    await act(async () => root.unmount());

    // Three places with three values: the first finding's change takes away what the second would have copied.
    const three = markupToDoc("The fee is $100 a month.\n\nThe monthly fee of $200 is due.\n\nA late fee is on top of the $300 fee, for {{Client.Name}} at {{Fee.Flat}} once.\n\nThe flat fee is $900 once.");
    const live = { ...VALUES, "Fee.Flat": "$800" };
    const { content: read, passages: ps } = agreementPassages(three, live);
    const fix = (words: string, now: string) => {
      const piece = allPieces(read).find((p) => p.text.includes(words))!;
      return fixIn(piece, piece.text.indexOf(words), piece.text.indexOf(words) + words.length, now);
    };
    const [a, b, c, d] = ps.map(({ index, label, text }) => ({ index, label, text }));
    const found: DraftGaps = {
      status: "checked",
      template: null,
      gaps: [
        { kind: "value", says: "One.", places: [a!, b!], ways: [{ label: "Use “$100”", fixes: [fix("$200", "$100")], rests: { place: 0, words: "$100" } }] },
        { kind: "value", says: "Two.", places: [b!, c!], ways: [{ label: "Use “$200”", fixes: [fix("$300", "$200")], rests: { place: 0, words: "$200" } }] },
        { kind: "value", says: "Three.", places: [c!, d!], ways: [{ label: "Use “$800”", fixes: [fix("$900", "$800")], rests: { place: 0, words: "$800" } }] },
      ],
    };
    fetched.mockImplementation(async () => Response.json({ found, reads: { ...READS, values: live } }));
    root = createRoot(document.getElementById("r")!);
    await show({ doc: three, values: live });
    expect(["Use “$100”", "Use “$200”", "Use “$800”"].map((name) => Boolean(button(name)))).toEqual([true, true, true]);
    await press("Use “$100”");
    expect(button("Use “$200”")).toBeUndefined();
    await press("Undo", rows()[0]!);
    expect(button("Use “$200”")).toBeDefined();
    await show({ doc: three, values: { ...live, "Fee.Flat": "$850" } });
    expect(button("Use “$800”")).toBeUndefined();
    expect(rows()[2]!.textContent).toContain("These words have changed.");
  });

  it("don't point a reference to a number that has become another section's", async () => {
    const numbered = markupToDoc("# Terms\n\n## 1. Fees\n\nAs Section 9 says, fees are due.\n\n## 2. Ending\n\nEither side may end this.");
    const { content: read, passages: ps } = agreementPassages(numbered, VALUES);
    const piece = allPieces(read).find((p) => p.text.includes("Section 9"))!;
    const from = piece.text.indexOf("9");
    const { index, label, text } = ps.find((p) => p.text.includes("Section 9"))!;
    const found: DraftGaps = { status: "checked", template: null, gaps: [{ kind: "reference", says: "It points to Section 9.", places: [{ index, label, text }], ways: [{ label: "Point to 2, “Ending”", fixes: [fixIn(piece, from, from + 1, "2")], rests: { section: { number: "2", title: "Ending" } } }] }] };
    fetched.mockImplementation(async () => Response.json({ found, reads: READS }));
    await show({ doc: numbered });
    expect(button("Point to 2, “Ending”")).toBeDefined();
    let heading = 0;
    editor.state.doc.descendants((n, pos) => void (n.isText && n.text === "2. Ending" && (heading = pos)));
    await act(async () => void editor.commands.insertContentAt({ from: heading, to: heading + 1 }, "3"));
    expect(button("Point to 2, “Ending”")).toBeUndefined();
  });

  it("change every place a term is at together, as one step to undo", async () => {
    await show();
    await press("Use “Client”");
    expect(body()).toContain("The Client pays by wire.");
    expect(body()).toContain("on the Client's delay.");
    await act(async () => void editor.commands.undo());
    expect(body()).toContain("The Customer pays by wire.");
    expect(body()).toContain("on the Customer's delay.");
    expect(button("Use “Client”")).toBeDefined();
  });

  it("take the template's own section, where it goes, with a field of its own, and out again while it's as it went in", async () => {
    await show();
    await press("Add it: “Disputes”");
    const heads = () => editor.state.doc.children.filter((n) => n.type.name === "heading").map((n) => n.textContent);
    expect(heads()).toEqual(["Terms", "Fees", "Payment", "Disputes", "Notices"]);
    expect(rows()[3]!.textContent).toContain("Added");
    const before = editor.state.doc;
    await press("Undo", rows()[3]!);
    expect(heads()).toEqual(["Terms", "Fees", "Payment", "Notices"]);
    await press("Add it: “Disputes”");
    // Its field is a new one each time.
    expect(editor.state.doc.eq(before)).toBe(false);
    const pos = editor.state.doc.children.slice(0, 5).reduce((n, b) => n + b.nodeSize, 0) + 3;
    await act(async () => void editor.commands.insertContentAt(pos, "always "));
    expect(rows()[3]!.textContent).toContain("Added, and changed since");
    expect(button("Undo", rows()[3]!)).toBeUndefined();
  });

  it("ask for a definition after the paragraph that uses the term, where Spector writes", async () => {
    await show();
    await press("Write a definition of “Customer”");
    const [asked] = onWrite.mock.calls[0]!;
    expect(asked).toMatchObject({ request: "Define “Customer”, as this agreement uses it.", picks: [] });
    expect(editor.state.doc.resolve(asked.at).parent.textContent).toContain("The Customer pays by wire.");
    await show({ writes: false });
    expect(button("Write a definition")).toBeUndefined();
  });

  it("can be left, and nothing can be changed while the text can't be, or once its words have", async () => {
    await show();
    await press("Leave: It points to Section 9", rows()[2]!);
    expect(rows()[2]!.textContent).toContain("Left as it is");
    expect(document.activeElement).toBe(button("Add it: “Disputes”"));
    await show({ why: "Go back to Edit to make these." });
    for (const name of ["Use “$4,000”", "Use “Client”", "Add it: “Disputes”", "Write a definition"]) expect(button(name)!.disabled, name).toBe(true);
    await show();
    await act(async () => void editor.commands.setContent(markupToDoc("# Terms\n\nAnother text.")));
    expect(rows()[0]!.textContent).toContain("These words have changed.");
    await press("Show it in the text: It points");
    expect(notify).toHaveBeenLastCalledWith(GONE);
  });

  it("are still shown once another's change, or the lawyer's, is made to the same words, until the paragraph goes", async () => {
    await show();
    const selected = () => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);
    await press("Use “$4,500 per month”");
    await press("Show it in the text: It points");
    expect(selected()).toBe("The monthly fee of $4,500 per month is due at once. See Section 9 on the Customer's delay.");
    await act(async () => void editor.commands.insertContentAt(editor.state.selection.from, "Note: "));
    await press("Show it in the text: It points");
    expect(selected()).toMatch(/^Note: The monthly fee/);
    expect(notify).not.toHaveBeenCalled();
    const { $from } = editor.state.selection;
    await act(async () => void editor.commands.deleteRange({ from: $from.before(), to: $from.after() }));
    await press("Show it in the text: It points");
    expect(notify).toHaveBeenLastCalledWith(GONE);
  });

  it("add a section that can be added again once it's gone, by Undo or in the text, and say what to check in it", async () => {
    const section = { ...DISPUTES, content: { ...DISPUTES.content, content: [...DISPUTES.content.content, { type: "paragraph", content: [{ type: "text", text: "The fees follow Section 3." }] }] }, points: { "3": "Fees" } };
    fetched.mockResolvedValue(Response.json({ found: { status: "checked", template: "T", gaps: [{ kind: "missing", says: "The template has “Disputes”, and this agreement doesn't.", places: [], ways: [], section }] }, reads: READS }));
    await show();
    await press("Add it: “Disputes”");
    expect(body()).toContain("The fees follow Section 3.");
    expect(rows()[0]!.textContent).toContain("It points to Section 3 (“Fees” in the template). Check that it means the right section here.");
    await act(async () => void editor.commands.undo());
    expect(body()).not.toContain("Disputes");
    expect(rows()[0]!.textContent).not.toContain("Added");
    await press("Add it: “Disputes”");
    await press("Undo", rows()[0]!);
    expect(body()).not.toContain("Disputes");
    expect(button("Add it: “Disputes”")).toBeDefined();
    // Taken out and put back by the editor's own undo, it's there, and isn't offered twice.
    await act(async () => void editor.commands.undo());
    expect(body()).toContain("Disputes");
    expect(button("Add it: “Disputes”")).toBeUndefined();
    // Changed since, it's theirs, and only they take it out.
    let pos = 0;
    editor.state.doc.descendants((n, p) => void (n.isText && n.text!.includes("The fees follow") && (pos = p)));
    await act(async () => void editor.commands.insertContentAt(pos, "All "));
    expect(rows()[0]!.textContent).toContain("Added, and changed since");
    expect(button("Undo", rows()[0]!)).toBeUndefined();
  });
});
