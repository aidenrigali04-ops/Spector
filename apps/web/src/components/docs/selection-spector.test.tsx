// @vitest-environment jsdom
import { numbered, para, rewritePieces, type DocJSON, type DocRewrite, type RewriteTarget } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { act, createRef, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { DOC_EXTENSIONS } from "./doc-body";
import { replaceDocument } from "./extensions/document";
import { suggestionsIn } from "./extensions/suggestions";
import { CHANGE_LABEL, SUGGEST_IT } from "./ask-fields";
import { FOUND_WORDS, OWN_WORDS, SELECTION_LABEL, SelectionSpector, type SelectionControl } from "./selection-spector";
import { textIndex } from "./text-index";

/*
 * Spector on what's selected: the button and its menu, what's sent, the card a rewrite comes back in, and that only
 * "Suggest it" changes the text. The words put in are rewrite-selection.test.ts; a browser's own part is e2e/docs-ai.spec.ts.
 */

type Props = ComponentProps<typeof SelectionSpector>;
const settle = vi.fn<Props["settle"]>(async () => null);
const onRead = vi.fn();
const onAsk = vi.fn();
const onWrite = vi.fn();
const onGoTo = vi.fn();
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
const rewrites = (edit: (words: string) => string, flags: Partial<Extract<DocRewrite, { status: "rewritten" }>> = {}) =>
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
        <SelectionSpector editor={editor} docId="d1" control={control} canRewrite onAsk={onAsk} onWrite={onWrite} onGoTo={onGoTo} quiet={false} author={me} settle={settle} onRead={onRead} onReturn={onReturn} {...over} />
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
const card = () => document.querySelector<HTMLElement>("[data-spector-card]");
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

describe("a change in one's own words", () => {
  const field = () => document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${CHANGE_LABEL}"]`)!;
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
      field().dispatchEvent(new Event("input", { bubbles: true }));
    });
  const enter = () => act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  const sent = () => JSON.parse(fetched.mock.lastCall![1].body as string) as Record<string, unknown>;
  const whole = { index: 0, start: 0, end: 27, text: "Provider shall give notice." };
  const own = async (words: string) => {
    await show();
    await select(...FIRST);
    await act(async () => control.current!.rewrite(null));
    await frames();
    await type(words);
    await enter();
  };
  const link = { kind: "agreement" as const, title: "Engagement letter", of: "Client Bellhaven", href: "/agreements/a1" };

  it("is asked for first, says what it's from and what to check, and goes in as a suggestion", async () => {
    rewrites((w) => w.replace("notice", "30 days' notice, by [NEEDED: how]"), { added: ["30"], from: [{ index: 1, label: "2.", text: "Fees are due monthly." }], records: [link], needed: ["how"] });
    await show();
    await select(...FIRST);
    await act(async () => control.current!.rewrite(null));
    await frames();
    expect(card()!.textContent).toContain(OWN_WORDS);
    expect(document.activeElement).toBe(field());
    expect(fetched).not.toHaveBeenCalled();
    expect(named("Change it")!.disabled).toBe(true);
    await type("  Make it 30 days ");
    await click("Change it");
    expect(sent()).toEqual({ words: ["Make it 30 days"], picks: [], targets: [whole] });
    expect(card()!.textContent).toContain("Make it 30 days");
    expect(card()!.textContent).toContain("Left blank for you: how");
    expect(card()!.textContent).toContain("Check these. They aren't in your text, in what you asked for or in what this is from: 30");
    expect(card()!.querySelector<HTMLAnchorElement>("a")!.getAttribute("href")).toBe("/agreements/a1");
    await act(async () => [...card()!.querySelectorAll("button")].find((b) => b.textContent!.includes("2."))!.click());
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ index: 1 }));
    expect(suggestionsIn(editor.state.doc)).toHaveLength(0);
    await click(SUGGEST_IT);
    expect(suggestionsIn(editor.state.doc)).toHaveLength(1);
    expect(card()).toBeNull();
  });

  it("is changed again from what came back, with what was asked before; each stays a click away", async () => {
    await own("Say must");
    expect(sent()).toMatchObject({ words: ["Say must"] });
    rewrites(() => "Provider must notify.");
    await type("Shorter, please");
    await enter();
    expect(sent()).toEqual({ words: ["Say must", "Shorter, please"], picks: [], draft: ["Provider must give notice."], targets: [whole] });
    expect(card()!.textContent).toContain("2 of 2");
    await click("The draft before");
    expect(card()!.querySelector("ins")!.textContent).toBe("must");
    await click(SUGGEST_IT);
    expect(words()).toContain("must");
    expect(words()).not.toContain("notify");
  });

  it("changes one of the menu's rewrites too", async () => {
    await show();
    await select(...FIRST);
    await rewrite("formal");
    await type("Keep it to one line");
    await enter();
    expect(sent()).toEqual({ style: "formal", words: ["Keep it to one line"], picks: [], draft: ["Provider must give notice."], targets: [whole] });
    // Tried again, it's that change again.
    await click("Try again");
    expect(sent()).toMatchObject({ words: ["Keep it to one line"], draft: ["Provider must give notice."] });
    expect(card()!.textContent).toContain("3 of 3");
  });

  it("starts over when the text it was made from has changed", async () => {
    await own("Say must");
    act(() => void editor.commands.insertContentAt(10, "x"));
    fetched.mockClear();
    await type("Shorter");
    await enter();
    expect(fetched).not.toHaveBeenCalled();
    expect(card()!.textContent).toContain("The text changed since Spector read it");
    await click("Try again");
    expect(sent()).toMatchObject({ words: ["Say must"] });
    expect(sent().draft).toBeUndefined();
    expect(card()!.textContent).not.toContain("of 2");
  });

  it("isn't changed again from a draft of the old text when that try failed", async () => {
    await own("Say must");
    act(() => void editor.commands.insertContentAt(10, "x"));
    fetched.mockImplementation(async () => Response.json({ error: "Try again." }, { status: 502 }));
    await click("Try again");
    fetched.mockClear();
    await type("Shorter");
    await enter();
    expect(fetched).not.toHaveBeenCalled();
    expect(card()!.textContent).toContain("The text changed since Spector read it");
  });

  it("hands on what was brought in for the new text, and not for the draft before it", async () => {
    await own("Say must");
    expect(control.current!.holds()).toBe(true);
    await click("Change the request");
    await type("Add a late fee clause");
    fetched.mockImplementation(async () => Response.json({ results: { document: [{ id: "d9", label: "Demand letter", detail: null }] } }));
    await click("Bring in a client, matter or document (@)");
    await frames();
    await act(async () => document.querySelector<HTMLElement>("[role=option]")!.click());
    says({ status: "declined", why: "That's a new clause.", write: true });
    await enter();
    expect(card()!.textContent).toContain("It takes the place of the draft here.");
    await click("Write it after this");
    expect(onWrite).toHaveBeenCalledExactlyOnceWith({ request: "Add a late fee clause", picks: [{ kind: "document", id: "d9", label: "Demand letter" }], at: 28 });
  });

  it("hands a request for new text to Help me write, for the place after the selection", async () => {
    says({ status: "declined", why: "That's a new clause.", write: true });
    await own("Add a late fee clause");
    expect(card()!.textContent).toContain("That's a new clause.");
    // What was typed is still there to change.
    expect(field().value).toBe("Add a late fee clause");
    await click("Write it after this");
    expect(onWrite).toHaveBeenCalledExactlyOnceWith({ request: "Add a late fee clause", picks: [], at: 28 });
    expect(card()).toBeNull();
    // Not where Help me write is off.
    onWrite.mockClear();
    await show({ onWrite: null });
    await select(...FIRST);
    await act(async () => control.current!.rewrite(null));
    await frames();
    await type("Add a late fee clause");
    await enter();
    expect(named("Write it after this")).toBeUndefined();
  });

  it("stops with what was typed kept, and says what wasn't read", async () => {
    let answer!: (response: Response) => void;
    fetched.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await own("Match the lease");
    expect(card()!.textContent).toContain("Changing it…");
    await click("Stop");
    expect(field().value).toBe("Match the lease");
    await act(async () => answer(Response.json({ rewrite: { status: "unchanged" }, revision: 7 })));
    expect(card()!.textContent).not.toContain("It already reads that way");
    fetched.mockResolvedValue(Response.json({ rewrite: { status: "unchanged" }, revision: 7, notRead: ["A document you brought in isn't available any more, so it wasn't read."] }));
    await click("Change it");
    expect(card()!.textContent).toContain("It already reads that way");
    expect(card()!.textContent).toContain("isn't available any more");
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
    expect(items()).toEqual(["In your own words", "More protective", "Plainer", "Shorter", "More formal", "Tighten", "Expand", "Explain", "Ask about this"]);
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

describe("a change asked for beside the document", () => {
  const picks = [{ kind: "client" as const, id: "c1", label: "Ridgeway Holdings LLC" }];

  it("is made at once to every passage it's for, each with its number, and is undone in one step", async () => {
    act(() => void editor.commands.setContent({ type: "doc", content: [numbered(["Provider shall give notice.", "Fees are due monthly.", "Tenant shall pay."])] }));
    await show();
    const spots = [0, 2].map((i) => {
      const { pos, start, end } = textIndex(editor.state.doc).blocks[i]!;
      return { from: pos, to: pos + end - start };
    });
    await act(async () => control.current!.change({ request: "Say must for shall", picks, spots, found: true }));
    expect(JSON.parse(fetched.mock.lastCall![1].body as string)).toEqual({
      words: ["Say must for shall"],
      picks: [{ kind: "client", id: "c1" }],
      targets: [{ index: 0, start: 0, end: 27, text: "Provider shall give notice." }, { index: 2, start: 0, end: 17, text: "Tenant shall pay." }],
    });
    expect(card()!.getAttribute("aria-label") ?? card()!.textContent).toContain(FOUND_WORDS);
    expect([...card()!.querySelectorAll("[data-rewrite-piece]")].map((p) => p.textContent)).toEqual(["1.Provider shallmust give notice.", "3.Tenant shallmust pay."]);
    await click(SUGGEST_IT);
    expect(suggestionsIn(editor.state.doc)).toHaveLength(2);
    act(() => void editor.commands.undo());
    expect(suggestionsIn(editor.state.doc)).toHaveLength(0);
  });

  it("finds its text again when someone's newer save takes the document's place", async () => {
    await show();
    await act(async () => control.current!.change({ request: "Say must for shall", picks: [], spots: [{ from: 1, to: 28 }], found: true }));
    const newer = (...lines: string[]) => act(() => replaceDocument(editor, { type: "doc", content: lines.map((line) => para(line)) }, { emitUpdate: false }));
    newer("Fees are due monthly.", "A new line.", "Provider shall give notice.");
    await click(SUGGEST_IT);
    expect(suggestionsIn(editor.state.doc)).toHaveLength(1);
    expect(words()).toBe("Fees are due monthly.\nA new line.\nProvider shallmust give notice.");
    // Its own words changed: there's nothing to put it on.
    newer("Provider shall give notice.");
    await act(async () => control.current!.change({ request: "Say must for shall", picks: [], spots: [{ from: 1, to: 28 }], found: true }));
    newer("Provider shall give written notice.");
    await click(SUGGEST_IT);
    expect(suggestionsIn(editor.state.doc)).toHaveLength(0);
    expect(card()!.textContent).toContain("The text changed since Spector read it");
  });

  it("keeps what was selected as what's selected, and is put away for another card", async () => {
    await show();
    await act(async () => control.current!.change({ request: "Say must for shall", picks: [], spots: [{ from: 1, to: 28 }], found: false }));
    expect(card()!.textContent).toContain(OWN_WORDS);
    expect(control.current!.holds()).toBe(true);
    await act(async () => control.current!.putAway());
    expect(card()).toBeNull();
    expect(control.current!.holds()).toBe(false);
    expect(onReturn).not.toHaveBeenCalled();
  });

  it("stays shut while Help me write has something in it", async () => {
    const clear = vi.fn(() => false);
    await show({ clear });
    await rewrite(null);
    expect(card()).toBeNull();
    clear.mockReturnValue(true);
    await rewrite(null);
    expect(card()).not.toBeNull();
  });
});
