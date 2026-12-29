// @vitest-environment jsdom
import type { AgreementPlan, AgreementPlanning } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { AgreementTemplate } from "@/server/agreements/queries";

const { agreementAction, clientForAgreement, notify, push } = vi.hoisted(() => ({ agreementAction: vi.fn(), clientForAgreement: vi.fn(), notify: vi.fn(), push: vi.fn() }));
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction, clientForAgreement }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push, replace: vi.fn() }) }));

const { NewAgreementDialog } = await import("./new-agreement-dialog");

/*
 * New agreement from the lawyer's own words: the plan is asked for once, the template is named with a way to use another
 * or none, and nothing is made until Create, which makes the draft by the actions a person's own go by. What the server
 * answers is stood in for: that's in server/agreements/plan-route.test.ts.
 */

const template = (id: string, name: string) => ({ id, name, description: "", category: "fees", roles: [{ key: "client", kind: "signer", label: "Client" }], preview: [name], source: "spector" }) as unknown as AgreementTemplate;
const TEMPLATES = [template("t-hourly", "Hourly fee agreement"), template("t-flat", "Flat fee agreement")];
const PLAN: AgreementPlan = {
  template: { id: "t-hourly", name: "Hourly fee agreement" },
  partly: false,
  called: "",
  parts: [
    { kind: "change", name: "Invoices", words: ["due in 15 days"], covers: "", section: "Invoices" },
    { kind: "add", name: "Late fees", words: ["a late fee of 1%"], covers: "", section: null },
    { kind: "there", name: "Ending", words: ["either side can end it"], covers: "", section: "Ending" },
  ],
  values: [{ key: "Fee.Retainer", label: "Retainer", value: "$5,000" }],
  signing: ["Jordan signs"],
  unplaced: ["in blue ink"],
};
const NONE: AgreementPlan = { template: null, partly: false, called: "Consulting agreement", parts: [{ kind: "add", name: "Scope", words: [], covers: "What the work is.", section: null }], values: [], signing: [], unplaced: [] };

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const plans = (planning: AgreementPlanning) => fetched.mockResolvedValueOnce(Response.json({ planning }));
const askedWith = () => fetched.mock.calls.filter(([url]) => url === "/api/agreements/draft").map(([, init]) => JSON.parse(init!.body as string) as Record<string, unknown>);

let root: Root;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (url.startsWith("/api/chats/choice") ? Promise.resolve(Response.json({ notice: null })) : fetched(url, init)));
  clientForAgreement.mockResolvedValue({ client: { id: "c-1", name: "Bellhaven" }, matters: [{ id: "m-1", number: "2027-0001", title: "Contract dispute", closed: false }], people: [{ id: "p-1", name: "Jordan Pike", title: null, email: "jordan@example.com" }] });
  agreementAction.mockImplementation(async (name: string) => (name === "create_agreement" ? { ok: true, data: { agreement_id: "a-9" } } : { ok: true, data: {} }));
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetched.mockReset();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (name: string | RegExp) => [...document.querySelectorAll<HTMLElement>("button, [role='menuitem']")].find((b) => (typeof name === "string" ? b.textContent?.trim() === name : name.test(b.textContent ?? "")));
const press = async (name: string | RegExp) => {
  await act(async () => button(name)!.click());
  await settle();
};
const says = () => document.querySelector("[role='dialog']")?.textContent ?? "";
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const field = (label: string) => document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent === label)!.htmlFor) as HTMLInputElement;

async function open(describes = true, client: { id: string; name: string } | null = { id: "c-1", name: "Bellhaven" }) {
  act(() =>
    root.render(
      <TooltipProvider>
        <NewAgreementDialog open onOpenChange={() => {}} templates={TEMPLATES} initialTemplate={null} initialClient={client as never} describes={describes} />
      </TooltipProvider>,
    ),
  );
  await settle();
}
async function describeIt(words = "Hourly, $5,000 retainer") {
  await press(/^Describe it/);
  await type(document.querySelector("textarea")!, words);
  await press("Find a template");
}

describe("a new agreement in the lawyer's words", () => {
  it("is offered over the templates only where Spector plans them", async () => {
    await open(false);
    expect(button(/^Describe it/)).toBeUndefined();
    await open();
    expect(button(/^Describe it/)).toBeDefined();
    expect(says()).toContain("Hourly fee agreement");
  });

  it("names the closest template, says what it says of each thing asked for, and makes nothing yet", async () => {
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    expect(askedWith()).toEqual([{ request: "Hourly, $5,000 retainer", client_id: "c-1", matter_id: "m-1" }]);
    for (const words of [
      "The closest of your templates. It goes in word for word.",
      "“due in 15 days”The template says otherwise under “Invoices”. To change.",
      "“a late fee of 1%”Not in the template. To add.",
      "The template says it under “Ending”.",
      "Not placed",
      "“in blue ink”",
      "“Jordan signs”: that's yours to set. Pick who signs for the client here",
    ])
      expect(says()).toContain(words);
    expect(field("Retainer").value).toBe("$5,000");
    expect(says()).not.toMatch(/fits|suitable|valid|enforceable/i);
    expect(agreementAction).not.toHaveBeenCalled();
  });

  it("says so when it read only part of a long template, and doesn't say the rest lacks a thing", async () => {
    await open();
    plans({ status: "planned", plan: { ...PLAN, partly: true } });
    await describeIt();
    expect(says()).toContain("It’s too long for Spector to read whole: only its first part was compared with what you asked for.");
    expect(says()).toContain("“a late fee of 1%”Not in the part Spector read. Look for it in the rest before you add it.");
    expect(says()).not.toContain("Not in the template");
  });

  it("creates the draft from the template, fills its blanks as they stand, and keeps what's left to do", async () => {
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    await type(field("Retainer"), "$6,000");
    await press("Create agreement");
    expect(agreementAction.mock.calls).toEqual([
      ["create_agreement", { template_id: "t-hourly", client_id: "c-1", matter_id: "m-1", title: "Hourly fee agreement · Contract dispute", contact_person_id: "p-1" }],
      ["set_agreement_variables", { agreement_id: "a-9", values: { "Fee.Retainer": "$6,000" }, expected: { "Fee.Retainer": "" } }],
    ]);
    expect(push).toHaveBeenCalledWith("/agreements/a-9?ai=1");
    const kept = JSON.parse(window.sessionStorage.getItem("spector:agreements:plan:a-9")!) as { rows: { name: string; kind: string; state: string }[]; signing: string[] };
    expect(kept.rows.map((r) => [r.kind, r.name, r.state])).toEqual([["change", "Invoices", "open"], ["add", "Late fees", "open"], ["add", "in blue ink", "open"]]);
    expect(kept.signing).toEqual(["Jordan signs"]);
  });

  it("opens the draft all the same when its blanks couldn't be filled, and says so", async () => {
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    agreementAction.mockImplementation(async (name: string) => (name === "create_agreement" ? { ok: true, data: { agreement_id: "a-9" } } : { ok: false, message: "Someone else changed it." }));
    await press("Create agreement");
    expect(notify).toHaveBeenCalledWith("The blanks weren't filled in: Someone else changed it.", { tone: "danger" });
    expect(push).toHaveBeenCalledWith("/agreements/a-9?ai=1");
  });

  it("says of what they want left out only that it wasn't found, which is all that was looked at", async () => {
    await open();
    plans({ status: "planned", plan: { ...PLAN, parts: [{ kind: "there", name: "Fee shifting", words: ["no fee shifting"], covers: "", section: null }] } });
    await describeIt();
    expect(says()).toContain("“no fee shifting”Spector didn’t find it in the template.");
  });

  it("says a template is the one they picked, once they did", async () => {
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    expect(says()).toContain("The closest of your templates. It goes in word for word.");
    plans({ status: "planned", plan: { ...PLAN, template: { id: "t-flat", name: "Flat fee agreement" } } });
    await act(async () => void button("Use another")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    await press("Flat fee agreement");
    expect(askedWith().at(-1)).toMatchObject({ template_id: "t-flat" });
    expect(says()).toContain("The one you picked. It goes in word for word.");
    expect(says()).not.toContain("The closest of your templates");
  });

  it("is planned again for no template, and starts from a blank page then", async () => {
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    plans({ status: "planned", plan: NONE });
    await press("None of these");
    expect(askedWith().at(-1)).toMatchObject({ template_id: null });
    expect(says()).toContain("None of your templates is used.");
    expect(says()).toContain("What the work is.Spector suggests it. To add.");
    expect(button("None of these")).toBeUndefined();
    await press("Create agreement");
    expect(agreementAction).toHaveBeenCalledTimes(1);
    expect(agreementAction).toHaveBeenCalledWith("create_agreement", expect.objectContaining({ template_id: null, title: "Consulting agreement · Contract dispute" }));
  });

  it("isn't asked for twice for the same words, and is for others", async () => {
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    await press("Your words");
    expect(document.querySelector("textarea")!.value).toBe("Hourly, $5,000 retainer");
    await press("Find a template");
    expect(askedWith()).toHaveLength(1);
    expect(says()).toContain("The closest of your templates.");
    await press("Your words");
    plans({ status: "planned", plan: NONE });
    await type(document.querySelector("textarea")!, "A consulting agreement");
    await press("Find a template");
    expect(askedWith()).toHaveLength(2);
  });

  it("leaves an answer to words that were changed meanwhile, and asks again when they press it", async () => {
    await open();
    let come: (r: Response) => void = () => {};
    fetched.mockReturnValueOnce(new Promise((r) => (come = r)));
    await describeIt();
    expect(says()).toContain("Reading your templates…");
    await type(document.querySelector("textarea")!, "Hourly, $5,000 retainer, and no arbitration");
    expect(says()).not.toContain("Reading your templates…");
    await act(async () => come(Response.json({ planning: { status: "planned", plan: PLAN } })));
    await settle();
    expect(says()).not.toContain("The closest of your templates.");
    plans({ status: "planned", plan: PLAN });
    await press("Find a template");
    expect(askedWith().at(-1)).toMatchObject({ request: "Hourly, $5,000 retainer, and no arbitration" });
    expect(says()).toContain("The closest of your templates.");
  });

  it("suggests no name longer than one may be", async () => {
    clientForAgreement.mockResolvedValue({ client: { id: "c-1", name: "Bellhaven" }, matters: [{ id: "m-1", number: "1", title: "In re ".repeat(33), closed: false }], people: [] });
    await open();
    plans({ status: "planned", plan: PLAN });
    await describeIt();
    await press("Create agreement");
    expect((agreementAction.mock.calls[0]![1] as { title: string }).title.length).toBeLessThanOrEqual(200);
  });

  it("asks whose it is before anything is sent", async () => {
    await open(true, null);
    await describeIt();
    expect(askedWith()).toEqual([]);
    expect(says()).toContain("Pick the client this agreement is for.");
  });

  it("says why when it isn't planned, and keeps their words", async () => {
    await open();
    plans({ status: "declined", why: "That's a question, not an agreement." });
    await describeIt("What's the deadline?");
    expect(says()).toContain("That's a question, not an agreement.");
    fetched.mockResolvedValueOnce(Response.json({ error: "Spector can't read them." }, { status: 403 }));
    await press("Find a template");
    expect(says()).toContain("Spector can't read them.");
    fetched.mockRejectedValueOnce(new Error("offline"));
    await press("Find a template");
    expect(document.querySelector("textarea")!.value).toBe("What's the deadline?");
    expect(agreementAction).not.toHaveBeenCalled();
  });
});
