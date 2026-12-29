// @vitest-environment jsdom
import { doc, DOC_SCHEMA, footnote, para, type DocJSON } from "@spector/core/docs";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocClause, DocClauses } from "@/server/docs/clauses";
import { TooltipProvider } from "../ui";
import { DOC_EXTENSIONS } from "./doc-body";

/*
 * Insert > Clause and Insert > Save as clause over a real editor: the list, the preview with the record's values in it,
 * what goes into the document, and what's sent to be kept. The library's route and the save action are stood in for;
 * server/docs/clauses.test.ts runs the real ones.
 */

const actions = vi.hoisted(() => ({ saveAsClause: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/docs/actions", () => actions);
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { ClauseDialog, SaveClauseDialog, whyNotAClause } = await import("./clause-dialogs");

const field = (key: string): DocJSON => ({ type: "mergeField", attrs: { key } });
const clause = (over: Partial<DocClause> & Pick<DocClause, "id" | "title" | "blocks">): DocClause => ({ category: "fees", source: "firm", schema: 6, ...over });
const LATE = clause({ id: "c1", title: "Late bills", blocks: [para("We may charge ", field("Client.Name"), " interest.")] });
const RETAINER = clause({ id: "c2", title: "Retainer", source: "spector", schema: null, blocks: [para(field("Client.Name"), " pays ", field("Fee.Retainer"), ".")] });
const VALUES = { "Client.Name": "Bellhaven Marine Supply Inc.", "Fee.Retainer": "" };
const FILING = { client: { id: "b", name: "Bellhaven Marine Supply Inc." }, matter: { id: "m", number: "2026-0001", title: "Bellhaven contract dispute" } };

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let root: Root | undefined;
let editor: Editor;
let asked: { q: string; category: string | null }[] = [];
let answer: (body: { q: string; category: string | null }) => Response;
beforeEach(() => {
  asked = [];
  answer = ({ q }) => Response.json({ clauses: [LATE, RETAINER].filter((c) => c.title.toLowerCase().includes(q.toLowerCase())), values: VALUES } satisfies DocClauses);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe("/api/docs/d1/clauses");
    const body = JSON.parse(String(init.body)) as { q: string; category: string | null };
    asked.push(body);
    return answer(body);
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  editor?.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const open = (content: DocJSON) => (editor = new Editor({ extensions: DOC_EXTENSIONS, content }));
const onOpenChange = vi.fn();
async function show(dialog: React.ReactElement) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<TooltipProvider>{dialog}</TooltipProvider>));
  await settle();
}
const settle = (ms = 0) => act(async () => new Promise((done) => setTimeout(done, ms)));
const insertDialog = () => show(<ClauseDialog open onOpenChange={onOpenChange} docId="d1" editor={editor} onCloseAutoFocus={() => {}} />);
const saveDialog = (filing = FILING) => show(<SaveClauseDialog open onOpenChange={onOpenChange} editor={editor} filing={filing} onCloseAutoFocus={() => {}} />);

const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const region = (name: string) => document.querySelector(`[role="region"][aria-label="${name}"]`);
const options = () => [...document.querySelectorAll('[role="option"]')];
const press = (el: Element) => act(async () => (el as HTMLElement).click());
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const text = () => editor.getText({ blockSeparator: "|" });

describe("Insert > Clause", () => {
  it("shows the first clause with the record's names in it, and another one when it's clicked", async () => {
    open(doc(para("First.")));
    await insertDialog();
    expect(asked).toEqual([{ q: "", category: null }]);
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Late bills"), expect.stringMatching(/Retainer.*Spector/)]);
    expect(region("Preview of Late bills")!.textContent).toBe("We may charge Bellhaven Marine Supply Inc. interest.");
    await press(options()[1]!);
    expect(region("Preview of Retainer")!.textContent).toBe("Bellhaven Marine Supply Inc. pays [Retainer].");
    // A click only reads it.
    expect(text()).toBe("First.");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("puts it in with the record's names, and says which fields the record doesn't have", async () => {
    open(doc(para("First.")));
    await insertDialog();
    await press(options()[1]!);
    await press(button("Insert clause"));
    expect(text()).toMatch(/^First\.\|Bellhaven Marine Supply Inc\. pays .*\.$/);
    expect(JSON.stringify(editor.getJSON())).toContain('"key":"Fee.Retainer"');
    expect(notify).toHaveBeenCalledWith("Fill in Retainer: the record doesn't have it.", { tone: "info" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps the merge fields when asked to", async () => {
    open(doc(para("First.")));
    await insertDialog();
    await press(document.querySelector('[role="checkbox"]')!);
    expect(region("Preview of Late bills")!.textContent).toBe("We may charge [Client name] interest.");
    await press(button("Insert clause"));
    expect(JSON.stringify(editor.getJSON())).toContain('"key":"Client.Name"');
    expect(notify).not.toHaveBeenCalled();
  });

  it("asks once for words typed together, and says when nothing matches or the list can't be had", async () => {
    open(doc(para("First.")));
    await insertDialog();
    const search = document.querySelector<HTMLInputElement>('[role="combobox"][aria-label="Clauses"]')!;
    await type(search, "ret");
    await type(search, "retai");
    await settle(200);
    expect(asked.slice(1)).toEqual([{ q: "retai", category: null }]);
    expect(options()).toHaveLength(1);
    await type(search, "nothing");
    await settle(200);
    expect(document.body.textContent).toContain("No clause matches.");
    expect((button("Insert clause") as HTMLButtonElement).disabled).toBe(true);
    answer = () => new Response(null, { status: 500 });
    await type(search, "late");
    await settle(200);
    expect(document.body.textContent).toContain("Couldn't load the clauses. Try again.");
  });

  it("puts nothing in while the words typed are still being looked for", async () => {
    open(doc(para("First.")));
    await insertDialog();
    const search = document.querySelector<HTMLInputElement>('[role="combobox"][aria-label="Clauses"]')!;
    const enter = () => act(async () => search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await type(search, "retainer");
    // The list is still the one before: Late bills comes first in it.
    expect(options()[0]!.textContent).toContain("Late bills");
    await enter();
    await act(async () => options()[0]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(button("Insert clause").disabled).toBe(true);
    expect([text(), onOpenChange.mock.calls]).toEqual(["First.", []]);
    await settle(200);
    expect(button("Insert clause").disabled).toBe(false);
    await enter();
    expect(text()).toMatch(/^First\.\|Bellhaven Marine Supply Inc\. pays/);
  });

  it("doesn't put in a clause saved by a newer Spector", async () => {
    answer = () => Response.json({ clauses: [{ ...LATE, schema: 99 }], values: VALUES } satisfies DocClauses);
    open(doc(para("First.")));
    await insertDialog();
    expect(document.body.textContent).toContain("This clause was saved with a newer version of Spector.");
    expect((button("Insert clause") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => options()[0]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(text()).toBe("First.");
  });
});

describe("Insert > Save as clause", () => {
  const all = () => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, editor.state.doc.content.size - 1)));
  const titleField = () => document.querySelector<HTMLInputElement>("form input:not([type=checkbox])")!;
  const submit = () => press(button("Save clause"));
  const choices = () => [...document.querySelectorAll('[role="checkbox"]')].map((box) => box.closest("label")!.textContent);

  it("offers the first line as its title and merge fields for the record's names", async () => {
    actions.saveAsClause.mockResolvedValue({ ok: true });
    open(doc(para("Late bills"), para("Bellhaven Marine Supply Inc. pays interest in 2026-0001.")));
    all();
    await saveDialog();
    expect(titleField().value).toBe("Late bills");
    expect(region("What's saved")!.textContent).toBe("Late bills[Client name] pays interest in [Matter number].");
    expect(choices()).toEqual(["Use a merge field for the client name, “Bellhaven Marine Supply Inc.”", "Use a merge field for the matter number, “2026-0001”"]);
    await submit();
    const [sent] = actions.saveAsClause.mock.calls[0]! as [{ title: string; category: string; text: string; schema: number }];
    expect(sent).toMatchObject({ title: "Late bills", category: "general", schema: DOC_SCHEMA });
    expect(JSON.parse(sent.text)[1].content[0]).toEqual({ type: "mergeField", attrs: { key: "Client.Name" } });
    expect(notify).toHaveBeenCalledWith("Saved “Late bills” to the clause library");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps the names as typed when that's wanted, and says why it wasn't saved", async () => {
    actions.saveAsClause.mockResolvedValue({ error: "title_taken" });
    open(doc(para("Bellhaven Marine Supply Inc. pays.")));
    all();
    await saveDialog();
    await press(document.querySelector('[role="checkbox"]')!);
    expect(region("What's saved")!.textContent).toBe("Bellhaven Marine Supply Inc. pays.");
    await type(titleField(), " ");
    await submit();
    expect(document.body.textContent).toContain("Give the clause a title.");
    expect(actions.saveAsClause).not.toHaveBeenCalled();
    await type(titleField(), "Payment");
    await submit();
    expect(actions.saveAsClause.mock.calls[0]![0].text).not.toContain("mergeField");
    expect(document.body.textContent).toContain("The library already has a clause with that title.");
    expect(onOpenChange).not.toHaveBeenCalled();
    actions.saveAsClause.mockRejectedValue(new Error("offline"));
    await submit();
    expect(document.body.textContent).toContain("Couldn't save the clause. Try again.");
  });

  it("asks about each name on its own, and still about one that's kept", async () => {
    actions.saveAsClause.mockResolvedValue({ ok: true });
    open(doc(para("Bellhaven Marine Supply Inc. pays within 200 days.")));
    all();
    await saveDialog({ ...FILING, matter: { ...FILING.matter, number: "200" } });
    expect(region("What's saved")!.textContent).toBe("[Client name] pays within [Matter number] days.");
    await press([...document.querySelectorAll('[role="checkbox"]')][1]!);
    expect(region("What's saved")!.textContent).toBe("[Client name] pays within 200 days.");
    expect(choices()).toHaveLength(2);
    await submit();
    expect(JSON.parse(actions.saveAsClause.mock.calls[0]![0].text)[0].content).toEqual([field("Client.Name"), { type: "text", text: " pays within 200 days." }]);
  });

  it("says what a clause can't hold", () => {
    open(doc(para("Interest is simple.", footnote("Not compounded."))));
    all();
    expect(whyNotAClause(editor)).toBe("A clause can't hold footnotes. Select text without any.");
    editor.commands.setContent(doc(para("Plain.")));
    all();
    expect(whyNotAClause(editor)).toBeNull();
    editor.commands.setContent(doc(para(" "), { type: "pageBreak" }, para("")));
    all();
    expect(whyNotAClause(editor)).toBe("There's no text in what you selected.");
  });
});
