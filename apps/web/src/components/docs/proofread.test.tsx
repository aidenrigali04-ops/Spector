// @vitest-environment jsdom
import { bodyText, doc, para, proofPart, type DocFix, type DocJSON, type DocProof, type ProofLook } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { AssistantPanel, DOC_PROMPTS } from "./assistant-panel";
import { DOC_EXTENSIONS } from "./doc-body";
import { PROOFREAD, PROOFREAD_REST } from "./proofread";

/* A proofread in Spector's panel, over a real editor: asked for three ways, each slip fixed or left, and the list keeping up with the text. */

type Props = ComponentProps<typeof AssistantPanel>;
const LETTER = doc(para("We will send a invoice each month."), para("Pay it on reciept."), para("Either you nor the firm may assign it."));
const slip = (was: string, now: string, look?: ProofLook): DocFix => {
  const piece = proofPart(LETTER).pieces.find((p) => p.text.includes(was))!;
  const start = piece.text.indexOf(was);
  return { index: piece.index, start, end: start + was.length, was, now, before: piece.text.slice(0, start), after: piece.text.slice(start + was.length), ...(look ? { look } : {}) };
};
const FOUND: DocProof = { status: "checked", fixes: [slip("a invoice", "an invoice"), slip("reciept", "receipt"), slip("Either", "Neither", "meaning")], next: null, skipped: [] };

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onShow = vi.fn();
const onClose = vi.fn();
let editor: Editor;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
const comes = (proof: DocProof) => fetched.mockResolvedValueOnce(Response.json({ proof, revision: 7 }));
beforeEach(() => {
  vi.clearAllMocks();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  editor = new Editor({ extensions: DOC_EXTENSIONS, content: LETTER });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const show = async ({ why = null as string | null, ...over }: Partial<Props> & { why?: string | null } = {}) => {
  await act(async () =>
    root.render(
      <TooltipProvider>
        <AssistantPanel docId="d1" settle={async () => null} onRead={() => {}} onGoTo={() => true} proof={{ editor, why, onShow }} asked={1} modal={false} hidden={false} onClose={onClose} {...over} />
      </TooltipProvider>,
    ),
  );
  // What the menus asked for goes a moment later.
  await act(async () => void (await new Promise((done) => setTimeout(done))));
};
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const click = (name: string) => act(async () => (button(name) ?? expect.fail(`no button “${name}”`)).click());
const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const ask = async (question: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), question);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));
};
const sent = () => fetched.mock.calls.map(([url, init]) => [url, JSON.parse(init.body as string) as unknown]);
const panel = () => document.querySelector("aside")!.textContent!;
const text = () => bodyText(editor.getJSON() as DocJSON).split("\n");

describe("asking for a proofread", () => {
  it("is by its suggestion, from the menus, or in one's own words, and always the whole document", async () => {
    for (let i = 0; i < 3; i++) comes(FOUND);
    await show();
    await click(PROOFREAD);
    await show({ proofAsks: 1 });
    await ask("Can you fix the typos?");
    expect(sent()).toEqual(Array(3).fill(["/api/docs/d1/proofread", { from: 0 }]));
    expect([...document.querySelectorAll("section[aria-label]")].map((s) => s.getAttribute("aria-label")).filter((l) => l !== "Look at these first")).toEqual([PROOFREAD, PROOFREAD, "Can you fix the typos?"]);
  });

  it("isn't offered where Spector doesn't proofread: the same words are a question there", async () => {
    fetched.mockResolvedValue(Response.json({ reading: { status: "not_in_document" }, revision: 7 }));
    await show({ proof: null });
    expect(button(PROOFREAD)).toBeUndefined();
    expect(button(DOC_PROMPTS[0]!)).toBeDefined();
    await ask("Fix the typos");
    expect(sent()).toEqual([["/api/docs/d1/assistant", { kind: "question", question: "Fix the typos", earlier: [] }]]);
  });

  it("goes on from where a long document's first part ended, and is tried again from there", async () => {
    comes({ ...FOUND, next: 40, skipped: ["quoted", "footnotes"] });
    await show({ proofAsks: 1 });
    expect(panel()).toContain("This is one part of a long document.");
    expect(panel()).toContain("Not checked: quoted passages and footnotes.");
    fetched.mockResolvedValueOnce(Response.json({ error: "Spector couldn't proofread this. Try again." }, { status: 500 }));
    await click(PROOFREAD_REST);
    comes({ status: "checked", fixes: [], next: null, skipped: [] });
    await click("Try again");
    expect(sent().map(([, body]) => body)).toEqual([{ from: 0 }, { from: 40 }, { from: 40 }]);
    expect(panel()).toContain("Spector found nothing to fix.");
  });
});

describe("what it found", () => {
  beforeEach(() => comes(FOUND));

  it("is fixed one at a time or left, the keyboard going on to the next", async () => {
    await show({ proofAsks: 1 });
    expect(panel()).toContain("3 slips found.");
    expect(text()[0]).toBe("We will send a invoice each month.");
    await click("Fix “a invoice”");
    expect(text()[0]).toBe("We will send an invoice each month.");
    expect(panel()).toContain("3 slips found. 1 fixed.");
    expect(document.activeElement).toBe(button("Fix “reciept”"));
    await click("Leave “reciept”");
    expect(text()[1]).toBe("Pay it on reciept.");
    expect(document.activeElement).toBe(button("Fix “Either”"));
    expect(button("Leave “reciept”")).toBeUndefined();
    // Left, it can still be fixed.
    await click("Fix “reciept”");
    await click("Fix “Either”");
    expect(text()).toEqual(["We will send an invoice each month.", "Pay it on receipt.", "Neither you nor the firm may assign it."]);
    expect(document.activeElement?.textContent).toContain("3 fixed.");
  });

  it("is fixed together, but for what could change the meaning", async () => {
    await show({ proofAsks: 1 });
    expect(document.querySelector("[aria-label='Look at these first']")!.textContent).toContain("This could change what it says.");
    await click("Fix all 2");
    expect(text()).toEqual(["We will send an invoice each month.", "Pay it on receipt.", "Either you nor the firm may assign it."]);
    expect(button("Fix all 2")).toBeUndefined();
    // Undone, they're there to make again.
    act(() => void editor.commands.undo());
    expect(text()[0]).toBe("We will send a invoice each month.");
    expect(button("Fix all 2")).toBeDefined();
  });

  it("keeps up with the text: put right by hand, or gone", async () => {
    await show({ proofAsks: 1 });
    const at = (words: string) => {
      let found = 0;
      editor.state.doc.descendants((node, pos) => void (node.isText && node.text!.includes(words) && (found = pos + node.text!.indexOf(words))));
      return found;
    };
    act(() => void editor.commands.insertContentAt({ from: at("reciept"), to: at("reciept") + 7 }, "receipt"));
    expect(panel()).toContain("1 fixed.");
    act(() => void editor.commands.deleteRange({ from: at("Either"), to: at("Either") + 11 }));
    expect(panel()).toContain("These words have changed.");
    expect(button("Fix “Either”")).toBeUndefined();
    await click("Show “receipt” in the text");
    expect(onShow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ from: at("receipt"), to: at("receipt") + 7 }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("is read but not fixed where the document can't be edited, and over the page it gives way to the place", async () => {
    await show({ proofAsks: 1, modal: true, why: "Dana is editing." });
    expect(panel()).toContain("Dana is editing.");
    expect(button("Fix all 2")!.disabled).toBe(true);
    expect(button("Fix “reciept”")!.disabled).toBe(true);
    await click("Show “reciept” in the text");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
