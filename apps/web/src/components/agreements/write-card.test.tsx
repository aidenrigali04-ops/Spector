// @vitest-environment jsdom
import { markupToDoc, type PMDoc } from "@spector/core/agreements";
import type { DocJSON, DocWriting } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { act, createRef, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WriteControl } from "../docs/help-me-write";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";
import { WriteCard } from "./write-card";

/*
 * Docs' Help me write card, as a draft agreement has it: it asks the agreement's own route, says whose clause it is while
 * it is that clause, and "Use it" is the lawyer's edit. Where it goes is write-at.test.ts; the card itself is
 * components/docs/help-me-write.test.tsx.
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));
const { default: AgreementEditor } = await import("./agreement-editor");
const { ClausesPanel } = await import("./clause-tools");

const DRAFT = markupToDoc("# Letter\n\n## Fees\n\nWe will bill {{Client.Name}} each month.\n\n[[signature:client]]");
const VALUES = { "Client.Name": "Tidewell" };
const FACTS = { variables: VALUES, recipients: [], roleLabels: {} };
const KEPT: DocWriting = {
  status: "written",
  blocks: [{ kind: "heading", text: "Fee disputes" }, { kind: "paragraph", text: "Tidewell may go to the bar's program." }],
  from: [],
  records: [],
  needed: ["Retainer"],
  unsure: ["30 days"],
  kept: { id: "c-1", title: "Fee disputes go to arbitration", starter: false, content: markupToDoc("## Fee disputes\n\n{{Client.Name}} may go to the bar's program.") as DocJSON },
};
const OWN: DocWriting = { status: "written", blocks: [{ kind: "paragraph", text: "Either of us may ask for mediation." }], from: [], records: [], needed: [], unsure: [] };
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const changed = vi.fn<(doc: PMDoc) => void>();
const settle = vi.fn(async () => true);
const control = createRef<WriteControl>();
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
        <ClausesPanel editor={ready} onWrite={(request) => control.current?.open(request && ready ? { request, picks: [], at: ready.state.selection.to } : undefined)} />
        <AgreementEditor doc={DRAFT} facts={FACTS} onChange={changed} onReady={onReady} />
        <WriteCard agreement={{ id: "a1", recipients: [] }} values={VALUES} editor={ready} control={control} editing settle={settle} />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
const card = () => document.querySelector<HTMLElement>("[data-spector-card]");
const named = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => named(name)!.click());
const frames = (ms = 40) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const type = (field: HTMLTextAreaElement | HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const sent = () => JSON.parse(fetched.mock.lastCall![1].body as string) as Record<string, unknown>;
const lines = () => (editor.getJSON() as PMDoc).content.map((b) => (b.content ?? []).map((n) => n.text ?? `<${n.attrs?.key ?? n.attrs?.kind}>`).join(""));

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetched);
  fetched.mockImplementation(async (_url, init) => {
    const { fresh, redo } = JSON.parse(init.body as string) as { fresh?: true; redo?: object };
    return Response.json({ writing: fresh || redo ? OWN : KEPT, notRead: ["Harbor Point is another client, so their records weren't read for this."] });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<Page />));
  editor.view.coordsAtPos = () => ({ left: 100, right: 100, top: 200, bottom: 220 });
  act(() => void editor.commands.setTextSelection(20));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const askFor = async (request: string) => {
  await click("Write a clause with Spector");
  await frames();
  await type(card()!.querySelector("textarea")!, request);
  await click("Write");
};

describe("a clause for a draft", () => {
  it("asks the agreement's route once the text is saved, says whose clause it is, and puts that in only on Use it", async () => {
    await askFor("What if we disagree about fees?");
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/agreements/a1/write");
    expect(sent()).toEqual({ request: "What if we disagree about fees?", after: 2, picks: [] });
    const said = card()!.textContent;
    expect(said).toContain("Your firm's clause “Fee disputes go to arbitration”, word for word.");
    expect(said).toContain("You asked for this, and the clause doesn't say it: 30 days");
    expect(said).toContain("Left blank for you: Retainer");
    expect(said).toContain("Harbor Point is another client");
    expect(said).toContain("Goes into the text as your own edit. Undo takes it back.");
    expect(said).not.toContain("suggestion");
    expect(changed).not.toHaveBeenCalled();

    await click("Use it");
    expect(lines()).toEqual(["Letter", "Fees", "We will bill <Client.Name> each month.", "Fee disputes", "<Client.Name> may go to the bar's program.", "<signature>"]);
    expect(changed).toHaveBeenCalled();
    expect(card()).toBeNull();
    act(() => void editor.commands.undo());
    expect(lines()).toHaveLength(4);
  });

  it("writes a new one when the library's isn't what they want", async () => {
    await askFor("What if we disagree about fees?");
    expect(named("Try again")).toBeUndefined();
    await click("Write a new one");
    expect(sent()).toMatchObject({ fresh: true, request: "What if we disagree about fees?" });
    expect(card()!.textContent).not.toContain("word for word");
    await click("Use it");
    expect(lines()).toContain("Either of us may ask for mediation.");
  });

  it("is Spector's text again once it's changed, and no longer called the firm's clause", async () => {
    await askFor("What if we disagree about fees?");
    await click("Shorter");
    expect(sent()).toMatchObject({ redo: { draft: KEPT.status === "written" ? KEPT.blocks : [], earlier: [], change: "Make it shorter.", clause: "c-1" } });
    expect(card()!.textContent).not.toContain("Your firm's clause");
    expect(named("Try again")).toBeDefined();
  });

  it("says what the clause it's written from also has, and goes on from that clause however often it's changed", async () => {
    const from: DocWriting = { ...OWN, basedOn: { id: "c-9", title: "Our rates", starter: false }, leftOut: ["Initials for Jordan Pike", "its fee table"] };
    fetched.mockImplementation(async () => Response.json({ writing: from }));
    await askFor("Our rates, for ten months");
    expect(card()!.textContent).toContain("Written from your firm's clause “Our rates”.");
    expect(card()!.textContent).toContain("That clause also has: Initials for Jordan Pike, its fee table. Add what's still needed yourself, once this is in.");
    for (const change of ["Shorter", "More formal"]) {
      await click(change);
      expect(sent()).toMatchObject({ redo: { clause: "c-9" } });
    }
  });

  it("can only be used as it is when it's more than can be sent back to be changed", async () => {
    const long: DocWriting = { ...(KEPT as typeof OWN), blocks: Array.from({ length: 41 }, (_, i) => ({ kind: "numbered" as const, text: `Term ${i}` })) };
    fetched.mockImplementation(async () => Response.json({ writing: long }));
    await askFor("Our standard terms");
    expect(card()!.textContent).toContain("It's too long to change here. Use it, then select the part to change.");
    expect(named("Shorter") ?? named("More formal") ?? card()!.querySelector("textarea")).toBeFalsy();
    expect(named("Write a new one")).toBeDefined();
    await click("Use it");
    expect(card()).toBeNull();
  });

  it("writes what the clause library was searched for and doesn't have", async () => {
    await type(document.querySelector<HTMLInputElement>("input[type=search]")!, "mediation");
    await frames(260);
    await click("Write one with Spector");
    expect(sent()).toMatchObject({ request: "mediation" });
    expect(card()!.textContent).toContain("Fee disputes");
  });
});
