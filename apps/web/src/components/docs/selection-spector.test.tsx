// @vitest-environment jsdom
import { para, rewritePieces, type DocJSON, type DocRewrite, type RewriteTarget } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { act, createRef, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { DOC_EXTENSIONS } from "./doc-body";
import { suggestionsIn } from "./extensions/suggestions";
import { SELECTION_LABEL, SelectionSpector, SUGGEST_IT, type SelectionControl } from "./selection-spector";

/*
 * Spector on what's selected: the button and its menu, what's sent, the card a rewrite comes back in, and that only
 * "Suggest it" changes the text. The words put in are rewrite-selection.test.ts; a browser's own part is e2e/docs-ai.spec.ts.
 */

type Props = ComponentProps<typeof SelectionSpector>;
const settle = vi.fn<Props["settle"]>(async () => null);
const onRead = vi.fn();
const onAsk = vi.fn();
const onReturn = vi.fn();
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const control = createRef<SelectionControl>();
const me = { id: "p1", name: "Dana Okafor" };
let root: Root;
let editor: Editor;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

/** What the server answers: the selection's own words, with `edit` done to each piece. */
const rewrites = (edit: (words: string) => string, flags: { added?: string[]; dropped?: string[] } = {}) =>
  fetched.mockImplementation(async (_url, init) => {
    const { targets } = JSON.parse(init.body as string) as { targets: RewriteTarget[] };
    const read = rewritePieces(editor.getJSON() as DocJSON, targets);
    if ("bar" in read) return Response.json({ error: "The text changed before Spector could read it. Select it again." }, { status: 409 });
    const pieces = read.pieces.map(({ text, ...piece }) => ({ ...piece, before: text, after: edit(text) }));
    return Response.json({ rewrite: { status: "rewritten", pieces, added: [], dropped: [], ...flags }, revision: 7 });
  });
const says = (rewrite: DocRewrite) => fetched.mockResolvedValue(Response.json({ rewrite, revision: 7 }));

beforeEach(() => {
  vi.clearAllMocks();
  settle.mockResolvedValue(null);
  vi.stubGlobal("fetch", fetched);
  const desk = document.body.appendChild(document.createElement("div"));
  editor = new Editor({ element: desk, extensions: DOC_EXTENSIONS, content: { type: "doc", content: [para("Provider shall give notice."), para("Fees are due monthly.")] } });
  // jsdom lays nothing out.
  editor.view.coordsAtPos = () => ({ left: 100, right: 100, top: 200, bottom: 220 });
  rewrites((words) => words.replace("shall", "must"));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const show = (over: Partial<Props> = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <SelectionSpector editor={editor} docId="d1" control={control} canRewrite onAsk={onAsk} quiet={false} author={me} settle={settle} onRead={onRead} onReturn={onReturn} {...over} />
      </TooltipProvider>,
    ),
  );
const frames = () => act(async () => void (await new Promise((done) => setTimeout(done, 40))));
const select = async (from: number, to: number) => {
  await act(async () => {
    editor.view.focus();
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
  });
  await frames();
};
const rewrite = (style: Parameters<SelectionControl["rewrite"]>[0] = "plainer") => act(async () => control.current!.rewrite(style));
const card = () => document.querySelector<HTMLElement>("[data-rewrite-card]");
const named = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => named(name)!.click());
const words = () => editor.getText({ blockSeparator: "\n" });
const FIRST = [1, 28] as const;

describe("a rewrite", () => {
  it("saves first, shows what would change, and changes the text only once it's accepted, as a suggestion", async () => {
    await show();
    await select(...FIRST);
    const before = editor.state.doc;
    await rewrite();
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/rewrite");
    expect(JSON.parse(fetched.mock.lastCall![1].body as string)).toEqual({ style: "plainer", targets: [{ index: 0, start: 0, end: 27, text: "Provider shall give notice." }] });
    expect(onRead).toHaveBeenCalledExactlyOnceWith(7);
    expect([card()!.querySelector("del")!.textContent, card()!.querySelector("ins")!.textContent]).toEqual(["shall", "must"]);
    expect(editor.state.doc.eq(before)).toBe(true);

    await click(SUGGEST_IT);
    expect(suggestionsIn(editor.state.doc)).toHaveLength(1);
    expect(words()).toContain("shall");
    expect(words()).toContain("must");
    expect(card()).toBeNull();
    expect(onReturn).toHaveBeenCalledOnce();
  });

  it("follows its text when something is typed above it, and says so when the text itself changed", async () => {
    await show();
    await select(...FIRST);
    await rewrite();
    act(() => void editor.commands.insertContentAt(0, { type: "paragraph", content: [{ type: "text", text: "New first line." }] }));
    await click(SUGGEST_IT);
    expect(suggestionsIn(editor.state.doc)).toHaveLength(1);

    act(() => void editor.commands.setContent({ type: "doc", content: [para("Provider shall give notice.")] }));
    await select(...FIRST);
    await rewrite();
    act(() => void editor.commands.insertContentAt(10, "x"));
    await click(SUGGEST_IT);
    expect(card()!.textContent).toContain("The text changed since Spector read it");
    expect(suggestionsIn(editor.state.doc)).toHaveLength(0);
    await click("Try again");
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(named(SUGGEST_IT)).toBeDefined();
  });

  it("names what it added and what it left out", async () => {
    rewrites((w) => `${w.replace("notice", "30 days' notice")}`, { added: ["30"], dropped: ["Section 4"] });
    await show();
    await select(...FIRST);
    await rewrite("protective");
    expect(card()!.textContent).toContain("Not in your text before: 30");
    expect(card()!.textContent).toContain("Left out: Section 4");
  });

  it("stops with Stop and with Escape, and a late answer is dropped", async () => {
    let answer!: (response: Response) => void;
    fetched.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await show();
    await select(...FIRST);
    await rewrite();
    expect(card()!.textContent).toContain("Rewriting…");
    const { signal } = fetched.mock.lastCall![1];
    await act(async () => void card()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(signal!.aborted).toBe(true);
    expect(card()).toBeNull();
    await act(async () => answer(Response.json({ rewrite: { status: "unchanged" }, revision: 7 })));
    expect(card()).toBeNull();
    await rewrite();
    await click("Stop");
    expect(card()).toBeNull();
    expect(onReturn).toHaveBeenCalledTimes(2);
  });

  it("says why there's none to show", async () => {
    await show();
    await select(...FIRST);
    for (const [reply, said] of [
      [{ status: "unchanged" }, "It already reads that way"],
      [{ status: "unusable" }, "lost a name, a field or a footnote"],
      [{ status: "refused" }, "couldn't rewrite this"],
      [{ status: "declined", why: "The passage doesn't show which party our client is." }, "which party our client is"],
    ] as [DocRewrite, string][]) {
      says(reply);
      await rewrite("protective");
      expect(card()!.textContent).toContain(said);
      expect(named(SUGGEST_IT)).toBeUndefined();
    }
    fetched.mockResolvedValue(Response.json({ error: "You've reached today's limit for Spector. Try again tomorrow." }, { status: 429 }));
    await rewrite();
    expect(card()!.textContent).toContain("today's limit");
    settle.mockResolvedValue("Your latest changes aren't saved yet.");
    fetched.mockClear();
    await rewrite();
    expect(card()!.textContent).toContain("aren't saved yet");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("can't go in while the document can't be edited", async () => {
    await show();
    await select(...FIRST);
    await rewrite();
    await show({ canRewrite: false });
    expect(named(SUGGEST_IT)!.disabled).toBe(true);
    expect(card()!.textContent).toContain("You can't edit this document right now.");
  });
});

describe("the button by the selection", () => {
  const open = () =>
    act(async () => {
      named(SELECTION_LABEL)!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
      await new Promise((done) => setTimeout(done));
    });
  const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].map((i) => i.textContent);

  it("is there while words are selected, and offers the rewrites, Explain and Ask about this", async () => {
    await show();
    expect(named(SELECTION_LABEL)).toBeUndefined();
    await select(...FIRST);
    await open();
    expect(items()).toEqual(["More protective", "Plainer", "Shorter", "More formal", "Tighten", "Expand", "Explain", "Ask about this"]);
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].at(-2)!.click());
    expect(onAsk).toHaveBeenCalledExactlyOnceWith("explain");
    await select(5, 5);
    expect(named(SELECTION_LABEL)).toBeUndefined();
  });

  it("leaves the keyboard with what was picked, and gives it back to the text when nothing was", async () => {
    await show();
    for (const name of ["Ask about this", "Plainer"]) {
      await select(...FIRST);
      await open();
      await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === name)!.click());
      await frames();
      expect(items()).toEqual([]);
      expect(onReturn, name).not.toHaveBeenCalled();
    }
    expect(document.activeElement).toBe(card());
    await click("Discard");
    onReturn.mockClear();
    await select(...FIRST);
    await open();
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await frames();
    expect(items()).toEqual([]);
    expect(onReturn).toHaveBeenCalledOnce();
  });

  it("only explains for someone who can't edit, and isn't there on a phone or with everything off", async () => {
    await show({ canRewrite: false });
    await select(...FIRST);
    await open();
    expect(items()).toEqual(["Explain", "Ask about this"]);
    await show({ quiet: true });
    expect(named(SELECTION_LABEL)).toBeUndefined();
    await show({ canRewrite: false, onAsk: null });
    expect(named(SELECTION_LABEL)).toBeUndefined();
  });
});
