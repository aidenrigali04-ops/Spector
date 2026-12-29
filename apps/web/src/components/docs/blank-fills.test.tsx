// @vitest-environment jsdom
import { blanksIn, bodyText, doc, para, type BlankValue, type DocFill, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { AssistantPanel } from "./assistant-panel";
import { FILL_BLANKS } from "./blank-fills";
import { DOC_EXTENSIONS } from "./doc-body";

/* Smart fill in Spector's panel, over a real editor: asked for three ways, each blank filled, picked or left, and the list keeping up with the text. */

type Props = ComponentProps<typeof AssistantPanel>;
const LETTER = doc(para("Dear [Contact name]:"), para("Our time is billed at $____ per hour, and $[Amount owed] is owed."), para("Our notice went to [Opposing counsel] and [Contact name]."), para("By: ____________"));
const link = (kind: "contacts" | "agreement" | "invoice", title: string) => ({ kind, title, of: "Matter 2026-0001 Bellhaven", href: `/${kind}/${title}` });
const value = (text: string, from: BlankValue["from"], more: Partial<BlankValue> = {}): BlankValue => ({ text, from, also: [], ...more });
const found = (over: Partial<Extract<DocFill, { status: "filled" }>> = {}, content: DocJSON = LETTER): DocFill => {
  const values = [[value("Marcus Hale", link("contacts", "People at Bellhaven"))], [value("$450 per hour", link("agreement", "Engagement letter"))], [value("$8,635.00", link("invoice", "Invoice 0141")), value("$3,150.00", link("invoice", "Invoice 0145"))], []];
  const { blanks, signing, skipped } = blanksIn(content);
  return { status: "filled", blanks: blanks.map((b, i) => ({ ...b, values: values[i]! })), signing, skipped, more: 0, ...over };
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onShow = vi.fn();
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
const comes = (fill: DocFill, more: object = {}) => fetched.mockResolvedValueOnce(Response.json({ fill, revision: 7, ...more }));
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
        <AssistantPanel docId="d1" settle={async () => null} onRead={() => {}} onGoTo={() => true} fill={{ editor, why, onShow }} asked={1} modal={false} hidden={false} onClose={() => {}} {...over} />
      </TooltipProvider>,
    ),
  );
  await act(async () => void (await new Promise((done) => setTimeout(done))));
};
const named = (b: HTMLElement) => b.getAttribute("aria-label") ?? b.textContent;
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => named(b) === name);
const click = (name: string) => act(async () => (button(name) ?? expect.fail(`no button “${name}”`)).click());
const ask = async (question: string) => {
  const box = document.querySelector<HTMLTextAreaElement>("textarea")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, question);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => void box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));
};
const text = () => bodyText(editor.getJSON() as DocJSON).split("\n");
const said = () => document.body.textContent!;
/** What the line's blank is called, whatever its words are cut to. */
const lineName = () => named([...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => /^Fill: .*____/.test(named(b)!))!)!.slice("Fill: ".length);

describe("Smart fill in Spector's panel", () => {
  it("is asked for as a suggestion, from the menus, or in one's own words", async () => {
    await show();
    comes(found());
    await click(FILL_BLANKS);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/fill");
    comes(found());
    await ask("Can you fill in the blanks from the client's file?");
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/fill");
    comes(found());
    await show({ fillAsks: 1 });
    expect(fetched).toHaveBeenCalledTimes(3);
    // Something else asked is a question.
    fetched.mockResolvedValueOnce(Response.json({ reading: { status: "not_in_document" } }));
    await ask("Which blanks matter most?");
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/assistant");
  });

  it("isn't suggested where there's no blank, or where it's off", async () => {
    await show({ fill: null });
    expect(button(FILL_BLANKS)).toBeUndefined();
    act(() => void editor.commands.setContent(doc(para("Dear Marcus:")) as never));
    await show({ asked: 2 });
    expect(button(FILL_BLANKS)).toBeUndefined();
  });

  it("fills together the ones with one answer, and says how many", async () => {
    await show();
    comes(found());
    await click(FILL_BLANKS);
    expect(said()).toContain("4 blanks found, and the records have something for 3.");
    expect(said()).toContain("One blank is left for whoever signs.");
    expect(said()).toContain("In 2 places:");
    await click("Fill all 2");
    expect(text()).toEqual(["Dear Marcus Hale:", "Our time is billed at $450 per hour, and $[Amount owed] is owed.", "Our notice went to [Opposing counsel] and Marcus Hale.", "By: ____________"]);
    expect(said()).toContain("2 filled.");
    expect(button("Fill all 2")).toBeUndefined();
    act(() => void editor.commands.undo());
    expect(button("Fill all 2")).toBeDefined();
  });

  it("has the person pick where the records don't agree, each beside where it's kept", async () => {
    await show();
    comes(found());
    await click(FILL_BLANKS);
    const first = [...document.querySelectorAll("section")].find((s) => s.getAttribute("aria-label") === "Look at these first")!;
    expect(first.textContent).toContain("There's more than one answer on file. Pick one.");
    expect([...first.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/invoice/Invoice 0141", "/invoice/Invoice 0145"]);
    await click("Use this: $3,150.00, for Amount owed");
    expect(text()[1]).toBe("Our time is billed at $____ per hour, and $3,150.00 is owed.");
    expect(button("Use this: $8,635.00, for Amount owed")).toBeUndefined();
    const none = [...document.querySelectorAll("section")].find((s) => s.getAttribute("aria-label") === "No clear answer on file")!;
    expect(none.textContent).toContain("Opposing counsel");
    expect([...none.querySelectorAll("button")].map(named)).toEqual(["Show in the text: Opposing counsel"]);
  });

  it("fills one, leaves one, and shows where one is; the keyboard goes on to the next", async () => {
    await show();
    comes(found());
    await click(FILL_BLANKS);
    const line = lineName();
    await click("Fill: Contact name");
    expect(text()[0]).toBe("Dear Marcus Hale:");
    expect(named(document.activeElement as HTMLElement)).toBe(`Fill: ${line}`);
    await click(`Leave: ${line}`);
    expect(said()).toContain("Left blank");
    await click("Show in the text: Opposing counsel");
    const spot = onShow.mock.lastCall![0] as { from: number; to: number };
    expect(editor.state.doc.textBetween(spot.from, spot.to)).toBe("[Opposing counsel]");
  });

  it("lists apart one that isn't settled, and never fills it with the rest", async () => {
    await show();
    const fill = found() as Extract<DocFill, { status: "filled" }>;
    fill.blanks[1]!.values[0]!.look = "Not signed by everyone yet";
    comes(fill);
    await click(FILL_BLANKS);
    expect([...document.querySelectorAll("button")].map(named).filter((n) => n?.startsWith("Fill all"))).toEqual([]);
    const first = [...document.querySelectorAll("section")].find((s) => s.getAttribute("aria-label") === "Look at these first")!;
    expect(first.textContent).toContain("Not signed by everyone yet");
  });

  it("says why nothing goes in while viewing, and why the records weren't gone through", async () => {
    await show({ why: "You're viewing this document." });
    const fill = found({ unread: "This client declined AI use." }) as Extract<DocFill, { status: "filled" }>;
    fill.blanks.slice(1).forEach((b) => (b.values = []));
    comes(fill, { notRead: ["The calendar couldn't be read."] });
    await click(FILL_BLANKS);
    expect(button("Fill: Contact name")!.disabled).toBe(true);
    for (const words of ["You're viewing this document.", "This client declined AI use.", "The calendar couldn't be read.", "Not looked for"]) expect(said()).toContain(words);
    expect(said()).not.toContain("No clear answer on file");
  });

  it("says so when there's no blank, when it's refused, and when it fails, with Try again", async () => {
    await show();
    comes({ status: "no_blanks", signing: 2, skipped: ["footnotes"] });
    await click(FILL_BLANKS);
    expect(said()).toContain("There's no blank to fill in this document.");
    expect(said()).toContain("2 blanks are left for whoever signs. Blanks in footnotes aren't filled here.");
    comes({ status: "refused" });
    await ask("Fill in the blanks");
    expect(said()).toContain("Spector couldn't go through the records for this document's blanks.");
    fetched.mockResolvedValueOnce(Response.json({ error: "Spector isn't available right now." }, { status: 503 }));
    await ask("Fill in the blanks");
    expect(said()).toContain("Spector isn't available right now.");
    comes(found());
    await click("Try again");
    expect(button("Fill all 2")).toBeDefined();
  });

  it("stops following the text when it's stopped, fails or finds nothing, and keeps on for a list that's there", async () => {
    const [on, off] = [vi.spyOn(editor, "on"), vi.spyOn(editor, "off")];
    const following = () => on.mock.calls.filter(([e]) => e === "transaction").length - off.mock.calls.filter(([e]) => e === "transaction").length;
    await show();
    const before = following();
    fetched.mockImplementationOnce((_, init) => new Promise((_done, fail) => init.signal!.addEventListener("abort", () => fail(new DOMException("Aborted", "AbortError")))));
    await ask(FILL_BLANKS);
    expect(following()).toBe(before + 1);
    await click("Stop answering");
    expect(following()).toBe(before);
    fetched.mockRejectedValueOnce(new TypeError("offline"));
    await ask(FILL_BLANKS);
    expect(following()).toBe(before);
    comes({ status: "no_blanks", signing: 0, skipped: [] });
    await ask(FILL_BLANKS);
    expect(following()).toBe(before);
    comes(found());
    await ask(FILL_BLANKS);
    expect(following()).toBeGreaterThan(before);
    const list = following();
    comes(found());
    await ask(FILL_BLANKS);
    // The earlier list is still there to fill from.
    expect(following()).toBeGreaterThan(list);
  });
});
