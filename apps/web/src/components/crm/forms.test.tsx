// @vitest-environment jsdom
import type { Question } from "@spector/core/intake";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import type { FirmForm, FirmForms, FormToEdit } from "@/server/intake-forms";

/* The firm's intake forms: the list, a new one from a ready-made one, and one form's page. */

const newForms = vi.fn();
const duplicateForm = vi.fn();
const publish = vi.fn();
const turnOff = vi.fn();
const removeForm = vi.fn();
const notify = vi.fn();
const push = vi.fn();
const refresh = vi.fn();
const writeText = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/form-actions", () => ({ newForms, duplicateForm, publish, turnOff, removeForm }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh, bfcacheId: "1" }), usePathname: () => "/clients/forms" }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { areasSaid, FormsIndex } = await import("./forms-index");
const { NewForm } = await import("./new-form");
const { FormPage } = await import("./form-page");
const { askedIf } = await import("./form-look");

// An invented firm.
const BRAND = { firm: "Fenwick & Doyle", color: "#0f766e", font: "inter" as const, footer: "", privacy_url: null, logo: null };
const FAMILY: FirmForm = {
  id: "00000000-0000-4000-8000-0000000007a1",
  name: "Family law",
  practiceArea: "Family law",
  general: false,
  live: true,
  changed: false,
  questions: 7,
  answers: 3,
  lastAnswer: "2026-12-26T15:00:00.000Z",
};
const LIST: FirmForms = { forms: [FAMILY], hasGeneral: false, address: "fenwick-doyle", canEdit: true, isFirm: true, offers: [{ area: "tax", name: "Tax" }, { area: "bankruptcy", name: "Bankruptcy" }] };

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});
beforeEach(() => {
  window.localStorage.clear();
  forgetPersistentStateForTests();
  writeText.mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  for (const f of [newForms, duplicateForm, publish, turnOff, removeForm, notify, push, refresh, writeText]) f.mockReset();
});

function render(what: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<TooltipProvider>{what}</TooltipProvider>));
}
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (name: string) => act(async () => button(name)!.click());
const choose = async (from: string, item: string) => {
  await act(async () => button(from)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await act(async () => ([...document.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === item) as HTMLElement).click());
};
const index = (list: Partial<FirmForms> = {}) => <FormsIndex list={{ ...LIST, ...list }} firmId="f1" domain="spector.example" timeZone="America/New_York" now="2026-12-27T15:00:00.000Z" />;

describe("the firm's forms", () => {
  it("gives the one link, and says how each form is doing", async () => {
    render(index());
    expect(host.querySelector("code")?.textContent).toBe("spector.example/intake/fenwick-doyle");
    await press("Copy link");
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/intake/fenwick-doyle`);
    expect([...host.querySelectorAll("tbody td")].map((c) => c.textContent)).toEqual(["Family law", "Live", "7", "3", "Yesterday", ""]);
    expect(host.textContent).toContain("gets Spector's short form");
  });

  it("offers a ready-made form for each kind of law with none, until it's added or turned down", async () => {
    newForms.mockResolvedValue({ ok: true, ids: ["a", "b"] });
    render(index());
    expect(host.textContent).toContain("Your firm also does tax and bankruptcy");
    await press("Add both");
    expect(newForms).toHaveBeenCalledWith(["tax", "bankruptcy"]);
    expect(refresh).toHaveBeenCalled();
    await press("Not now");
    expect(host.textContent).not.toContain("Your firm also does");
    act(() => root?.unmount());
    // Another kind of law since is offered alone.
    render(index({ offers: [...LIST.offers, { area: "immigration", name: "Immigration" }] }));
    expect(host.textContent).toContain("Your firm also does immigration");
  });

  it("turns a form off or deletes it only once that's confirmed", async () => {
    turnOff.mockResolvedValue({ ok: true });
    removeForm.mockResolvedValue({ ok: false, message: "That form isn't there any more." });
    render(index());
    await choose("More for Family law", "Turn off");
    expect(turnOff).not.toHaveBeenCalled();
    await press("Turn off");
    expect(turnOff).toHaveBeenCalledWith(FAMILY.id);
    expect(notify).toHaveBeenLastCalledWith("Form turned off");
    await choose("More for Family law", "Delete");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("The 3 answers you have stay on each client's page.");
    await press("Delete form");
    expect(notify).toHaveBeenLastCalledWith("That form isn't there any more.", { tone: "danger" });
  });

  it("only shows them to someone who can't change them, and says what's missing before the brand is published", () => {
    render(index({ canEdit: false, offers: [], address: null }));
    expect(host.textContent).not.toContain("New form");
    expect(button("More for Family law")).toBeUndefined();
    expect(host.textContent).toContain("when an owner or admin publishes the firm's brand");
  });

  it("says the areas as a sentence does", () => {
    expect(areasSaid(["Family law"])).toBe("family law");
    expect(areasSaid(["Tax", "Bankruptcy", "Family law"])).toBe("tax, bankruptcy and family law");
    expect(areasSaid(["Tax", "Bankruptcy", "Family law", "Immigration"])).toBe("tax, bankruptcy and 2 more");
  });
});

describe("a new form", () => {
  it("starts at the firm's own practice, shows the whole form, and makes a draft of the one picked", async () => {
    newForms.mockResolvedValue({ ok: true, ids: ["00000000-0000-4000-8000-0000000007b1"] });
    render(<NewForm areas={["family", "tax"]} brand={BRAND} hasGeneral={false} />);
    expect(host.querySelector("section h2")?.textContent).toBe("Family law");
    expect(host.textContent).toContain("If they answer “Only in some ways, or at some times”How and when should we reach you?");
    const all = [...host.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    expect(all).toHaveLength(13);
    await act(async () => all.find((r) => r.parentElement!.textContent!.startsWith("Bankruptcy"))!.click());
    expect(host.querySelector("section h2")?.textContent).toBe("Bankruptcy");
    await press("Use this template");
    expect(newForms).toHaveBeenCalledWith(["bankruptcy"]);
    expect(push).toHaveBeenCalledWith("/clients/forms/00000000-0000-4000-8000-0000000007b1");
  });

  it("doesn't offer a second general form", () => {
    render(<NewForm areas={[]} brand={BRAND} hasGeneral />);
    expect([...host.querySelectorAll("input[type=radio]")].map((r) => r.parentElement!.textContent)).not.toContainEqual(expect.stringMatching(/^General/));
  });

  it("names the question another hangs on, unless it's right under it", () => {
    const qs: Question[] = [
      { id: "a", type: "yesno", label: "Served?" },
      { id: "b", type: "date", label: "When?", when: { question: "a", is: "Yes" } },
      { id: "c", type: "short", label: "By whom?", when: { question: "a", is: "Yes" } },
      { id: "d", type: "short", label: "Where?" },
      { id: "e", type: "short", label: "Why?", when: { question: "a", is: "No" } },
    ];
    expect(qs.map((_, i) => askedIf(qs, i))).toEqual([null, "If they answer “Yes”", "If they answer “Yes”", null, "If they answer “No” to “Served?”"]);
  });
});

describe("a form's page", () => {
  const FORM: FormToEdit = {
    id: FAMILY.id,
    name: "Family law",
    general: false,
    draft: { ask: { label: "What is going on?", help: "" }, questions: [{ id: "kids", type: "yesno", label: "Any children?" }] },
    live: false,
    changed: false,
    publishedAt: null,
    answers: 0,
    seen: "2026-12-27T14:00:00.123456+00:00",
    canEdit: true,
    address: "fenwick-doyle",
  };
  const page = (form: Partial<FormToEdit> = {}) => <FormPage form={{ ...FORM, ...form }} brand={BRAND} timeZone="America/New_York" now="2026-12-27T15:00:00.000Z" />;

  it("publishes what's on screen, and says what stops it", async () => {
    publish.mockResolvedValueOnce({ ok: false, message: "Finish the questions marked below, then publish.", problems: [{ question: "kids", message: "Write the question" }] });
    render(page());
    expect(host.textContent).toContain("Only your firm sees this until you publish it");
    await press("Publish");
    expect(publish).toHaveBeenCalledWith(FORM.id, FORM.seen);
    expect(host.textContent).toContain("Write the question.");
    publish.mockResolvedValueOnce({ ok: true });
    await press("Publish");
    expect(notify).toHaveBeenCalledWith("Form published");
    expect(host.textContent).not.toContain("Write the question.");
  });

  it("has nothing to publish once it's live as it is, and says when nobody can open it", () => {
    render(page({ live: true, publishedAt: "2026-12-20T15:00:00.000Z", address: null }));
    expect(button("Publish")).toBeUndefined();
    expect(host.textContent).toContain("Published Dec 20");
    expect(host.textContent).toContain("Nobody can open it yet");
  });

  it("goes back to the list once it's deleted", async () => {
    removeForm.mockResolvedValue({ ok: true });
    render(page());
    await choose("More for Family law", "Delete");
    await press("Delete form");
    expect(push).toHaveBeenCalledWith("/clients/forms");
  });
});
