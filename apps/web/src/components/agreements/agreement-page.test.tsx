// @vitest-environment jsdom
import { markupToDoc, type SendTodo } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { AgreementDetail, OutboxMessage } from "@/server/agreements/queries";
import type { ViewOnly } from "@/server/crm/view-only";

/*
 * A sent agreement's page as the firm reads it: what its header says it's filed under, what a step of its progress
 * opens, and the copies to pass on. Drafts load the editor, which has its own tests.
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: vi.fn(), approvalStateFor: vi.fn(), markOutboxHandled: vi.fn(), saveAgreementBody: vi.fn() }));
const takeOff = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/onboarding-actions", () => ({ takeEngagementOffMatter: takeOff }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// What loads on its own: here, only Spector's panel is drawn, as what it was given.
let panel: { hidden: boolean; modal: boolean; asked: number; toPassOn: number; todos: SendTodo[]; onFix: (t: SendTodo) => void; onShowWords: (words: string) => void; onClose: () => void } | null = null;
vi.mock("next/dynamic", () => ({
  default: () => (props: object) => {
    if ("onFix" in props) panel = props as typeof panel;
    return null;
  },
}));

const { AgreementView } = await import("./agreement-view");
const { ShellContext } = await import("../shell/shell-context");

const NOW = "2026-12-14T15:00:00Z";
const person = (id: string, name: string, over: object = {}) => ({
  id,
  name,
  email: `${id}@example.com`,
  role: "signer",
  status: "sent",
  color: 0,
  signing_order: 1,
  role_key: id,
  person_id: null,
  viewed_at: null,
  completed_at: null,
  decline_reason: null,
  in_app: false,
  turn: false,
  access_code: false,
  ...over,
});
const copy = (id: string, to_name: string, link_path: string | null) =>
  ({ id, agreement_id: "a1", agreement_title: "Engagement letter", client_name: "Bellhaven", recipient_id: id, kind: "completed", to_name, to_email: `${id}@example.com`, subject: "Signed", body: "Signed.", link_path, created_at: NOW, handled_at: null, handled_how: null, handled_by_name: null }) as OutboxMessage;

const agreement = (over: object = {}) =>
  ({
    id: "a1",
    title: "Engagement letter",
    status: "sent",
    client_id: "c1",
    client_name: "Bellhaven Marine Supply",
    matter_id: "m1",
    matter_number: "2026-0107",
    matter_title: "Harbor lease",
    owner_id: "u-dana",
    owner_name: "Dana Okafor",
    value_cents: 500_000,
    currency: "USD",
    template_name: "Engagement letter",
    sent_at: "2026-12-12T15:00:00Z",
    expires_at: "2027-01-11T15:00:00Z",
    completed_at: null,
    voided_at: null,
    deleted_at: null,
    signing_order: true,
    content: markupToDoc("# Engagement letter\n\n[[signature:marcus]]"),
    variables: {},
    body_version: "v1",
    recipients: [person("marcus", "Marcus Hale"), person("lena", "Lena Ortiz", { signing_order: 2, status: "pending", color: 1 })],
    me: null,
    approval: { status: null, approver_id: null, approver_name: null, requested_at: null, decided_at: null, current: false, approver_can_decide: false },
    approvers: [],
    events: [],
    values: [],
    outbox: [],
    missing: [],
    usedVariables: [],
    fields: [],
    exclusions: [],
    canSend: true,
    ...over,
  }) as unknown as AgreementDetail;

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  panel = null;
  window.history.replaceState(null, "", "/agreements/a1");
});

const show = (a: AgreementDetail, openAi = false, filed: string | null = null, viewOnly: ViewOnly | null = null) =>
  act(() =>
    root.render(
      <ShellContext.Provider value={{ notify: vi.fn() } as never}>
        <TooltipProvider>
          <AgreementView agreement={a} filed={filed} viewOnly={viewOnly} reader={{ id: "u-dana" }} now={NOW} timeZone="America/New_York" openAi={openAi} />
        </TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button, [role=tab]")].find((b) => b.textContent?.includes(text))!;
const tab = (name: string) => act(() => button(name).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
const lit = () => [...document.querySelectorAll<HTMLElement>("[data-pointed]")].map((li) => li.dataset.recipient);

describe("an agreement's page", () => {
  it("says what it's filed under, with its value and expiry while it's open", () => {
    show(agreement());
    const line = host.querySelector("header p")!;
    expect(line.textContent).toBe("Bellhaven Marine Supply · 2026-0107 Harbor lease · $5,000 · expires Jan 11, 2027 · from Engagement letter");
    expect([...line.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/clients/c1", "/matters/m1"]);
    show(agreement({ status: "voided", voided_at: NOW, matter_id: null }));
    expect(host.querySelector("header p")!.textContent).not.toContain("expires");
  });

  it("lights a step's signer in Recipients, once: coming back to the tab doesn't do it again", () => {
    show(agreement());
    tab("Variables");
    act(() => button("Lena signs").click());
    expect(lit()).toEqual(["lena"]);
    tab("Variables");
    tab("Recipients");
    expect(document.querySelector("[data-recipient]")).not.toBeNull();
    expect(lit()).toEqual([]);
  });

  it("numbers a signer the same in the list as in the steps", () => {
    show(agreement());
    expect([...document.querySelectorAll("[data-recipient] [title^=Step]")].map((n) => n.textContent)).toEqual(["2", "3"]);
  });

  it("hands each copy over: a signer's by link, and for someone only copied in, the copy made for outside the firm", async () => {
    const signed = { status: "signed", completed_at: NOW };
    show(
      agreement({
        status: "completed",
        completed_at: NOW,
        recipients: [person("marcus", "Marcus Hale", signed), person("lena", "Lena Ortiz", { role: "cc", role_key: null, signing_order: 2 })],
        outbox: [copy("marcus", "Marcus Hale", "/sign/t1"), copy("lena", "Lena Ortiz", null)],
      }),
    );
    const step = button("2 copies to pass on");
    step.focus();
    act(() => step.click());
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Pass the signed copy on");
    const rows = [...dialog.querySelectorAll("li")];
    expect(rows[0]!.querySelector("a")).toBeNull();
    expect(rows[1]!.querySelector("a")!.getAttribute("href")).toBe("/agreements/a1/certificate?for=outside");
    // And the keyboard goes back to the step it was opened from.
    act(() => [...dialog.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Done")!.click());
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(step);
  });
});

describe("one the reader can only look at", () => {
  const looks = { ask: "Dana Okafor", request: { matterId: "m1", asked: false } };
  const open = async () => {
    await act(async () => void control("More actions")?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" })));
    return [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent);
  };
  const control = (label: string) => document.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
  const request = { ...copy("marcus", "Marcus Hale", `/sign/${"a".repeat(64)}`), kind: "request" } as OutboxMessage;
  const recipients = [person("marcus", "Marcus Hale", { turn: true }), person("lena", "Lena Ortiz", { signing_order: 2, status: "pending", color: 1 })];

  it("says who to ask, and passes on, changes and undoes nothing on one that's out", async () => {
    const out = agreement({ recipients, outbox: [request] });
    show(out, false, null, looks);
    expect(document.body.textContent).toContain("You can view this matter. Ask Dana Okafor if you need to work on it.");
    for (const words of ["link to pass on", "Copy link", "Sign in person", "Access code"]) expect(document.body.textContent).not.toContain(words);
    expect(control("Change Marcus Hale")).toBeNull();
    expect(await open()).toEqual(["Copy and audit trail"]);
    act(() => root.render(null));
    // The same one, for whoever works on it.
    show(out);
    expect(document.body.textContent).not.toContain("You can view this");
    expect(document.body.textContent).toContain("1 link to pass on");
    expect(control("Change Marcus Hale")).not.toBeNull();
  });

  it("is still theirs to sign, when they're one of its signers", () => {
    const me = { recipient_id: "marcus", role: "signer", status: "sent", turn: true, link_path: `/sign/${"b".repeat(64)}`, ahead: [], after: [], alongside: [] };
    show(agreement({ recipients, me }), false, null, looks);
    expect(document.querySelector(`a[href="/sign/${"b".repeat(64)}?from=spector"]`)?.textContent).toBe("Sign now");
  });

  it("a draft is read as its signers would: no editor, nothing left to do, no menu", async () => {
    show(agreement({ status: "draft", sent_at: null, missing: ["Fee.Retainer"], usedVariables: ["Fee.Retainer"], recipients }), false, null, looks);
    expect(document.querySelector("h1")?.textContent).toBe("Engagement letter");
    expect([...document.querySelectorAll("[role=tab]")].map((t) => t.textContent)).toEqual(["Recipients2", "Variables1", "History"]);
    for (const words of ["Add recipient", "Sign in order", "is empty", "Save", "Edit"]) expect(document.body.textContent).not.toContain(words);
    expect([...document.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Send");
    expect(control("Remove Marcus Hale")).toBeNull();
    expect(control("More actions")).toBeNull();
    await tab("Variables");
    expect(document.querySelector<HTMLInputElement>("[data-variable]")?.disabled).toBe(true);
  });
});

describe("a signed engagement filed on its matter from the intake queue", () => {
  const menu = async () => {
    const more = document.querySelector<HTMLElement>("[aria-label='More actions']")!;
    await act(async () => void more.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
  };
  const signed = () => agreement({ status: "completed", completed_at: NOW });

  it("comes off it again, saying what goes and what stays, and why when it can't", async () => {
    show(signed(), false, "o1");
    const item = (await menu()).find((i) => i.textContent === "Take it off its matter")!;
    await act(async () => item.click());
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("The steps it added to 2026-0107 Harbor lease that nobody has finished go too, and the matter's engagement goes back to what it said before.");
    const go = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Take it off")!;
    takeOff.mockResolvedValueOnce({ ok: false, message: "This engagement isn't on that matter any more. Refresh the page." });
    await act(async () => go.click());
    expect(dialog.textContent).toContain("Not taken off");
    expect(dialog.textContent).toContain("This engagement isn't on that matter any more. Refresh the page.");
    expect(router.push).not.toHaveBeenCalled();
    takeOff.mockResolvedValueOnce({ ok: true });
    await act(async () => go.click());
    expect(takeOff).toHaveBeenLastCalledWith("o1", "m1");
    expect(router.push).toHaveBeenCalledWith("/agreements");
  });

  it("isn't offered for one written for its matter", async () => {
    show(signed());
    const items = (await menu()).map((i) => i.textContent);
    expect(items).toContain("Save as template");
    expect(items).not.toContain("Take it off its matter");
  });
});

describe("Spector beside an agreement", () => {
  const ai = () => document.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
  const tools = () => document.querySelector<HTMLElement>("[aria-label='Agreement details']")!;
  const strip = () => document.querySelector("ol[aria-label^='Signing progress']");
  const key = (init: KeyboardEventInit) => act(() => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
  const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));

  it("takes the tools' place, folds the progress into the header, and says so in the address", async () => {
    show(agreement());
    expect(panel).toBeNull();
    expect(strip()).not.toBeNull();
    act(() => ai().click());
    expect(ai().getAttribute("aria-pressed")).toBe("true");
    expect(panel).toMatchObject({ hidden: false, asked: 1 });
    expect(tools().hidden).toBe(true);
    expect(strip()).toBeNull();
    expect(button("Step 2 of")).toBeDefined();
    expect(window.location.search).toBe("?ai=1");

    act(() => panel!.onClose());
    // Put away, not thrown away: a question on its way is still answered.
    expect(panel!.hidden).toBe(true);
    expect(tools().hidden).toBe(false);
    expect(strip()).not.toBeNull();
    expect(window.location.search).toBe("");
  });

  it("opens and closes with ⌘J, the keyboard back where it was", async () => {
    show(agreement());
    const back = document.querySelector<HTMLElement>("[aria-label='Back to Agreements']")!;
    back.focus();
    key({ key: "j", metaKey: true });
    expect(panel!.hidden).toBe(false);
    ai().focus();
    key({ key: "j", ctrlKey: true });
    await frame();
    expect(panel!.hidden).toBe(true);
    expect(document.activeElement).toBe(back);
    key({ key: "j" });
    expect(panel!.hidden).toBe(true);
  });

  it("leaves ⌘J alone while a dialog has the keyboard", () => {
    show(agreement({ outbox: [{ ...copy("marcus", "Marcus Hale", "/sign/t1"), kind: "request" }] }));
    act(() => button("1 link to pass on").click());
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    key({ key: "j", metaKey: true });
    expect(panel).toBeNull();
  });

  it("opens from the address, and leaves the keyboard alone", () => {
    show(agreement(), true);
    expect(panel).toMatchObject({ hidden: false, asked: 0 });
  });

  it("covers the page on a narrow screen, with everything behind it out of reach", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    show(agreement());
    act(() => ai().click());
    expect(panel).toMatchObject({ hidden: false, modal: true });
    const behind = () => [host.querySelector("header"), host.querySelector("main"), strip()].map((el) => el!.closest("[inert]") !== null);
    expect(behind()).toEqual([true, true, true]);
    expect(tools().hidden).toBe(true);
    act(() => panel!.onClose());
    await frame();
    expect(behind()).toEqual([false, false, false]);
    expect(document.activeElement).toBe(ai());
  });

  it("hands the keyboard to Recipients when a signer is chosen from the folded progress", async () => {
    show(agreement());
    act(() => ai().click());
    act(() => button("Step 2 of").click());
    act(() => [...document.querySelectorAll<HTMLElement>("[role=dialog] li button")].find((b) => b.textContent?.includes("Marcus signs"))!.click());
    await frame();
    expect(panel!.hidden).toBe(true);
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
    expect(document.activeElement?.textContent).toContain("Recipients");
  });

  it("selects the words an answer quotes where they are in the text, stepping aside on a narrow screen", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    show(agreement({ content: markupToDoc("# Engagement letter\n\nWe bill monthly. Either of us may end this in writing.") }), true);
    act(() => panel!.onShowWords("Either of us may end this in writing."));
    await frame();
    expect(window.getSelection()!.toString()).toBe("Either of us may end this in writing.");
    expect(panel!.hidden).toBe(true);
    // Edited since: Spector stays, and nothing is selected in its place.
    window.getSelection()!.removeAllRanges();
    act(() => ai().click());
    act(() => panel!.onShowWords("Only we may end this."));
    await frame();
    expect(window.getSelection()!.toString()).toBe("");
    expect(panel!.hidden).toBe(false);
  });

  it("stops offering the requests nobody passed on once it's over", () => {
    const request = { ...copy("lena", "Lena Ortiz", "/sign/t2"), kind: "request" };
    show(agreement({ outbox: [request] }), true);
    expect(panel!.toPassOn).toBe(1);
    show(agreement({ status: "declined", outbox: [request] }), true);
    expect(panel!.toPassOn).toBe(0);
    expect(button("link to pass on")).toBeUndefined();
    // A notice that it was called off still goes out.
    show(agreement({ status: "voided", outbox: [request, { ...copy("marcus", "Marcus Hale", "/sign/t1"), kind: "voided" }] }), true);
    expect(panel!.toPassOn).toBe(1);
  });

  it("goes to where something left is put right: the value itself, or its tab", async () => {
    show(
      agreement({
        status: "draft",
        sent_at: null,
        content: markupToDoc("# Engagement letter\n\nThe rate is {{Fee.HourlyRate}} an hour.\n\n[[signature:client]]"),
      }),
      true,
    );
    const todos = panel!.todos;
    expect(todos.map((t) => t.fix)).toEqual(expect.arrayContaining(["recipients", "variables"]));
    act(() => panel!.onFix(todos.find((t) => t.fix === "variables")!));
    await frame();
    expect(panel!.hidden).toBe(true);
    expect((document.activeElement as HTMLElement).dataset.variable).toBe("Fee.HourlyRate");
    act(() => panel!.onFix(todos.find((t) => t.fix === "recipients")!));
    await frame();
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
    expect(document.activeElement?.textContent).toContain("Recipients");
  });
});
