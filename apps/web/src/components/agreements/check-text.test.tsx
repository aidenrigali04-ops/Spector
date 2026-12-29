// @vitest-environment jsdom
import { markupToDoc, partyNames, readableBody, type PMDoc } from "@spector/core/agreements";
import type { DocFix, DocJSON, DocProof } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { UNSAVED } from "./card-words";
import { CheckText, useTextCheck } from "./check-text";

/*
 * A draft proofread in Spector's panel: Docs' list of slips (components/docs/proofread.test.tsx), on a text whose
 * variables read as their values. A fix is an edit of the open text.
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ findClauses: vi.fn(async () => []), saveClause: vi.fn() }));
const { default: AgreementEditor } = await import("./agreement-editor");

const DRAFT = markupToDoc("# Letter\n\nWe will send {{Client.Name}} a invoice each month.\n\nThe principle contact is {{Contact.Name}}, who will recieve it.\n\nSigned: [[signature:client]]");
const VALUES = { "Client.Name": "Tidewell", "Contact.Name": "Jordan Pike" };
const RECIPIENTS = [{ role_key: "client", name: "Jordan Pike" }];
const reads = (content: DocJSON) => readableBody(content as PMDoc, VALUES, partyNames(RECIPIENTS)) as DocJSON;
const FACTS = { variables: VALUES, recipients: [], roleLabels: {} };
const fix = (index: number, start: number, was: string, now: string, before: string, after: string, look?: DocFix["look"]): DocFix => ({ index, start, end: start + was.length, was, now, before, after, ...(look ? { look } : {}) });
/** As the server gives them: the words around each have the values, not the variables. */
const FOUND: DocProof = {
  status: "checked",
  fixes: [
    fix(1, 15, "a", "an", "We will send Tidewell ", " invoice each month."),
    fix(2, 4, "principle", "principal", "The ", " contact is Jordan Pike, who will recieve it.", "meaning"),
    fix(2, 38, "recieve", "receive", "The principle contact is Jordan Pike, who will ", " it."),
  ],
  next: null,
  skipped: ["fees"],
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const changed = vi.fn<(doc: PMDoc) => void>();
const onShow = vi.fn();
const settle = vi.fn(async () => true);
let root: Root;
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

function Page({ asks, why }: { asks: number; why: string | null }) {
  const [ready, setReady] = useState<Editor | null>(null);
  const onReady = useCallback((e: Editor | null) => {
    setReady(e);
    if (e) editor = e;
  }, []);
  const checking = useTextCheck("a1", asks, settle);
  return (
    <TooltipProvider>
      <AgreementEditor doc={DRAFT} facts={FACTS} onChange={changed} onReady={onReady} />
      <CheckText checking={checking} host={{ editor: ready, why, reads, onShow }} />
    </TooltipProvider>
  );
}
const show = async (props: Partial<{ asks: number; why: string | null }> = {}) => {
  await act(async () => root.render(<Page asks={0} why={null} {...props} />));
  // One asked for on the toolbar starts once the page is drawn.
  await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
};
const section = () => document.querySelector("section[aria-label='Check the text']")!;
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const click = (name: string) => act(async () => (button(name) ?? expect.fail(`no button “${name}”`)).click());
const lines = () => (editor.getJSON() as PMDoc).content.map((b) => (b.content ?? []).map((n) => n.text ?? `<${n.attrs?.key ?? n.attrs?.kind}>`).join(""));

beforeEach(() => {
  vi.clearAllMocks();
  settle.mockResolvedValue(true);
  vi.stubGlobal("fetch", fetched);
  fetched.mockImplementation(async () => Response.json({ proof: FOUND }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("proofreading a draft", () => {
  it("reads the draft once it's saved, and lists its slips: nothing changes until one is fixed, as an edit one undo takes back", async () => {
    await show();
    await click("Proofread it");
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/agreements/a1/proofread");
    expect(JSON.parse(fetched.mock.lastCall![1].body as string)).toEqual({ from: 0 });
    expect(section().textContent).toContain("3 slips found.");
    expect(section().textContent).toContain("Not checked: the fee table.");
    expect(changed).not.toHaveBeenCalled();

    // The two plain ones together. What could change the meaning is looked at by itself.
    await click("Fix all 2");
    expect(lines()).toEqual(["Letter", "We will send <Client.Name> an invoice each month.", "The principle contact is <Contact.Name>, who will receive it.", "Signed: <signature>"]);
    expect(changed).toHaveBeenCalled();
    expect(section().querySelector("[aria-label='Look at these first']")!.textContent).toContain("This could change what it says.");
    act(() => void editor.commands.undo());
    expect(lines()[1]).toBe("We will send <Client.Name> a invoice each month.");
    await click("Fix “principle”");
    expect(lines()[2]).toBe("The principal contact is <Contact.Name>, who will recieve it.");
    await click("Show “recieve” in the text");
    expect(onShow).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ state: "open" }));
  });

  it("starts when it's asked for on the toolbar, once for each time, and is kept as the page is drawn again", async () => {
    await show({ asks: 1 });
    expect(fetched).toHaveBeenCalledOnce();
    await click("Fix “a”");
    await show({ asks: 1 });
    expect(fetched).toHaveBeenCalledOnce();
    expect(section().textContent).toContain("3 slips found. 1 fixed.");
    await show({ asks: 2 });
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("can be stopped, and what comes of it then isn't shown", async () => {
    let answer: (r: Response) => void = () => {};
    fetched.mockImplementation(() => new Promise((done) => (answer = done)));
    await show();
    await click("Proofread it");
    expect(section().getAttribute("aria-busy")).toBe("true");
    await click("Stop");
    expect(fetched.mock.lastCall![1].signal!.aborted).toBe(true);
    await act(async () => answer(Response.json({ proof: FOUND })));
    expect(section().textContent).not.toContain("slips found");
    expect(button("Proofread it")).toBeDefined();
  });

  it("says why when it can't: not saved, refused, nothing to read, or no text to change now", async () => {
    settle.mockResolvedValue(false);
    await show();
    await click("Proofread it");
    expect(section().textContent).toContain(UNSAVED);
    expect(fetched).not.toHaveBeenCalled();
    settle.mockResolvedValue(true);
    for (const [response, says] of [
      [Response.json({ error: "This agreement has been sent, so its text can't change." }, { status: 409 }), "This agreement has been sent, so its text can't change."],
      [Response.json({ proof: { status: "empty" } }), "There's no text in it to proofread yet."],
      [Response.json({ proof: { status: "refused" } }), "Spector couldn't proofread this agreement."],
      [Response.json({ proof: { status: "checked", fixes: [], next: null, skipped: [] } }), "Spector found nothing to fix."],
    ] as const) {
      fetched.mockResolvedValueOnce(response);
      await click("Proofread it again");
      expect(section().textContent).toContain(says);
    }
    await click("Proofread it again");
    await show({ why: "Go back to Edit to make these." });
    expect(section().textContent).toContain("Go back to Edit to make these.");
    expect(button("Fix “a”")!.disabled).toBe(true);
  });
});
