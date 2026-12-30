// @vitest-environment jsdom
import { para, type DocWriting } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { act, Activity, createRef, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { DOC_EXTENSIONS } from "./doc-body";
import { replaceDocument } from "./extensions/document";
import { acceptAllSuggestions, Suggesting, suggestionsIn } from "./extensions/suggestions";
import { CHANGE_LABEL } from "./ask-fields";
import { HELP_ME_WRITE, HelpMeWrite, REQUEST_LABEL, type WriteControl } from "./help-me-write";

/*
 * Help me write's card: what's sent, what comes back and how it's changed, and that only "Suggest it" changes the
 * document. Where the text goes is write-at.test.ts; a browser's own part is e2e/docs-ai.spec.ts.
 */

type Props = ComponentProps<typeof HelpMeWrite>;
const settle = vi.fn<Props["settle"]>(async () => null);
const onRead = vi.fn();
const onGoTo = vi.fn();
const onReturn = vi.fn();
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const control = createRef<WriteControl>();
let root: Root;
let editor: Editor;

const FEE: DocWriting = {
  status: "written",
  blocks: [{ kind: "paragraph", text: "A late charge of [NEEDED: the rate] is due after 10 days." }],
  from: [{ index: 1, label: "4.", text: "Rent is due monthly." }],
  records: [{ kind: "agreement", title: "Engagement letter", of: "Client Bellhaven", href: "/agreements/a1" }],
  needed: ["the rate"],
  unsure: ["10"],
};
const wrote = (text: string): DocWriting => ({ status: "written", blocks: [{ kind: "paragraph", text }], from: [], records: [], needed: [], unsure: [] });
const says = (writing: DocWriting, notRead: string[] = []) => fetched.mockImplementationOnce(async () => Response.json({ writing, revision: 7, notRead }));
const sent = () => JSON.parse(fetched.mock.lastCall![1].body as string) as Record<string, unknown>;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.resetAllMocks();
  settle.mockResolvedValue(null);
  vi.stubGlobal("fetch", fetched);
  const desk = document.body.appendChild(document.createElement("div"));
  editor = new Editor({
    element: desk,
    extensions: [...DOC_EXTENSIONS, Suggesting.configure({ author: () => ({ id: "p1", name: "Dana Okafor" }) })],
    content: { type: "doc", content: [para("Rent is due monthly."), para(""), para("Signed.")] },
  });
  // jsdom lays nothing out.
  editor.view.coordsAtPos = () => ({ left: 100, right: 100, top: 200, bottom: 220 });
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
        <HelpMeWrite editor={editor} docId="d1" control={control} canWrite quiet={false} settle={settle} onRead={onRead} onGoTo={onGoTo} onReturn={onReturn} {...over} />
      </TooltipProvider>,
    ),
  );
const frames = () => act(async () => void (await new Promise((done) => setTimeout(done, 40))));
const caretAt = async (pos: number) => {
  await act(async () => {
    editor.view.focus();
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
  });
  await frames();
};
const card = () => document.querySelector<HTMLElement>("[data-spector-card]");
const written = () => document.querySelector<HTMLElement>("[data-written]");
const named = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => named(name)!.click());
const field = (label: string) => document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
const type = (label: string, text: string) =>
  act(async () => {
    const el = field(label);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, text);
    el.setSelectionRange(text.length, text.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const words = () => editor.getText({ blockSeparator: "|" }).replace(/\u200B/g, "");
const BLANK = 23;
const ask = async (request: string) => {
  await caretAt(BLANK);
  await act(async () => control.current!.open());
  await frames();
  await type(REQUEST_LABEL, request);
  await press(field(REQUEST_LABEL), "Enter");
};

describe("a request", () => {
  it("saves first, says where it goes, and shows what came back without changing the document", async () => {
    says(FEE, ["Agreements couldn't be read right now."]);
    await show();
    const before = editor.state.doc;
    await ask("A late fee clause");
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/write");
    expect(sent()).toEqual({ request: "A late fee clause", after: 1, picks: [] });
    expect(onRead).toHaveBeenCalledExactlyOnceWith(7);
    expect(written()!.textContent).toBe("A late charge of [NEEDED: the rate] is due after 10 days.");
    expect(written()!.querySelector("mark")!.textContent).toBe("[NEEDED: the rate]");
    const said = card()!.textContent;
    expect(said).toContain("Left blank for you: the rate");
    expect(said).toContain("Check these. They aren't in what you asked for or in what this is from: 10");
    expect(said).toContain("Agreements couldn't be read right now.");
    expect(card()!.querySelector("a")!.getAttribute("href")).toBe("/agreements/a1");
    await click("Go to 4. Rent is due monthly.");
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(FEE.status === "written" && FEE.from[0]);
    expect(editor.state.doc.eq(before)).toBe(true);
  });

  it("made elsewhere is written at once for the place it's for, whatever was open here", async () => {
    says(wrote("An older draft."));
    await show();
    await ask("Something else");
    says(wrote("A late charge is due."));
    await caretAt(BLANK);
    await act(async () => control.current!.open({ request: "A late fee clause", picks: [{ kind: "client", id: "c1", label: "Bellhaven" }], at: 5 }));
    expect(sent()).toEqual({ request: "A late fee clause", after: 0, picks: [{ kind: "client", id: "c1" }] });
    expect(written()!.textContent).toBe("A late charge is due.");
    expect(card()!.textContent).not.toContain("of 2");
    await click("Suggest it");
    expect(words()).toBe("Rent is due monthly.|A late charge is due.||Signed.");
  });

  it("goes in as one suggestion where it was asked for, and the next one starts empty", async () => {
    says(wrote("A late charge is due."));
    await show();
    await ask("A late fee clause");
    // Typed above it meanwhile, and the caret somewhere else.
    await act(async () => void editor.commands.insertContentAt(1, "All "));
    await caretAt(editor.state.doc.content.size - 1);
    await click("Suggest it");
    expect(suggestionsIn(editor.state.doc)).toHaveLength(1);
    // In the blank line's place, once it's accepted.
    await act(async () => void acceptAllSuggestions(editor));
    expect(words()).toBe("All Rent is due monthly.|A late charge is due.|Signed.");
    expect(card()).toBeNull();
    expect(onReturn).toHaveBeenCalledOnce();
    await act(async () => control.current!.open());
    expect(field(REQUEST_LABEL).value).toBe("");
    expect(named("Back to the draft")).toBeUndefined();
  });

  it("is changed as they ask, each draft kept to go back to", async () => {
    says(wrote("One."));
    await show();
    await ask("A late fee clause");
    says(wrote("Two."));
    await click("Shorter");
    expect(sent()).toEqual({ request: "A late fee clause", after: 1, picks: [], redo: { draft: [{ kind: "paragraph", text: "One." }], earlier: [], change: "Make it shorter." } });
    says(wrote("Three."));
    await type(CHANGE_LABEL, "add a grace period");
    await press(field(CHANGE_LABEL), "Enter");
    // What was asked for before it still stands, and the box is empty for the next one.
    expect(sent()).toMatchObject({ redo: { draft: [{ text: "Two." }], earlier: ["Make it shorter."], change: "add a grace period" } });
    expect(field(CHANGE_LABEL).value).toBe("");
    // The same again: the change to "Two.", not to its answer.
    says(wrote("Four."));
    await click("Try again");
    expect(sent()).toMatchObject({ redo: { draft: [{ text: "Two." }], change: "add a grace period" } });
    expect(card()!.textContent).toContain("4 of 4");
    await click("The draft before");
    expect(written()!.textContent).toBe("Three.");
    // One that can't be made leaves what's there, and says why.
    says({ status: "declined", why: "Say how long the grace period is." });
    await click("More formal");
    expect(written()!.textContent).toBe("Three.");
    expect(card()!.textContent).toContain("Say how long the grace period is.");
    await click("Suggest it");
    expect(words()).toContain("|Three.|");
  });

  it("is still there after it's closed, with its draft, and Escape closes it", async () => {
    says(wrote("One."));
    await show();
    await ask("A late fee clause");
    expect(control.current!.holds()).toBe(true);
    await press(card()!, "Escape");
    expect(card()).toBeNull();
    expect(control.current!.holds()).toBe(false);
    expect(onReturn).toHaveBeenCalledOnce();
    await act(async () => control.current!.open());
    expect(field(REQUEST_LABEL).value).toBe("A late fee clause");
    await click("Back to the draft");
    expect(written()!.textContent).toBe("One.");
    await click("Change the request");
    says(wrote("Another."));
    await type(REQUEST_LABEL, "A notice clause");
    await click("Write");
    expect(sent()).toEqual({ request: "A notice clause", after: 1, picks: [] });
    expect(card()!.textContent).not.toContain("of 2");
  });

  it("shows each draft under what it was asked for, a request stopped since or not", async () => {
    says(wrote("One."));
    await show();
    await ask("A late fee clause");
    await click("Change the request");
    await type(REQUEST_LABEL, "A notice clause");
    fetched.mockImplementationOnce(() => new Promise(() => {}));
    await click("Write");
    await click("Stop");
    await click("Back to the draft");
    expect(card()!.textContent).toContain("A late fee clause");
    expect(card()!.textContent).not.toContain("A notice clause");
    says(wrote("Two."));
    await click("Shorter");
    expect(sent()).toMatchObject({ request: "A late fee clause", redo: { draft: [{ text: "One." }] } });
  });

  it("keeps the keyboard on the card while it works and after", async () => {
    says(wrote("One."));
    await show();
    await ask("A late fee clause");
    fetched.mockImplementationOnce(() => new Promise(() => {}));
    await type(CHANGE_LABEL, "add a grace period");
    field(CHANGE_LABEL).focus();
    await press(field(CHANGE_LABEL), "Enter");
    expect(card()!.contains(document.activeElement)).toBe(true);
    named("Stop")!.focus();
    await click("Stop");
    expect(card()!.contains(document.activeElement)).toBe(true);
  });

  it("finds its place in newer text, and says so when that's gone", async () => {
    says(wrote("New."));
    await show();
    await ask("A late fee clause");
    const newer = (...lines: string[]) => act(async () => void replaceDocument(editor, { type: "doc", content: lines.map((l) => para(l)) }, { emitUpdate: false }));
    await newer("Title.", "Rent is due monthly.", "", "Signed.");
    await click("Suggest it");
    await act(async () => void acceptAllSuggestions(editor));
    expect(words()).toBe("Title.|Rent is due monthly.|New.|Signed.");
    says(wrote("Again."));
    await caretAt(3);
    await act(async () => control.current!.open());
    await type(REQUEST_LABEL, "A notice clause");
    await click("Write");
    await newer("Something else.");
    await click("Suggest it");
    expect(words()).toBe("Something else.");
    expect(card()!.textContent).toContain("isn't there any more");
    // From a new place, its draft is still there.
    await act(async () => control.current!.open());
    await click("Back to the draft");
    await click("Suggest it");
    expect(words()).toContain("Again.");
  });

  it("isn't waited for once the page was left", async () => {
    fetched.mockImplementationOnce(() => new Promise(() => {}));
    await show();
    await ask("A late fee clause");
    const page = (mode: "visible" | "hidden") =>
      act(async () =>
        root.render(
          <TooltipProvider>
            <Activity mode={mode}>
              <HelpMeWrite editor={editor} docId="d1" control={control} canWrite quiet={false} settle={settle} onRead={onRead} onGoTo={onGoTo} onReturn={onReturn} />
            </Activity>
          </TooltipProvider>,
        ),
      );
    await page("visible");
    await act(async () => control.current!.open());
    await type(REQUEST_LABEL, "A late fee clause");
    fetched.mockImplementationOnce(() => new Promise(() => {}));
    await click("Write");
    expect(card()!.textContent).toContain("Writing…");
    await page("hidden");
    await page("visible");
    expect(card()!.textContent).not.toContain("Writing…");
    expect(field(REQUEST_LABEL).value).toBe("A late fee clause");
  });

  it("can be stopped, and a late answer to it is dropped", async () => {
    let answer!: (r: Response) => void;
    fetched.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    await show();
    await ask("A late fee clause");
    expect(card()!.textContent).toContain("Writing…");
    const { signal } = fetched.mock.lastCall![1];
    await click("Stop");
    expect(signal!.aborted).toBe(true);
    await act(async () => answer(Response.json({ writing: wrote("Late."), revision: 7 })));
    expect(written()).toBeNull();
    expect(field(REQUEST_LABEL).value).toBe("A late fee clause");
  });

  it("says what went wrong, and sends nothing when what's typed couldn't be saved", async () => {
    await show();
    settle.mockResolvedValueOnce("Your latest changes aren't saved yet.");
    await ask("A late fee clause");
    expect(fetched).not.toHaveBeenCalled();
    expect(card()!.textContent).toContain("Your latest changes aren't saved yet.");
    fetched.mockResolvedValueOnce(Response.json({ error: "That's today's limit." }, { status: 429 }));
    await click("Write");
    expect(card()!.textContent).toContain("That's today's limit.");
    fetched.mockRejectedValueOnce(new TypeError("offline"));
    await click("Write");
    expect(card()!.textContent).toContain("Spector couldn't be reached.");
    says({ status: "too_long" });
    await click("Write");
    expect(card()!.textContent).toContain("too long for Spector to read at once");
  });
});

describe("bringing something in", () => {
  const RECORDS = { results: { client: [{ id: "c1", label: "Ridgeway Holdings LLC", detail: null }], person: [{ id: "p9", label: "Elena Voss", detail: null }], document: [{ id: "d9", label: "Master lease", detail: "Ridgeway" }] } };

  it("is a client, a matter or a document found with @, named in the request and sent with it", async () => {
    fetched.mockImplementation(async (url) => (url.startsWith("/api/docs/mentions") ? Response.json(RECORDS) : Response.json({ writing: wrote("Done."), revision: 7 })));
    await show();
    await caretAt(BLANK);
    await act(async () => control.current!.open());
    await frames();
    await type(REQUEST_LABEL, "Rent as in ");
    await type(REQUEST_LABEL, "Rent as in @");
    await frames();
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual(["Ridgeway Holdings LLCClient", "Master leaseDocument · Ridgeway"]);
    await act(async () => (options[1] as HTMLElement).click());
    expect(field(REQUEST_LABEL).value).toBe("Rent as in Master lease");
    expect(document.querySelector('[aria-label="Brought in"]')!.textContent).toContain("Master lease");
    await click("Write");
    expect(sent()).toMatchObject({ request: "Rent as in Master lease", picks: [{ kind: "document", id: "d9" }] });
    await click("Change the request");
    await click("Take out Master lease");
    expect(document.querySelector('[aria-label="Brought in"]')).toBeNull();
  });
});

describe("the button by a blank line", () => {
  it("is there on a blank line of the page, and opens the card", async () => {
    await show();
    await caretAt(BLANK);
    expect(named(HELP_ME_WRITE)).toBeDefined();
    await click(HELP_ME_WRITE);
    expect(field(REQUEST_LABEL)).toBeDefined();
    expect(named(HELP_ME_WRITE)).toBeUndefined();
  });

  it("isn't beside a line with words, or where this person can't write or is on a phone", async () => {
    await show();
    await caretAt(3);
    expect(named(HELP_ME_WRITE)).toBeUndefined();
    await caretAt(BLANK);
    await show({ quiet: true });
    expect(named(HELP_ME_WRITE)).toBeUndefined();
    await show({ canWrite: false });
    expect(named(HELP_ME_WRITE)).toBeUndefined();
  });

  it("stays shut while Spector's other card has something in it, and opens for what that card hands it", async () => {
    const clear = vi.fn(() => false);
    await show({ clear });
    await act(async () => control.current!.open());
    expect(card()).toBeNull();
    clear.mockReturnValue(true);
    await act(async () => control.current!.open());
    expect(card()).not.toBeNull();
    await act(async () => control.current!.putAway());
    clear.mockReset().mockReturnValue(false);
    says(wrote("One."));
    await act(async () => control.current!.open({ request: "A late fee clause", picks: [], at: 22 }));
    expect(card()).not.toBeNull();
    expect(clear).not.toHaveBeenCalled();
  });
});
