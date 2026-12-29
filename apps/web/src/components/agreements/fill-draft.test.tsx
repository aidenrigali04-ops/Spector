// @vitest-environment jsdom
import { draftBlanks, markupToDoc, missingVariables, partyNames, variablesIn, type PMDoc } from "@spector/core/agreements";
import type { BlankValue, DocFill, FilledBlank } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { act, useCallback, useState, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgreementDetail } from "@/server/agreements/queries";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";

const { refresh, agreementAction } = vi.hoisted(() => ({ refresh: vi.fn(), agreementAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction }));

const { default: AgreementEditor } = await import("./agreement-editor");
const { FillDraft, useDraftFill } = await import("./fill-draft");
const { docOf } = await import("./rearrange");

/*
 * A draft's blanks in Spector's panel, over the agreement's own editor: a variable is filled through its action and undone
 * from its row, a blank in the text is an edit, and nothing goes in that nobody pressed. The action is stood in for here:
 * what it does is in server/agreements/fill-route.test.ts.
 */

const DRAFT = markupToDoc(
  "# Letter\n\n{{Client.Name}} pays {{Fee.HourlyRate}} per hour, at a rate of {{Fee.HourlyRate}} an hour for all of it.\n\nThe retainer is {{Fee.Retainer}}, and work ends by [NEEDED: the closing date].\n\nWe do {{Engagement.Scope}}.\n\n[[signature:client]]\n\nDate: {{Agreement.Date}}",
);
const RECIPIENTS = [{ role_key: "client", name: "Jordan Pike" }];
const from = (title: string): BlankValue["from"] => ({ kind: "agreement", title, of: "Matter 2027-0001", href: `/agreements/${title}` });
const VALUES: Record<string, BlankValue[]> = {
  "Fee.HourlyRate": [{ text: "$450 per hour", from: null, also: [], look: "Sam Reyes’s rate" }],
  "Fee.Retainer": [{ text: "$5,000", from: from("Letter"), also: [] }, { text: "$2,500", from: from("Waiver"), also: [] }],
  "the closing date": [{ text: "June 1, 2027", from: from("Letter"), also: [] }],
  "Engagement.Scope": [{ text: "the lease renewal", from: from("Letter"), also: [] }],
};
let vars: Record<string, string>;
const READ = { "Client.Name": "Tidewell" };
const found = (over: Partial<Extract<DocFill, { status: "filled" }>> = {}): DocFill => {
  const { blanks, signing, skipped } = draftBlanks(DRAFT, READ, partyNames(RECIPIENTS));
  return { status: "filled", blanks: blanks.map((b): FilledBlank => ({ ...b, values: VALUES[b.key ?? b.asks] ?? [] })), signing, skipped, more: 0, ...over };
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const comes = (fill: DocFill, notRead: string[] = []) => fetched.mockResolvedValueOnce(Response.json({ fill, reads: { values: READ, roles: partyNames(RECIPIENTS) }, notRead }));
const onShow = vi.fn();
const notify = vi.fn();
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

function Page({ asks, why, variables }: { asks: number; why: string | null; variables: Record<string, string> }) {
  const [doc, setDoc] = useState<PMDoc>(DRAFT);
  const [ready, setReady] = useState<Editor | null>(null);
  const onReady = useCallback((e: Editor | null) => {
    setReady(e);
    if (e) editor = e;
  }, []);
  const filling = useDraftFill("a1", asks, async () => true);
  const agreement = { id: "a1", content: doc, variables, recipients: RECIPIENTS, usedVariables: variablesIn(doc), missing: missingVariables(doc, variables) } as unknown as AgreementDetail;
  return (
    <ShellContext.Provider value={{ notify } as unknown as ContextType<typeof ShellContext>}>
      <TooltipProvider>
        <AgreementEditor doc={DRAFT} facts={{ variables, recipients: [], roleLabels: {} }} onChange={setDoc} onReady={onReady} />
        <FillDraft checking={filling} host={{ editor: ready, why, onShow }} agreement={agreement} />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
let last = { asks: 1, why: null as string | null };
const show = async (props: Partial<typeof last> = {}) => {
  last = { ...last, ...props };
  await act(async () => root.render(<Page {...last} variables={vars} />));
  await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
};
const named = (b: HTMLElement) => b.getAttribute("aria-label") ?? b.textContent!.trim();
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => named(b) === name);
const press = async (name: string) => {
  const it = button(name);
  if (!it) throw new Error(`no button "${name}"; there are: ${[...document.querySelectorAll("button")].map(named).join(" | ")}`);
  await act(async () => it.click());
  await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
};
const said = () => document.querySelector("section[aria-label='Fill in the blanks']")?.textContent ?? "";
const words = () => docOf(editor).content.map((b) => (b.content ?? []).map((n) => n.text ?? `{${String(n.attrs?.key ?? n.attrs?.kind)}}`).join(""));

beforeEach(() => {
  vars = { ...READ };
  last = { asks: 1, why: null };
  vi.stubGlobal("fetch", fetched);
  // As the server does it: all or none, each only while it reads as expected. The page is read again after.
  agreementAction.mockImplementation(async (_: string, { values, expected }: { values: Record<string, string>; expected: Record<string, string> }) => {
    if (Object.entries(expected).some(([k, v]) => (vars[k] ?? "") !== v)) return { ok: false, error: "invalid", message: "It has been changed since." };
    vars = Object.fromEntries(Object.entries({ ...vars, ...values }).filter(([, v]) => v));
    return { ok: true, data: { variables: vars } };
  });
  document.body.innerHTML = "<div id=r></div>";
  root = createRoot(document.getElementById("r")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.clearAllMocks();
});

describe("a draft's blanks", () => {
  it("are listed with what's on file, where it's kept, and what is left to whom, and nothing goes in by itself", async () => {
    comes(found(), ["The invoices couldn't be read right now."]);
    await show();
    expect(fetched.mock.calls[0]![0]).toBe("/api/agreements/a1/fill");
    for (const part of ["5 blanks found, and the records have something for 4.", "Sam Reyes’s rate", "There's more than one answer on file. Pick one.", "For you to fill in", "One field is left for whoever signs.", "The invoices couldn't be read right now."]) expect(said()).toContain(part);
    expect([...document.querySelectorAll("section[aria-label='Fill in the blanks'] a")].map((a) => a.getAttribute("href"))).toContain("/agreements/Waiver");
    expect([...document.querySelectorAll("section[aria-label='For you to fill in'] button")].map((b) => named(b as HTMLElement))).toEqual(["Show in the text: Date"]);
    expect(agreementAction).not.toHaveBeenCalled();
    expect(words()[2]).toContain("[NEEDED: the closing date]");
  });

  it("are filled one at a time: a variable by its action, a value that fits the words around it, and undone while it's still that", async () => {
    comes(found());
    await show();
    await press("Fill: Hourly rate");
    expect(agreementAction).toHaveBeenLastCalledWith("set_agreement_variables", { agreement_id: "a1", values: { "Fee.HourlyRate": "$450" }, expected: { "Fee.HourlyRate": "" } });
    expect(refresh).toHaveBeenCalled();
    // Known before the page has been read again, and the same after.
    expect(button("Undo: Hourly rate")).toBeDefined();
    expect(document.activeElement).toBe(button("Fill: the closing date"));
    await show();
    expect(said()).toContain("1 filled.");
    await press("Undo: Hourly rate");
    expect(vars).toEqual(READ);
    await show();
    expect(document.activeElement).toBe(button("Fill: Hourly rate"));

    await press("Use this: $5,000, for Retainer");
    // Somebody has changed it since: it's theirs now.
    vars = { ...vars, "Fee.Retainer": "$6,000" };
    await press("Undo: Retainer");
    expect(notify).toHaveBeenLastCalledWith("It has been changed since.");
    expect(vars["Fee.Retainer"]).toBe("$6,000");
    await show();
    expect(said()).toContain("This has been filled in or changed.");
    expect(button("Undo: Retainer")).toBeUndefined();
  });

  it("are filled together when there's one answer: the text's as an edit, the variables' at once", async () => {
    comes(found());
    await show();
    await press("Fill all 2");
    expect(words()[2]).toBe("The retainer is {Fee.Retainer}, and work ends by June 1, 2027.");
    expect(agreementAction).toHaveBeenCalledTimes(1);
    expect(vars).toEqual({ ...READ, "Engagement.Scope": "the lease renewal" });
    await show();
    expect(said()).toContain("2 filled.");
    // A signer's field, and the variables' places, are as they were.
    expect(words().slice(3)).toEqual(["We do {Engagement.Scope}.", "{signature}", "Date: {Agreement.Date}"]);
    await act(async () => void editor.commands.undo());
    expect(words()[2]).toContain("[NEEDED: the closing date]");
  });

  it("stay as they are when the value can't be set, when somebody else has filled one, and when the text can't change", async () => {
    comes(found());
    await show();
    agreementAction.mockResolvedValueOnce({ ok: false, error: "failed", message: "Couldn't save that." });
    await press("Fill: Scope of work");
    expect(notify).toHaveBeenLastCalledWith("Couldn't save that.");
    expect(button("Fill: Scope of work")).toBeDefined();
    vars = { ...vars, "Engagement.Scope": "theirs" };
    await show();
    expect(button("Fill: Scope of work")).toBeUndefined();
    await show({ why: "Go back to Edit to make these." });
    expect(button("Fill: Hourly rate")!.disabled).toBe(true);
    expect(said()).toContain("Go back to Edit to make these.");
  });

  it("are each set when two are pressed one after the other, a second press sets none twice, and it says so when it can't be reached", async () => {
    comes(found());
    await show();
    const save = agreementAction.getMockImplementation()!;
    const waiting: (() => void)[] = [];
    agreementAction.mockImplementation(async (...asked: Parameters<typeof save>) => (await new Promise<void>((go) => waiting.push(go)), save(...asked)));
    await press("Fill: Hourly rate");
    await press("Fill: Hourly rate");
    await press("Fill: Scope of work");
    expect(agreementAction).toHaveBeenCalledTimes(2);
    for (const go of waiting) await act(async () => go());
    expect(vars).toMatchObject({ "Fee.HourlyRate": "$450", "Engagement.Scope": "the lease renewal" });
    expect(notify).not.toHaveBeenCalled();
    await show();
    for (const name of ["Undo: Hourly rate", "Undo: Scope of work"]) expect(button(name), name).toBeDefined();

    agreementAction.mockRejectedValue(new TypeError("Failed to fetch"));
    await press("Undo: Hourly rate");
    expect(notify).toHaveBeenLastCalledWith("Spector couldn't be reached. Check your connection and try again.");
    expect(button("Undo: Hourly rate")).toBeDefined();
    await press("Use this: $5,000, for Retainer");
    expect(notify).toHaveBeenCalledTimes(2);
    expect(button("Use this: $5,000, for Retainer")).toBeDefined();
  });

  it("show where one is, and are followed when the text around them changes", async () => {
    comes(found());
    await show();
    await act(async () => void editor.commands.insertContentAt(1, "Our "));
    await press("Show in the text: Scope of work");
    const spot = onShow.mock.lastCall![0] as { from: number };
    expect(editor.state.doc.nodeAt(spot.from)?.attrs.key).toBe("Engagement.Scope");
    // Its variable taken out of the text, there's nothing left to fill.
    await act(async () => void editor.commands.deleteRange({ from: spot.from, to: spot.from + 1 }));
    expect(button("Fill: Scope of work")).toBeUndefined();
  });

  it("aren't offered where there are none, and it says so when it's asked for all the same", async () => {
    vars = { "Client.Name": "Tidewell", "Fee.HourlyRate": "$450", "Fee.Retainer": "$1", "Engagement.Scope": "x", "Agreement.Date": "May 1, 2027" };
    await show({ asks: 0 });
    expect(button("Fill in the blanks")).toBeDefined();
    await act(async () => void editor.commands.setContent(markupToDoc("{{Client.Name}} agrees.")));
    expect(button("Fill in the blanks")).toBeUndefined();
    comes({ status: "no_blanks", signing: 1, skipped: [] });
    await show({ asks: 1 });
    expect(said()).toContain("There's no blank to fill in this agreement. Spector looks for variables with no value,");
    expect(said()).toContain("One field is left for whoever signs.");
    comes({ status: "refused" });
    await press("Look again");
    expect(said()).toContain("Spector couldn't go through the records for this agreement's blanks.");
  });
});
