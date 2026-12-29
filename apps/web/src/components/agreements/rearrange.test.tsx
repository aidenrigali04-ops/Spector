// @vitest-environment jsdom
import { blankAgreement, docToMarkup, grabAt, markupToDoc, planMove, rearrange, sectionsMissing, type PMDoc } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Rearranging an agreement in its editor: what a move, a deletion and a clause do to the text, in one undo each, and
 * the keys and menu that do them. Where things may go is core's (packages/core/src/agreements/sections.test.ts);
 * dragging needs a real page, so it's walked in a browser.
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));
const { default: AgreementEditor } = await import("./agreement-editor");
const { ShellContext } = await import("../shell/shell-context");
const { caretBlock, docOf, moveTo, nameOf, newSpot, nudge, posOf, putIn, takeBack, takeOut } = await import("./rearrange");
const { addSection } = await import("./improve-at");
const { insertFieldAt } = await import("./draft-tools");
const { TooltipProvider } = await import("../ui");

const LETTER = markupToDoc(
  ["# Letter", "**1. Scope.** We act in the lease.", "**2. Fees.** We bill monthly, as Section 1 says.", "We ask for a retainer first.", "**Client**", "[[signature:client]]"].join("\n\n"),
);
const notify = vi.fn();
let root: Root | null = null;
let editor: Editor;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom lays nothing out: the editor's own scrolling asks where the text is.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  notify.mockClear();
});

async function open(doc: PMDoc = LETTER) {
  let ready: Editor | null = null;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>
          <AgreementEditor doc={doc} facts={{ variables: {}, recipients: [], roleLabels: {} }} onChange={() => {}} onReady={(e) => (ready = e)} rearranges />
        </TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
  await vi.waitFor(() => expect(ready).not.toBeNull());
  editor = ready!;
}
const lines = () => docToMarkup(docOf(editor)).split("\n\n");
const caretIn = (index: number) => act(() => void editor.commands.setTextSelection(posOf(editor.state.doc, index) + 3));

describe("rearranging the text", () => {
  it("moves a section as core says it goes, its numbers with it, and one undo puts it all back", async () => {
    await open();
    const json = docOf(editor);
    act(() => void moveTo(editor, 2, 1));
    expect(docOf(editor)).toEqual(rearrange(json, planMove(json, grabAt(json, 2)!, 1)!));
    expect(lines().slice(1, 4)).toEqual(["**1. Fees.** We bill monthly, as Section 1 says.", "We ask for a retainer first.", "**2. Scope.** We act in the lease."]);
    act(() => void editor.commands.undo());
    expect(docOf(editor)).toEqual(json);
  });

  it("keeps the caret in the words it was in", async () => {
    await open();
    caretIn(3);
    act(() => void nudge(editor, 2, "up"));
    expect(caretBlock(editor.state)).toBe(2);
    expect(editor.state.selection.$from.parent.textContent).toBe("We ask for a retainer first.");
  });

  it("refuses what can't move, or can't go there", async () => {
    await open();
    expect(moveTo(editor, 0, 3)).toBeNull();
    expect(moveTo(editor, 1, 3)).toBeNull();
    expect(nudge(editor, 1, "up")).toBeNull();
    expect(lines()).toEqual(docToMarkup(LETTER).split("\n\n"));
  });

  it("takes a section out, and closes up the numbers", async () => {
    await open();
    let done: ReturnType<typeof takeOut> = null;
    act(() => void (done = takeOut(editor, 1)));
    expect(lines()[1]).toBe("**1. Fees.** We bill monthly, as Section 1 says.");
    expect(done!.mentions).toEqual(["Section 1"]);
  });

  it("leaves an empty line when everything goes", async () => {
    await open(markupToDoc("Only this."));
    act(() => void takeOut(editor, 0));
    expect(docOf(editor).content).toEqual([{ type: "paragraph" }]);
  });
});

describe("adding to the text", () => {
  const clause = markupToDoc("## Costs\n\nThe Client pays costs.").content;

  it("puts a clause after the caret's paragraph, or with the caret nowhere, before the signatures", async () => {
    await open();
    expect(newSpot(editor)).toBe(4);
    caretIn(1);
    expect(newSpot(editor)).toBe(2);
    act(() => putIn(editor, clause, newSpot(editor, clause), "Costs"));
    // Set as this letter sets its own sections, so it's one of them.
    expect(lines().slice(1, 4)).toEqual(["**1. Scope.** We act in the lease.", "**Costs.** The Client pays costs.", "**2. Fees.** We bill monthly, as Section 1 says."]);
    expect(caretBlock(editor.state)).toBe(2);
    expect(document.querySelector("[role=status]")?.textContent).toBe("Added “Costs”.");
  });

  it("takes the place of a blank agreement's empty first line", async () => {
    await open(blankAgreement());
    act(() => putIn(editor, clause, newSpot(editor), "Costs"));
    expect(lines().slice(0, 3)).toEqual(["## Costs", "The Client pays costs.", "{{Client.Name}}"]);
    expect(docOf(editor).content).toHaveLength(8);
  });

  it("puts a field on a line of its own, not in the title, when the caret is nowhere yet", async () => {
    await open();
    act(() => insertFieldAt(editor, "initials", "client"));
    expect(lines()[0]).toBe("# Letter");
    expect(lines()[4]).toBe("[[initials:client]]");
  });

  it("puts one more signer's fields under the signatures, one after the other, and never in place of the last", async () => {
    await open();
    for (const kind of ["signature", "name", "date"] as const) act(() => insertFieldAt(editor, kind, "signer_2", "Pat Lee"));
    // Their name over it, or it would read as the last party's.
    expect(lines().slice(4)).toEqual(["**Client**", "[[signature:client]]", "**Pat Lee**", "[[signature:signer_2]]", "[[name:signer_2]]", "[[date:signer_2]]"]);
    // One undo takes back one field.
    act(() => void editor.commands.undo());
    expect(lines().slice(6)).toEqual(["**Pat Lee**", "[[signature:signer_2]]", "[[name:signer_2]]"]);
    act(() => void editor.commands.undo());
    act(() => void editor.commands.undo());
    expect(lines()).toHaveLength(6);
  });

  it("puts a field after one that's selected among words, not in its place", async () => {
    await open(markupToDoc("# Letter\n\nInvoices come [[dropdown:client:Billing=Monthly|Quarterly]] to us."));
    let at = 0;
    editor.state.doc.descendants((n, pos) => void (n.type.name === "agreementField" && (at = pos)));
    act(() => void editor.commands.setNodeSelection(at));
    act(() => insertFieldAt(editor, "initials", "client"));
    expect(lines()[1]).toBe("Invoices come [[dropdown:client:Billing=Monthly|Quarterly]][[initials:client]] to us.");
  });
});

describe("the keys and the grip", () => {
  const press = (key: string) =>
    act(() => void editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, altKey: true, shiftKey: true, bubbles: true, cancelable: true })));

  it("moves the caret's section with ⌥⇧↑, saying so, and asks to check what may point at the wrong number", async () => {
    await open();
    caretIn(2);
    press("ArrowUp");
    expect(lines()[1]).toMatch(/^\*\*1\. Fees/);
    expect(document.querySelector("[role=status]")?.textContent).toBe("Moved “1. Fees”, now before “2. Scope”.");
    expect(notify).toHaveBeenCalledWith("Renumbered. Check “Section 1” in the text: it may mean another section now.", { tone: "info" });
    // At the top already: nothing moves, and nothing is said.
    notify.mockClear();
    press("ArrowUp");
    expect(lines()[1]).toMatch(/^\*\*1\. Fees/);
    expect(notify).not.toHaveBeenCalled();
  });

  it("names what it's beside, offers what can be done, and puts a deleted section back", async () => {
    await open();
    act(() => void editor.commands.focus());
    caretIn(2);
    const grip = await vi.waitFor(() => {
      const b = document.querySelector<HTMLButtonElement>("button[aria-haspopup=menu][draggable=true]");
      expect(b?.getAttribute("aria-label")).toBe("Move section: 2. Fees");
      return b!;
    });
    act(() => grip.click());
    const item = (text: string) => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.includes(text))!;
    await vi.waitFor(() => expect(item("Move up")).toBeDefined());
    expect(item("Move down").getAttribute("aria-disabled")).toBe("true");
    const before = docOf(editor);
    act(() => item("Delete section").click());
    expect(lines()).toHaveLength(4);
    const [said, { undo }] = notify.mock.calls.at(-1)! as [string, { undo: { run: () => Promise<boolean | string> } }];
    expect(said).toBe("Deleted “2. Fees”.");
    // Something typed and taken back since doesn't stand in its way.
    act(() => void editor.commands.insertContentAt(3, "x"));
    act(() => void editor.commands.deleteRange({ from: 3, to: 4 }));
    await act(async () => expect(await undo.run()).toBe(true));
    expect(docOf(editor)).toEqual(before);
    act(() => void editor.commands.insertContentAt(3, "x"));
    await act(async () => expect(await undo.run()).toBe("The text has changed since. Press ⌘Z in it to go back."));
  });

  it("is for the caret's block once it's reached with ⇧Tab, wherever the pointer rests", async () => {
    await open();
    act(() => void editor.commands.focus());
    caretIn(2);
    await vi.waitFor(() => expect(document.activeElement).toBe(editor.view.dom));
    const grip = document.querySelector<HTMLButtonElement>("button[aria-haspopup=menu][draggable=true]")!;
    const page = editor.view.dom.parentElement!;
    const rest = () => act(() => void page.dispatchEvent(Object.assign(new MouseEvent("pointermove", { bubbles: true, clientY: 0 }), { pointerType: "mouse" })));
    // jsdom lays nothing out: everything is at 0, so the pointer rests on the title, which has no grip.
    rest();
    act(() => grip.focus());
    expect(grip.getAttribute("aria-label")).toBe("Move section: 2. Fees");
    rest();
    expect(grip.getAttribute("aria-label")).toBe("Move section: 2. Fees");
    act(() => void grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, shiftKey: true, bubbles: true, cancelable: true })));
    expect(lines()[1]).toMatch(/^\*\*1\. Fees/);
    expect(grip.getAttribute("aria-label")).toBe("Move section: 1. Fees");
  });

  it("says when some of the numbers were left as they were", async () => {
    await open(markupToDoc("# L\n\n## I. Scope\n\nWe act.\n\n## II. Fees\n\nWe bill."));
    caretIn(3);
    press("ArrowUp");
    expect(notify).toHaveBeenCalledWith("Check the numbers: some couldn't be updated.", { tone: "info" });
  });

  it("keeps the focus once its menu closes, where the same keys move it and ⌘Z takes that back", async () => {
    await open();
    act(() => void editor.commands.focus());
    caretIn(2);
    const grip = await vi.waitFor(() => {
      const b = document.querySelector<HTMLButtonElement>("button[aria-haspopup=menu][draggable=true]");
      expect(b?.getAttribute("aria-label")).toBe("Move section: 2. Fees");
      return b!;
    });
    act(() => grip.click());
    await vi.waitFor(() => expect(document.querySelector("[role=menu]")).not.toBeNull());
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await vi.waitFor(() => expect(document.activeElement).toBe(grip));

    const before = docOf(editor);
    const key = (init: KeyboardEventInit) => act(() => void grip.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
    key({ key: "ArrowUp", altKey: true, shiftKey: true });
    expect(lines()[1]).toMatch(/^\*\*1\. Fees/);
    expect(grip.getAttribute("aria-label")).toBe("Move section: 1. Fees");
    key({ key: "z", metaKey: true });
    expect(docOf(editor)).toEqual(before);
    key({ key: "z", metaKey: true, shiftKey: true });
    expect(lines()[1]).toMatch(/^\*\*1\. Fees/);
  });

  it("is called what it reads as: values filled in, an empty one by its name, a field by its kind", () => {
    const doc = markupToDoc("# L\n\nWe act for {{Client.Name}} in {{Matter.Name}}.\n\n- One\n- Two\n\n[[signature:client]]\n\n## About {{Client.Name}}\n\nWords.");
    const called = (i: number) => nameOf(doc, grabAt(doc, i)!, { "Client.Name": "Bellhaven" });
    expect([1, 2, 3, 4].map(called)).toEqual(["We act for Bellhaven in Matter.Name.", "One Two", "Signature field", "About Bellhaven"]);
    expect(nameOf({ type: "doc", content: [{ type: "paragraph" }] }, { from: 0, to: 1, section: null })).toBeNull();
  });

  it("isn't offered for the title", async () => {
    await open();
    act(() => void editor.commands.focus());
    caretIn(0);
    expect(document.querySelector("button[aria-haspopup=menu][draggable=true]")?.parentElement?.hidden).toBe(true);
  });
});

describe("a section of the template, put in and taken out again", () => {
  const TEMPLATE = markupToDoc("# S\n\n## 1. Work\n\nAll.\n\n## 2. Disputes\n\n2.1 The parties meet to settle first.\n\n2.2 Then either files a claim in court.\n\n## 3. Records\n\nEach side keeps copies of what it sends the other.");
  const DOC = markupToDoc("# S\n\n## 1. Work\n\nAll.\n\n## 2. Notices\n\nBy email.");
  const lines = () => docOf(editor).content.map((b) => (b.content ?? []).map((n) => n.text ?? "").join(""));

  it("counts on from the sections before it, and leaves no gap when an earlier one goes", async () => {
    await open(DOC);
    const reads = { values: {}, roles: {} };
    const [disputes, records] = sectionsMissing(DOC, {}, TEMPLATE).map((s) => ({ ...s, lines: [] }));
    const [first, second] = [disputes, records].map((s) => {
      let put: ReturnType<typeof addSection> = null;
      act(() => void (put = addSection(editor, s!, reads)));
      return put as ReturnType<typeof addSection>;
    });
    expect(lines().slice(5)).toEqual(["3. Disputes", "3.1 The parties meet to settle first.", "3.2 Then either files a claim in court.", "4. Records", "Each side keeps copies of what it sends the other."]);
    act(() => void expect(takeBack(editor, first!.blocks)).not.toBeNull());
    expect(lines().slice(5)).toEqual(["3. Records", "Each side keeps copies of what it sends the other."]);
    // It's the same section still, whatever its number is now.
    act(() => void expect(takeBack(editor, second!.blocks)).not.toBeNull());
    expect(docToMarkup(docOf(editor))).toBe(docToMarkup(DOC));
  });
});
