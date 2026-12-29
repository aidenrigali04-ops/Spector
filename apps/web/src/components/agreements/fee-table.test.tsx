// @vitest-environment jsdom
import { FEE_TABLE, markupToDoc, type FeeRow, type PMDoc } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * A fee table from the toolbar to the page: filling its rows in, putting it in the text, changing it, and how the
 * draft and the signed copy draw it. Its arithmetic is core's (packages/core/src/agreements/fee-table.test.ts).
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));
const { default: AgreementEditor } = await import("./agreement-editor");
const { AgreementBody } = await import("./agreement-body");
const { DraftToolbar, insertFieldAt } = await import("./draft-tools");
const { ShellContext } = await import("../shell/shell-context");
const { docOf } = await import("./rearrange");
const { TooltipProvider } = await import("../ui");

const REVIEW: FeeRow = { service: "Work on [Matter.Name]", detail: "Two rounds of changes", charge: "flat", cents: 250_000, quantity: 1 };
const HOURLY: FeeRow = { service: "Court time", detail: null, charge: "hourly", cents: 45_000, quantity: 1 };
const LETTER = markupToDoc("# Letter\n\nOur fees are below.\n\n[[signature:client]]");
const withTable = (rows: FeeRow[]): PMDoc => ({ type: "doc", content: [...LETTER.content.slice(0, 2), { type: FEE_TABLE, attrs: { rows } }, ...LETTER.content.slice(2)] });
const types = () => docOf(editor).content.map((n) => n.type);
const rowsIn = () => docOf(editor).content.find((n) => n.type === FEE_TABLE)?.attrs?.rows;

let root: Root | null = null;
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
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function Draft({ doc, variables }: { doc: PMDoc; variables: Record<string, string> }) {
  const [ready, setReady] = useState<Editor | null>(null);
  const [facts] = useState({ variables, recipients: [], roleLabels: {} });
  const onReady = useCallback((e: Editor | null) => {
    setReady(e);
    if (e) editor = e;
  }, []);
  return (
    <ShellContext.Provider value={{ notify: vi.fn() } as never}>
      <TooltipProvider>
        <DraftToolbar editor={ready} />
        <AgreementEditor doc={doc} facts={facts} onChange={() => {}} onReady={onReady} rearranges />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
async function open(doc: PMDoc, variables: Record<string, string> = {}) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(<Draft doc={doc} variables={variables} />));
  // The toolbar wakes with the editor's first change: a click in the text.
  await act(async () => void editor.commands.setTextSelection(3));
  await vi.waitFor(() => expect(button("Fee table").disabled).toBe(false));
}
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent!.trim()) === name)!;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const click = (name: string, within?: ParentNode) => act(() => button(name, within).click());
/** The nth box with this label in the dialog. */
const box = (label: string, n = 0) => {
  const found = [...dialog()!.querySelectorAll("label")].filter((l) => l.textContent!.startsWith(label))[n]!;
  return document.getElementById(found.htmlFor) as HTMLInputElement;
};
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const cells = (at: ParentNode = document) => [...at.querySelectorAll("table tr")].map((r) => [...r.children].map((c) => c.textContent));

describe("a fee table in a draft", () => {
  it("is filled in from the toolbar and put in the text, and one undo takes it out", async () => {
    await open(LETTER);
    const before = docOf(editor);
    click("Fee table");
    type(box("Service"), "Lease review");
    type(box("Price"), "$2,500");
    click("Add a service", dialog()!);
    type(box("Service", 1), "Filing");
    expect(dialog()!.textContent).toContain("Total $2,500.00");
    click("Add to the agreement", dialog()!);
    expect(dialog()).toBeNull();
    expect(types().filter((t) => t === FEE_TABLE)).toHaveLength(1);
    // The price left empty is kept as empty, and shows as something to fill in.
    expect(rowsIn()).toEqual([
      { service: "Lease review", detail: null, charge: "flat", cents: 250_000, quantity: 1 },
      { service: "Filing", detail: null, charge: "flat", cents: null, quantity: 1 },
    ]);
    act(() => void editor.commands.undo());
    expect(docOf(editor)).toEqual(before);
  });

  it("stays when something else is put in next, wherever the caret was left", async () => {
    // At the very end, with no text after it.
    for (const letter of [LETTER, markupToDoc("# Letter\n\nOur fees are below.")]) {
      await open(letter);
      act(() => void editor.commands.setTextSelection(editor.state.doc.content.size - 1));
      click("Fee table");
      type(box("Service"), "Advice");
      click("Add to the agreement", dialog()!);
      expect(editor.state.selection.empty).toBe(true);
      act(() => insertFieldAt(editor, "text", "client"));
      expect(types()).toContain(FEE_TABLE);
      act(() => void editor.commands.insertContent("typed"));
      expect(rowsIn()).toHaveLength(1);
      // Selected by a click, it isn't replaced either: a field goes on a line under it.
      let at = -1;
      editor.state.doc.forEach((n, pos) => void (n.type.name === FEE_TABLE && (at = pos)));
      act(() => void editor.commands.setNodeSelection(at));
      act(() => insertFieldAt(editor, "text", "client"));
      expect(rowsIn()).toHaveLength(1);
      const next = docOf(editor).content[types().indexOf(FEE_TABLE) + 1]!;
      expect(next.content!.map((n) => n.type)).toEqual(["agreementField"]);
      act(() => root!.unmount());
    }
  });

  it("says what's wrong by the row it's wrong in, and saves nothing until it's right", async () => {
    await open(LETTER);
    click("Fee table");
    click("Add to the agreement", dialog()!);
    expect(dialog()!.querySelector("[role=alert]")!.textContent).toBe("Add at least one service.");
    type(box("Price"), "a lot");
    click("Add to the agreement", dialog()!);
    expect(dialog()!.querySelector("[role=alert]")!.textContent).toBe("Say what this is for.");
    type(box("Service"), "Advice");
    click("Add to the agreement", dialog()!);
    expect(dialog()!.querySelector("[role=alert]")!.textContent).toBe("Enter the price like 450 or 450.00.");
    type(box("Price"), "-5");
    click("Add to the agreement", dialog()!);
    expect(dialog()!.querySelector("[role=alert]")).not.toBeNull();
    expect(types()).not.toContain(FEE_TABLE);
  });

  it("is changed where it stands: its rows moved, removed and repriced, in one undo", async () => {
    await open(withTable([REVIEW, HOURLY]));
    await vi.waitFor(() => expect(button("Edit fees")).toBeDefined());
    click("Edit fees");
    expect(box("Rate an hour").value).toBe("450.00");
    const rows = () => [...dialog()!.querySelectorAll("li")];
    click("Move up", rows()[1]);
    type(box("Rate an hour"), "475");
    click("Save", dialog()!);
    expect(rowsIn()).toEqual([{ ...HOURLY, cents: 47_500 }, REVIEW]);
    click("Edit fees");
    click("Remove", rows()[0]);
    click("Cancel", dialog()!);
    expect(rowsIn()).toHaveLength(2);
    act(() => void editor.commands.undo());
    expect(rowsIn()).toEqual([REVIEW, HOURLY]);
  });

  it("keeps its rows when it's copied, and what's pasted in their place is read, not trusted", async () => {
    await open(withTable([REVIEW, HOURLY]));
    const html = editor.getHTML();
    act(() => void editor.commands.setContent(html));
    expect(rowsIn()).toEqual([REVIEW, HOURLY]);
    act(() => void editor.commands.setContent(`<p>a</p><div data-agreement-fees='[{"service":"X","charge":"flat","cents":"9","total":1}]'>x</div>`));
    expect(rowsIn()).toEqual([{ service: "X", detail: null, charge: "flat", cents: null, quantity: 1 }]);
    act(() => void editor.commands.setContent(`<p>a</p><div data-agreement-fees='nonsense'>words</div>`));
    expect(types()).not.toContain(FEE_TABLE);
  });
});

describe("a fee table as it's read", () => {
  const read = (rows: FeeRow[], variables: Record<string, string>) => {
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<AgreementBody doc={withTable(rows)} variables={variables} recipients={[]} roleLabels={{}} draft={false} timeZone="UTC" />));
  };

  it("shows each price, what it comes to and the total, with its variables as their values", () => {
    read([REVIEW, HOURLY], { "Matter.Name": "the lease" });
    expect(cells()).toEqual([
      ["Service", "Price", "Amount"],
      ["Work on the leaseTwo rounds of changes", "Flat fee", "$2,500.00"],
      ["Court time", "$450.00 an hour", "As worked"],
      ["TotalWork by the hour is billed as it's done and isn't in this total.", "$2,500.00"],
    ]);
    expect(button("Edit fees")).toBeUndefined();
  });

  it("marks what's still to fill in, and has no total when it's all by the hour", () => {
    read([{ ...HOURLY, service: "Work on [Matter.Name]", cents: null }], {});
    expect(cells()).toEqual([["Service", "Price", "Amount"], ["Work on Matter.Name", "[price] an hour", "As worked"]]);
    expect(document.querySelector("[title='Matter.Name is empty']")).not.toBeNull();
  });
});
