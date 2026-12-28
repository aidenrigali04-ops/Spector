// @vitest-environment jsdom
import type { FormContent } from "@spector/core/intake";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { FormToEdit } from "@/server/intake-forms";
import type { NotifyOptions } from "../shell/shell-context";

/* The builder: what's pressed, dragged and typed, what's kept as it is, and Publish. */

const save = vi.fn();
const publish = vi.fn();
const notify = vi.fn<(text: string, options?: NotifyOptions) => void>();
const refresh = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/form-actions", () => ({ save, publish, duplicateForm: vi.fn(), turnOff: vi.fn(), removeForm: vi.fn() }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { FormBuilder } = await import("./form-builder");

// An invented firm.
const BRAND = { firm: "Fenwick & Doyle", color: "#0f766e", font: "inter" as const, footer: "", privacy_url: null, logo: null };
const DRAFT: FormContent = {
  ask: { label: "What happened?", help: "" },
  questions: [
    { id: "about", type: "one", label: "What is it about?", options: ["Renting", "A neighbor", "Something else"], required: true },
    { id: "side", type: "one", label: "Tenant or landlord?", options: ["Tenant", "Landlord"], when: { question: "about", is: "Renting" } },
    { id: "place", type: "short", label: "Where is it?" },
  ],
};
const FORM: FormToEdit = {
  id: "00000000-0000-4000-8000-0000000008a1",
  name: "Real estate",
  general: false,
  draft: DRAFT,
  live: true,
  changed: false,
  publishedAt: "2026-12-20T15:00:00.000Z",
  answers: 0,
  seen: "seen-0",
  canEdit: true,
  address: "fenwick-doyle",
};

let root: Root | null = null;
let host: HTMLDivElement;
let saved = 0;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  saved = 0;
  save.mockImplementation(async () => ({ ok: true, seen: `seen-${++saved}` }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  for (const f of [save, publish, notify, refresh]) f.mockReset();
});

function render(form: Partial<FormToEdit> = {}) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <FormBuilder form={{ ...FORM, ...form }} brand={BRAND} timeZone="America/New_York" now="2026-12-27T15:00:00.000Z" />
      </TooltipProvider>,
    ),
  );
}
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
const press = (name: string) => act(async () => button(name)!.click());
const field = (name: string) => {
  const l = [...document.querySelectorAll("label")].find((x) => x.textContent?.replace("Optional", "").trim() === name);
  return (l ? document.getElementById(l.htmlFor) : document.querySelector(`[aria-label="${name}"]`)) as HTMLInputElement;
};
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
const kept = () => save.mock.lastCall![2] as { name: string; draft: FormContent };
const order = () => [...host.querySelectorAll("[data-question]")].map((q) => q.getAttribute("data-question"));
const status = () => host.querySelector("header [role=status]")?.textContent;

/** Each question 100 tall, from the top; the list 400 wide. */
function lay() {
  const box = (top: number, height: number) => ({ left: 0, right: 400, top, bottom: top + height, width: 400, height, x: 0, y: top }) as DOMRect;
  const items = [...host.querySelectorAll<HTMLElement>("[data-question]")];
  items.forEach((item, i) => (item.getBoundingClientRect = () => box(i * 100, 100)));
  host.querySelector<HTMLElement>("ol[aria-label=Questions]")!.getBoundingClientRect = () => box(0, items.length * 100);
}
const point = (on: EventTarget, kind: string, x: number, y: number) => act(() => void on.dispatchEvent(new PointerEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, button: 0 })));
const drag = (from: Element, x: number, y: number) => {
  lay();
  point(from, "pointerdown", 500, 500);
  point(window, "pointermove", 480, 480);
  point(window, "pointermove", x, y);
};
const grip = (id: string) => host.querySelector(`[data-question="${id}"] [title="Drag to move"]`)!;

describe("the builder", () => {
  it("adds a question where it's pressed or dropped, and keeps it as it's written", async () => {
    render();
    expect(status()).toBe("Published Dec 20");
    expect(button("Publish changes")).toBeUndefined();
    await press("Date");
    expect(order()).toHaveLength(4);
    expect(document.activeElement).toBe(field("Question"));
    type(field("Question"), "When did it start?");
    expect(status()).toBe("Saving…");
    expect(save).not.toHaveBeenCalled();
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]!.slice(0, 2)).toEqual([FORM.id, "seen-0"]);
    expect(kept().draft.questions[3]).toMatchObject({ type: "date", label: "When did it start?" });
    expect(status()).toBe("Saved. People still get the version you published.");

    drag(button("Yes or no")!, 200, 140);
    expect(host.querySelectorAll("[data-landing]")).toHaveLength(1);
    point(window, "pointerup", 200, 140);
    // The click that ends a drag isn't a press too.
    act(() => button("Yes or no")!.click());
    expect(order()).toHaveLength(5);
    expect(order()[1]).toMatch(/^q-/);
    await settle();
    expect(save.mock.lastCall![1]).toBe("seen-1");
    expect(kept().draft.questions[1]!.type).toBe("yesno");
  });

  it("moves one by its grip, says who's asked it now, and leaves it be when it's let go elsewhere", async () => {
    render();
    drag(grip("place"), 200, 10);
    point(window, "pointerup", 200, 10);
    expect(order()).toEqual(["place", "about", "side"]);
    drag(grip("place"), 900, 250);
    expect(host.querySelector("[data-landing]")).toBeNull();
    point(window, "pointerup", 900, 250);
    expect(order()).toEqual(["place", "about", "side"]);
    drag(grip("place"), 200, 290);
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    point(window, "pointerup", 200, 290);
    expect(order()).toEqual(["place", "about", "side"]);
    expect(notify).not.toHaveBeenCalled();
    drag(grip("about"), 200, 290);
    point(window, "pointerup", 200, 290);
    expect(order()).toEqual(["place", "side", "about"]);
    expect(notify).toHaveBeenCalledWith("Everybody is asked “Tenant or landlord?” now");
    await settle();
    expect(kept().draft.questions[1]).not.toHaveProperty("when");
  });

  it("changes a question where it stands: its answers, who's asked it, and its place", async () => {
    render();
    await press("Change “What is it about?”");
    type(field("Answer 1"), "A lease");
    await act(async () => void field("Answer 3").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(field("Answer 4")).toBeTruthy();
    await press("Remove answer 4");
    await press("Move down");
    expect(order()).toEqual(["side", "about", "place"]);
    await press("Change “Where is it?”");
    expect(field("Which question")).toBeNull();
    await press("Ask only if…");
    expect(host.textContent).toContain("Ask only if");
    await act(async () => document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent?.includes("They have to answer"))!.htmlFor)!.click());
    await settle();
    expect(kept().draft.questions).toMatchObject([
      { id: "side" },
      { id: "about", options: ["A lease", "A neighbor", "Something else"] },
      { id: "place", required: true, when: { question: "about", is: "A lease" } },
    ]);
  });

  it("puts a deleted question back, with what hung on it", async () => {
    render();
    await press("Change “What is it about?”");
    await press("Delete question");
    expect(order()).toEqual(["side", "place"]);
    const [said, options] = notify.mock.lastCall!;
    expect(said).toBe("Question deleted, and everybody is asked the one that depended on it");
    await act(async () => void (await options!.undo!.run()));
    await settle();
    expect(kept().draft).toEqual(DRAFT);
  });

  it("publishes once everything is kept, and opens the first question that isn't finished", async () => {
    render();
    await press("Short answer");
    publish.mockResolvedValueOnce({ ok: false, message: "Finish what's marked, then publish.", problems: [{ question: order()[3], message: "Write the question" }] });
    await press("Publish changes");
    // Not kept yet when it was pressed: kept first.
    expect(save).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenLastCalledWith(FORM.id, "seen-1");
    expect(host.querySelector(`[data-question="${order()[3]}"]`)!.textContent).toContain("Write the question.");
    type(field("Question"), "How long have you lived there?");
    expect(host.textContent).not.toContain("Write the question.");
    publish.mockResolvedValueOnce({ ok: true, seen: "seen-2" });
    await press("Publish changes");
    expect(notify).toHaveBeenLastCalledWith("Changes published");
    expect(refresh).toHaveBeenCalled();
    expect(button("Publish changes")).toBeUndefined();
  });

  it("says when a save fails and tries again, and stops at someone else's changes", async () => {
    render();
    save.mockRejectedValueOnce(new Error("offline"));
    type(field("Form name"), "Homes and leases");
    await settle();
    expect(host.querySelector("header [role=alert]")!.textContent).toContain("Couldn't reach Spector.");
    await press("Try again");
    expect(kept().name).toBe("Homes and leases");
    expect(status()).toContain("Saved.");
    type(field("Form name"), "  ");
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(host.querySelector("header [role=alert]")!.textContent).toBe("Give the form a name");
    save.mockResolvedValueOnce({ ok: false, message: "Someone else changed this form. Reload it to see what's there now.", changed: true });
    type(field("Form name"), "Homes");
    await settle();
    expect(button("Reload")).toBeTruthy();
    type(field("Form name"), "Homes again");
    await settle();
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("tries the form out as a client would, and keeps none of it", async () => {
    render();
    await press("Preview");
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.textContent).not.toContain("Tenant or landlord?");
    await act(async () => [...dialog.querySelectorAll("label")].find((l) => l.textContent === "Renting")!.querySelector("input")!.click());
    expect(dialog.textContent).toContain("Tenant or landlord?");
    await settle();
    expect(save).not.toHaveBeenCalled();
  });

  it("rewords what every form asks, and starts a blank form with somewhere to put a question", async () => {
    render({ live: false, draft: { ...DRAFT, questions: [] } });
    expect(host.textContent).toContain("Drag a question here");
    expect(status()).toBe("Only your firm sees it.");
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Change the wording"))!.click());
    type(field("Question"), "What went wrong?");
    await settle();
    expect(kept().draft.ask.label).toBe("What went wrong?");
    expect(button("Publish")).toBeTruthy();
  });
});
