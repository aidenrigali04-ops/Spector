// @vitest-environment jsdom
import { markupToDoc, readableBody, type PMDoc } from "@spector/core/agreements";
import { rewritePieces, type DocJSON, type RewriteTarget } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { act, createRef, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SelectionControl } from "../docs/selection-spector";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";
import { RewordCard } from "./reword-card";

/*
 * Docs' card for what's selected, as a draft agreement has it: it asks the agreement's own route, and "Use it" is the
 * lawyer's edit, with nothing left as a suggestion. The words put in are reword-at.test.ts; the card itself is
 * components/docs/selection-spector.test.tsx.
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));
const { default: AgreementEditor } = await import("./agreement-editor");
const { DraftToolbar } = await import("./draft-tools");

const DRAFT = markupToDoc("We will bill {{Client.Name}} each month.\n\n[[signature:client]]");
const VALUES = { "Client.Name": "Tidewell" };
const AGREEMENT = { id: "a1", recipients: [] };
const FACTS = { variables: VALUES, recipients: [], roleLabels: {} };
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const changed = vi.fn<(doc: PMDoc) => void>();
const settle = vi.fn(async () => true);
const control = createRef<SelectionControl>();
let root: Root;
let editor: Editor;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function Page() {
  const [ready, setReady] = useState<Editor | null>(null);
  const onReady = useCallback((e: Editor | null) => {
    setReady(e);
    if (e) editor = e;
  }, []);
  return (
    <ShellContext.Provider value={{ notify: vi.fn() } as never}>
      <TooltipProvider>
        <DraftToolbar editor={ready} onReword={(style) => control.current?.rewrite(style)} />
        <AgreementEditor doc={DRAFT} facts={FACTS} onChange={changed} onReady={onReady} />
        <RewordCard agreement={AGREEMENT} values={VALUES} editor={ready} control={control} editing readerId="u1" settle={settle} />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
const card = () => document.querySelector<HTMLElement>("[data-spector-card]");
const named = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => named(name)!.click());
const frames = () => act(async () => void (await new Promise((done) => setTimeout(done, 40))));
const line = () => (editor.getJSON() as PMDoc).content[0]!.content!.map((n) => n.text ?? `<${n.attrs?.key}>`).join("");
const selectFirst = async () => {
  await act(async () => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, editor.state.doc.firstChild!.nodeSize - 1))));
  await frames();
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetched);
  // What the route answers: the paragraph as it reads it, with the words changed.
  fetched.mockImplementation(async (_url, init) => {
    const { targets } = JSON.parse(init.body as string) as { targets: RewriteTarget[] };
    const read = rewritePieces(readableBody(editor.getJSON() as PMDoc, VALUES) as DocJSON, targets);
    if ("bar" in read) return Response.json({ error: read.bar }, { status: 409 });
    const pieces = read.pieces.map(({ text, ...piece }) => ({ ...piece, before: text, after: text.replace("each month", "monthly") }));
    return Response.json({ rewrite: { status: "rewritten", pieces, added: [], dropped: [] }, notRead: ["Harbor Point is another client, so their records weren't read for this."] });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Page />));
  editor.view.coordsAtPos = () => ({ left: 100, right: 100, top: 200, bottom: 220 });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("rewording what's selected in a draft", () => {
  it("asks the agreement's route once the text is saved, shows the change with its values, and puts it in only on Use it", async () => {
    expect(named("Reword what's selected")!.disabled).toBe(true);
    await selectFirst();
    expect(named("Reword what's selected")!.disabled).toBe(false);
    await act(async () => control.current!.rewrite("shorter"));
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/agreements/a1/reword");
    expect(card()!.textContent).toContain("Tidewell");
    expect(card()!.textContent).toContain("Harbor Point is another client");
    expect([line(), changed.mock.calls.length]).toEqual(["We will bill <Client.Name> each month.", 0]);
    expect(named("Suggest it")).toBeUndefined();
    // It says what the button does here, not what Docs' does.
    expect(card()!.textContent).toContain("Goes into the text as your own edit. Undo takes it back.");
    expect(card()!.textContent).not.toContain("suggestion");

    await click("Use it");
    // The editor's own change, which its save sends: nothing of it is a suggestion.
    expect(line()).toBe("We will bill <Client.Name> monthly.");
    expect(changed).toHaveBeenCalledExactlyOnceWith(editor.getJSON());
    expect(JSON.stringify(editor.getJSON())).not.toMatch(/insertion|deletion/);
    expect(card()).toBeNull();
    act(() => void editor.commands.undo());
    expect(line()).toBe("We will bill <Client.Name> each month.");
  });

  it("keeps the words to copy when the text moved on, and says so", async () => {
    await selectFirst();
    await act(async () => control.current!.rewrite("shorter"));
    act(() => void editor.commands.insertContentAt(4, "gladly "));
    await click("Use it");
    expect(card()!.textContent).toContain("The text changed since Spector read it");
    expect(card()!.textContent).toContain("monthly");
    expect(line()).toContain("gladly");
    expect(line()).toContain("each month");
  });

  it("asks nothing while the text couldn't be saved", async () => {
    settle.mockResolvedValueOnce(false);
    await selectFirst();
    await act(async () => control.current!.rewrite("shorter"));
    expect(card()!.textContent).toContain("Your latest changes aren't saved, so Spector can't read them.");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("says what it reads for a change in their own words", async () => {
    await selectFirst();
    await act(async () => control.current!.rewrite(null));
    expect(card()!.textContent).toContain("Spector reads this agreement and its client's own records, never the firm's notes.");
  });
});
