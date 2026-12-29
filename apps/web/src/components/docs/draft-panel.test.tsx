// @vitest-environment jsdom
import type { DocOutlining, DocWriting, WrittenBlock } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { act, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { DOC_EXTENSIONS } from "./doc-body";
import { keepDraft, keptDraft, NEW_DRAFT, outlineOf } from "./draft-keep";
import { DRAFT_LABEL, DraftPanel, KNOWN_LABEL, type DraftProgress } from "./draft-panel";
import { DraftReview } from "./draft-review";
import { draftedIn } from "./extensions/drafted";

/** Draft with AI beside a document: the request, the outline they change, its sections going in, and reading them. */

type Props = ComponentProps<typeof DraftPanel>;
let root: Root;
let editor: Editor;
const fetched = vi.fn<typeof fetch>();
const settle = vi.fn<Props["settle"]>();
const onNamed = vi.fn();
const onProgress = vi.fn();
const onOpenDraft = vi.fn();
const onClose = vi.fn();
const onFinish = vi.fn();
const onRead = vi.fn();

const PLAN: DocOutlining = {
  status: "outlined",
  called: "Marlow services agreement",
  outline: {
    title: "Services Agreement",
    numbered: true,
    sections: [
      { name: "Parties", covers: "Who it is between.", titled: false },
      { name: "Fees", covers: "What the client pays.", titled: true },
      { name: "Signatures", covers: "Where each side signs.", titled: false },
    ],
  },
  missing: ["the closing date"],
  records: [{ kind: "agreement", title: "Engagement letter", of: "Matter 7", href: "/agreements/1" }],
};
const wrote = (text: string, over: Partial<WrittenBlock & { needed: string[] }> = {}): DocWriting => ({
  status: "written",
  blocks: [{ kind: "paragraph", text, unsure: over.unsure ?? [] }],
  from: [],
  records: [],
  needed: over.needed ?? [],
  unsure: over.unsure ?? [],
});
const reply = (body: object, status = 200) => fetched.mockResolvedValueOnce(Response.json(body, { status }));
const sent = (n = -1) => JSON.parse(fetched.mock.calls.at(n)![1]!.body as string) as Record<string, unknown>;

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
  window.sessionStorage.clear();
  settle.mockResolvedValue(null);
  vi.stubGlobal("fetch", fetched);
  editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: DOC_EXTENSIONS, content: { type: "doc", content: [{ type: "paragraph" }] } });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  editor.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** The band and the panel as the editor has them. */
function Host(over: Partial<Props>) {
  const [progress, setProgress] = useState<DraftProgress | null>(null);
  const [report] = useState(() => (now: DraftProgress | null) => (onProgress(now), setProgress(now)));
  const { hidden = false, canWrite = true } = over;
  return (
    <TooltipProvider>
      {!hidden && progress?.name ? null : (
        <DraftReview editor={editor} canWrite={canWrite} onGoTo={({ from }) => editor.commands.setTextSelection(from)} progress={hidden ? progress : null} onOpenDraft={onOpenDraft} />
      )}
      <DraftPanel editor={editor} docId="d1" canWrite settle={settle} onRead={onRead} onNamed={onNamed} onProgress={report} asked={1} modal={false} hidden={false} onClose={onClose} onFinish={onFinish} {...over} />
    </TooltipProvider>
  );
}
const show = (over: Partial<Props> = {}) => act(async () => root.render(<Host {...over} />));
const named = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => (named(name) ?? expect.fail(`no button “${name}”`)).click());
const field = (label: string) => document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`) ?? expect.fail(`no field “${label}”`);
const type = (el: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const enter = (el: Element) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
const text = () => document.querySelector("aside")!.textContent ?? "";
const names = () => [...document.querySelectorAll<HTMLInputElement>("ol[aria-label=Outline] input")].map((i) => i.value);
const words = () => editor.getText({ blockSeparator: "|" }).replace(/\|+$/, "");
const plan = async (over: Partial<Props> = {}) => {
  reply({ outlining: PLAN, notRead: ["Invoices couldn't be read right now."] });
  await show(over);
  await type(field(DRAFT_LABEL), "A services agreement for Marlow");
  await enter(field(DRAFT_LABEL));
};

describe("the outline", () => {
  it("is planned from the last save, names the file, and says what's missing and what it's from", async () => {
    await show();
    expect(document.activeElement).toBe(field(DRAFT_LABEL));
    expect(named("Plan it")!.disabled).toBe(true);
    await plan();
    expect(settle).toHaveBeenCalledTimes(1);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/draft");
    expect(sent()).toEqual({ step: "outline", request: "A services agreement for Marlow", known: "", picks: [] });
    expect(names()).toEqual(["Parties", "Fees", "Signatures"]);
    expect(onNamed).toHaveBeenCalledWith("Marlow services agreement");
    for (const said of ["the closing date", "Engagement letter", "Invoices couldn't be read right now."]) expect(text()).toContain(said);
    // Nothing is in the document yet.
    expect(words()).toBe("");
  });

  it("gives its name to the document as it is once the plan is there, not as it was when it was asked for", async () => {
    let answer: (response: Response) => void = () => {};
    fetched.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    await show();
    await type(field(DRAFT_LABEL), "A services agreement for Marlow");
    await enter(field(DRAFT_LABEL));
    const later = vi.fn();
    await show({ onNamed: later });
    await act(async () => answer(Response.json({ outlining: PLAN })));
    expect(onNamed).not.toHaveBeenCalled();
    expect(later).toHaveBeenCalledWith("Marlow services agreement");
  });

  it("opens by itself after a reload when something was asked for, and not when nothing was", async () => {
    keepDraft("d1", NEW_DRAFT);
    await show();
    await click("Close the draft");
    expect(onClose).toHaveBeenCalledOnce();
    expect(keptDraft("d1")).toBeNull();
    await type(field(DRAFT_LABEL), "A note");
    await click("Close the draft");
    expect(keptDraft("d1")).toMatchObject({ request: "A note" });
  });

  it("is changed by hand: named, added to above the signatures, moved and taken out, the keyboard staying with it", async () => {
    await plan();
    await type(field("Section 2"), "Payment");
    await type(field("What Payment says"), "Monthly, in advance.");
    await click("Add a section");
    expect(names()).toEqual(["Parties", "Payment", "", "Signatures"]);
    expect(document.activeElement).toBe(field("Section 3"));
    await type(field("Section 3"), "Term");
    await click("Move Term up");
    expect(names()).toEqual(["Parties", "Term", "Payment", "Signatures"]);
    expect(document.activeElement).toBe(named("Move Term up"));
    await click("Move Term up");
    // It's first now, so the way on is down.
    expect(document.activeElement).toBe(named("Move Term down"));
    await click("Take out Parties");
    expect(names()).toEqual(["Term", "Payment", "Signatures"]);
    expect(document.activeElement).toBe(field("Section 2"));
    // A section with nothing in it isn't one, and one with no name is called by what it says, without a heading.
    expect(outlineOf({ ...keptDraft("d1")!.plan!, rows: [{ key: 1, name: " ", covers: "", titled: true }, { key: 2, name: "", covers: "What happens if either side is late to pay", titled: true }] }).sections).toEqual([
      { name: "What happens if either side is", covers: "What happens if either side is late to pay", titled: false },
    ]);
  });

  it("is changed by asking, from the outline as it stands and with what they added", async () => {
    await plan();
    await type(field(KNOWN_LABEL), "It closes May 4");
    await click("Take out Parties");
    reply({ outlining: { ...PLAN, outline: { ...PLAN.outline, sections: [...PLAN.outline.sections, { name: "Insurance", covers: "", titled: true }] } } });
    await type(field("What to change in the outline"), "Add insurance");
    await click("Send");
    expect(sent()).toMatchObject({ known: "It closes May 4", redo: { earlier: [], change: "Add insurance", outline: { title: "Services Agreement", numbered: true, sections: [{ name: "Fees" }, { name: "Signatures" }] } } });
    // No key of the page's own goes with it: the route takes none.
    expect(JSON.stringify(sent())).not.toContain('"key"');
    expect(names()).toContain("Insurance");
    reply({ outlining: { status: "unusable" } });
    await type(field("What to change in the outline"), "Add a term");
    await click("Send");
    expect(sent()).toMatchObject({ redo: { earlier: ["Add insurance"], change: "Add a term" } });
    expect(text()).toContain("Nothing came back that can be used");
    expect(field("What to change in the outline").value).toBe("Add a term");
    expect(names()).toContain("Insurance");
  });

  it("says why there's none, and asks nothing while the document can't be saved", async () => {
    reply({ outlining: { status: "declined", why: "That's a question." } });
    await show();
    await type(field(DRAFT_LABEL), "What is the filing fee?");
    await click("Plan it");
    expect(text()).toContain("That's a question.");
    settle.mockResolvedValueOnce("Your changes aren't saved.");
    await click("Plan it");
    expect(text()).toContain("Your changes aren't saved.");
    expect(fetched).toHaveBeenCalledTimes(1);
    reply({ error: "You've reached today's limit." }, 429);
    await click("Plan it");
    expect(text()).toContain("You've reached today's limit.");
  });
});

describe("the firm's own clauses and templates", () => {
  const FEES = { id: "5e1ec7ed-0000-4000-8000-000000000001", title: "Monthly fees" };
  const withClause = { ...PLAN, outline: { ...PLAN.outline, sections: PLAN.outline.sections.map((s) => (s.name === "Fees" ? { ...s, clause: FEES } : s)) } };
  const start = async (outlining: DocOutlining) => {
    reply({ outlining });
    await show();
    await type(field(DRAFT_LABEL), "A services agreement for Marlow");
    await enter(field(DRAFT_LABEL));
  };
  const kept = (...content: object[]) => ({ kept: { content: { type: "doc", content }, missing: ["Hourly rate"] }, revision: 2 });

  it("say which section is a clause, which goes in word for word and unread", async () => {
    await start(withClause);
    expect(text()).toContain("Your library's clause, word for word: Monthly fees");
    expect(document.querySelector('[aria-label="What Fees says"]')).toBeNull();
    reply({ writing: wrote("Between A and B.") });
    reply(kept({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Our fees" }] }, { type: "paragraph", content: [{ type: "text", text: "Billed at " }, { type: "mergeField", attrs: { key: "Fee.HourlyRate" } }, { type: "text", text: "." }] }));
    reply({ writing: wrote("Signed.") });
    await click("Write the draft");
    expect(sent(-2)).toMatchObject({ step: "section", at: 1, outline: { sections: [{ name: "Parties" }, { name: "Fees", clause: FEES }, { name: "Signatures" }] } });
    expect(words()).toMatch(/Between A and B\.\|Our fees\|+Billed at .*\./);
    expect(draftedIn(editor.state)).toHaveLength(5);
    expect(text()).toContain("Hourly rate");
  });

  it("are given up for Spector's own words, and taken back", async () => {
    await start(withClause);
    await click("Have Spector write it, Fees");
    expect(field("What Fees says").value).toBe("What the client pays.");
    expect(outlineOf(keptDraft("d1")!.plan!).sections[1]).toEqual(PLAN.status === "outlined" && PLAN.outline.sections[1]);
    await click("Use the clause: Monthly fees, Fees");
    expect(outlineOf(keptDraft("d1")!.plan!).sections[1]).toMatchObject({ clause: FEES });
  });

  it("stay given up when the outline is changed, whatever comes back, and can still be taken back", async () => {
    await start(withClause);
    await click("Have Spector write it, Fees");
    for (const outlining of [withClause, PLAN]) {
      reply({ outlining });
      await type(field("What to change in the outline"), "Add a section on insurance");
      await enter(field("What to change in the outline"));
      expect(field("What Fees says").value).toBe("What the client pays.");
      expect(outlineOf(keptDraft("d1")!.plan!).sections[1]).not.toHaveProperty("clause");
      expect(named("Use the clause: Monthly fees, Fees")).toBeDefined();
    }
  });

  it("don't stop the draft when a clause is gone: Spector writes the section and goes on", async () => {
    await start(withClause);
    reply({ writing: wrote("Between A and B.") });
    reply({ error: "That clause isn't in your library any more." }, 404);
    await click("Write the draft");
    expect(text()).toContain("That clause isn't in your library any more.");
    reply({ writing: wrote("The client pays monthly.") });
    reply({ writing: wrote("Signed.") });
    await click("Have Spector write it");
    expect(JSON.stringify(sent(-2))).not.toContain("clause");
    expect(words()).toContain("The client pays monthly.|Signed.");
    expect(text()).toContain("The draft is in the document.");
  });

  it("offer the template for the same document, which is then all of it, as nobody's draft", async () => {
    await start({ ...PLAN, template: { id: "t1", name: "Services agreement" } } as DocOutlining);
    expect(text()).toContain("There's a template for this: Services agreement.");
    reply(kept({ type: "paragraph", content: [{ type: "text", text: "This agreement is with Marlow." }] }));
    await click("Use the template");
    expect(sent()).toMatchObject({ step: "template", template: "t1" });
    expect(words()).toBe("This agreement is with Marlow.");
    expect(draftedIn(editor.state)).toEqual([]);
    expect(text()).toContain("The document starts from your template, Services agreement.");
    expect(text()).toContain("Hourly rate");
    await click("Start");
    expect(onFinish).toHaveBeenCalledOnce();
  });

  it("don't offer a template over what's in the document", async () => {
    editor.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Mine." }] }] });
    await start({ ...PLAN, template: { id: "t1", name: "Services agreement" } } as DocOutlining);
    expect(named("Use the template")).toBeUndefined();
  });
});

describe("the sections", () => {
  it("go in one at a time as they're written, each after a save, marked until they're read", async () => {
    await plan();
    reply({ writing: wrote("This is between A and B."), revision: 2 });
    reply({ writing: wrote("The client pays 5%.", { unsure: ["5"], needed: ["the day it's due"] }), revision: 3 });
    reply({ writing: wrote("By: ____", { needed: ["who signs"] }), revision: 4 });
    settle.mockClear();
    await click("Write the draft");
    expect(words()).toBe("Services Agreement|This is between A and B.|Fees|The client pays 5%.|By: ____");
    expect(sent()).toMatchObject({ step: "section", at: 2, outline: { sections: [{ name: "Parties" }, { name: "Fees" }, { name: "Signatures" }] } });
    // Once before each, and once for the last.
    expect(settle).toHaveBeenCalledTimes(4);
    expect(onRead.mock.calls.flat()).toEqual([2, 3, 4]);
    expect(onProgress).toHaveBeenCalledWith({ at: 0, of: 3, name: "Parties" });
    expect(onProgress).toHaveBeenLastCalledWith(null);
    for (const said of ["Nobody has read it yet", "the day it's due", "who signs"]) expect(text()).toContain(said);
    expect(draftedIn(editor.state)).toHaveLength(5);
    // Finished, there's nothing kept, and the next one starts afresh.
    expect(keptDraft("d1")).toBeNull();
    await click("Start reading");
    expect(onFinish).toHaveBeenCalled();
    expect(field(DRAFT_LABEL).value).toBe("");
  });

  it("wait when one fails: it's tried again or left out, and what's written stays", async () => {
    await plan();
    reply({ writing: wrote("This is between A and B.") });
    reply({ writing: { status: "refused" } });
    await click("Write the draft");
    expect(words()).toBe("Services Agreement|This is between A and B.");
    expect(text()).toContain("couldn't write this section");
    reply({ error: "Spector couldn't draft this. Try again." }, 500);
    await click("Go on with Fees");
    expect(sent()).toMatchObject({ at: 1 });
    expect(text()).toContain("Spector couldn't draft this. Try again.");
    reply({ writing: wrote("By: ____") });
    await click("Leave it out");
    expect(sent()).toMatchObject({ at: 2 });
    expect(words()).toBe("Services Agreement|This is between A and B.|By: ____");
    expect(text()).toContain("Nobody has read it yet");
  });

  it("have the title over the first that's written, with what to check in it and in a section's name", async () => {
    await plan();
    reply({ error: "Spector couldn't draft this. Try again." }, 500);
    await click("Write the draft");
    const fees = wrote("The client pays 5%.") as Extract<DocWriting, { status: "written" }>;
    reply({ writing: { ...fees, named: { title: ["2026"], section: ["Fees"] } } });
    reply({ writing: wrote("By: ____") });
    await click("Leave it out");
    expect(words()).toBe("Services Agreement|Fees|The client pays 5%.|By: ____");
    expect(draftedIn(editor.state).map((b) => b.checks)).toEqual([["2026"], ["Fees"], [], []]);
  });

  it("go on with the panel closed, and the band says how far, and when it isn't finished", async () => {
    await plan();
    reply({ writing: wrote("This is between A and B.") });
    let answer: (response: Response) => void = () => {};
    fetched.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    await click("Write the draft");
    const band = () => document.querySelector('section[aria-label="Spector\'s draft"]');
    expect(band()).toBeNull();
    await show({ hidden: true });
    expect(band()!.textContent).toContain("Spector is writing Fees, 2 of 3.");
    await act(async () => answer(new Response("no", { status: 502 })));
    expect(band()!.textContent).toContain("This draft isn't finished: 1 of its 3 sections are done.");
    expect(named("Keep all")).toBeUndefined();
    await click("Open the draft");
    expect(onOpenDraft).toHaveBeenCalledOnce();
  });

  it("stop when they say so, go on from there after a reload, and can be taken out for another outline", async () => {
    await plan();
    reply({ writing: wrote("This is between A and B.") });
    let answer: (response: Response) => void = () => {};
    fetched.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    await click("Write the draft");
    expect(text()).toContain("Writing Fees, 2 of 3");
    await click("Stop");
    // One that was on its way is let go.
    await act(async () => answer(Response.json({ writing: wrote("Too late.") })));
    expect(words()).toBe("Services Agreement|This is between A and B.");
    expect(document.activeElement).toBe(document.querySelector("aside"));

    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await show();
    expect(named("Go on with Fees")).toBeDefined();
    await click("Take it out and change the outline");
    expect(words()).toBe("");
    expect(names()).toEqual(["Parties", "Fees", "Signatures"]);
  });

  it("don't go in where nobody may write now", async () => {
    await plan();
    reply({ writing: wrote("This is between A and B.") });
    editor.setEditable(false);
    await click("Write the draft");
    expect(words()).toBe("");
    expect(text()).toContain("You can't edit this document right now");
    await show({ canWrite: false });
    expect(named("Go on with Parties")!.disabled).toBe(true);
  });

  it("are asked for once more from the start when all of them were left out", async () => {
    keepDraft("d1", { ...NEW_DRAFT, stage: "write", request: "A note", plan: { title: "", numbered: false, rows: [{ key: 1, name: "Opening", covers: "", titled: false }], missing: [], records: [], changes: [] } });
    await show();
    await click("Leave it out");
    expect(fetched).not.toHaveBeenCalled();
    expect(names()).toEqual(["Opening"]);
  });
});

describe("the band over the text", () => {
  const band = () => document.querySelector<HTMLElement>('section[aria-label="Spector\'s draft"]');
  const block = (words: string, checks: string[] | null) => ({ type: "paragraph", attrs: { drafted: checks }, content: [{ type: "text", text: words }] });
  const put = (...content: object[]) => act(async () => void editor.commands.setContent({ type: "doc", content }));

  it("counts what nobody has read, goes through it, says what to check, and is gone once it's all kept", async () => {
    await put(block("Ours.", null), block("One.", []), block("Two 5%.", ["5"]), block("Three.", []));
    await show({ hidden: true });
    expect(band()!.textContent).toContain("Spector put 3 paragraphs here that nobody has read yet. One has something to check.");
    await click("Next");
    await click("Keep it");
    // On to the next, which has something to check.
    expect(band()!.textContent).toContain("Check 5.");
    await act(async () => void editor.commands.insertContentAt(editor.state.selection.head, "About "));
    expect(band()!.textContent).toContain("Spector put 1 paragraph here");
    await click("Keep all");
    expect(band()).toBeNull();
    expect(words()).toBe("Ours.|One.|About Two 5%.|Three.");
  });

  it("tells someone who only reads it, with nothing to press, and isn't there for a document of people's own", async () => {
    await put(block("One.", []));
    await show({ hidden: true, canWrite: false });
    expect(band()!.textContent).toContain("Spector put 1 paragraph here that nobody has read yet.");
    expect(band()!.querySelector("button")).toBeNull();
    await put(block("Ours.", null));
    expect(band()).toBeNull();
  });
});
