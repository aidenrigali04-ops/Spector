// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { FilingTarget } from "@/lib/check-filing";
import { Composer, type ComposerChat, type ComposerProps } from "./composer";
import { filterMatters } from "./matter-picker";
import { DEBRIEF_PROMPT, REVIEW_PROMPT } from "./quick-actions";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

const MATTERS: FilingTarget[] = [
  { id: "m1", name: "Bellhaven contract dispute", clientId: "k1", clientName: "Bellhaven LLC" },
  { id: "m2", name: "Estate plan", clientId: "k2", clientName: "Mike Alex" },
] as FilingTarget[];

function mount(chat: Partial<ComposerChat> | null = {}, props: Partial<ComposerProps> = {}) {
  const onAsk = vi.fn(async () => true);
  const onStart = vi.fn(async () => true);
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Composer
          onStart={onStart}
          starting={false}
          running={false}
          onStop={() => undefined}
          chat={chat ? { onAsk, ...chat } : undefined}
          {...props}
        />
      </TooltipProvider>,
    ),
  );
  return { onAsk, onStart };
}

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const field = () => document.querySelector("textarea")!;
const tab = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === name)!;
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name);
const card = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('section[aria-label="Quick actions"] button')].find((b) => b.textContent!.includes(title));
function set(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function press(key: string, el: Element = field()) {
  act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
}
async function choose(trigger: string, item: string) {
  const el = button(trigger)!;
  act(() => el.focus());
  press("Enter", el);
  await flush();
  const row = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((i) => i.textContent === item)!;
  act(() => row.click());
  await flush();
}

describe("the tabs", () => {
  it("a visitor has none: no tabs, integrations or quick actions", () => {
    mount(null, { firstRun: true });
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(document.querySelector('button[aria-label^="Integrations"]')).toBeNull();
    expect(document.querySelector('section[aria-label="Quick actions"]')).toBeNull();
  });

  it("name what Send does, and say what comes back", () => {
    mount();
    expect([...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(["Ask", "Research", "Strategy", "Citations"]);
    expect(button("Send")).toBeDefined();
    act(() => tab("Research").click());
    expect(tab("Research").getAttribute("aria-selected")).toBe("true");
    expect(button("Start research")).toBeDefined();
    expect(document.body.textContent).toContain("The rule, what cuts against it and what to check");
    const panel = document.getElementById(tab("Research").getAttribute("aria-controls")!)!;
    expect(panel.getAttribute("aria-labelledby")).toBe(tab("Research").id);
    act(() => tab("Citations").click());
    expect(button("Check citations")).toBeDefined();
  });

  it("are one tab stop: the arrows move and choose, around the ends", () => {
    mount();
    act(() => tab("Ask").focus());
    press("ArrowLeft", tab("Ask"));
    expect(document.activeElement).toBe(tab("Citations"));
    press("Home", tab("Citations"));
    expect(document.activeElement).toBe(tab("Ask"));
    expect([...document.querySelectorAll<HTMLElement>('[role="tab"]')].filter((t) => t.tabIndex === 0)).toEqual([tab("Ask")]);
  });

  it("send a research question with its jurisdiction, at Thorough, then go back to Ask", async () => {
    const { onAsk } = mount();
    act(() => tab("Research").click());
    await choose("Jurisdiction", "California");
    expect(button("Jurisdiction: California")).toBeDefined();
    set(field(), "Is a 2-year non-solicit enforceable?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith(
      {
        text: "Is a 2-year non-solicit enforceable?",
        mode: "thorough",
        document: null,
        matterId: null,
        focus: { kind: "research", jurisdiction: "California" },
      },
      { kind: "unfiled" },
    );
    expect(tab("Ask").getAttribute("aria-selected")).toBe("true");
  });

  it("Citations with no citation in the text says what it needs, and keeps the text", () => {
    const { onAsk, onStart } = mount();
    act(() => tab("Citations").click());
    set(field(), "What is a tort?");
    press("Enter");
    expect(document.body.textContent).toContain("Add a file or paste a brief to check.");
    expect(field().value).toBe("What is a tort?");
    expect(onAsk).not.toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("the coming models are named and can't be picked", async () => {
    mount();
    const el = button("Mode: Quick")!;
    act(() => el.focus());
    press("Enter", el);
    await flush();
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.textContent).toContain("Spector models, coming soon");
    expect([...menu.querySelectorAll('[role="menuitemradio"]')].some((i) => /Mike|Harvery|Sparta/.test(i.textContent!))).toBe(false);
  });
});

describe("Client", () => {
  it("finds a matter by every word typed, in the client's name or its own", () => {
    expect(filterMatters(MATTERS, "alex est").map((m) => m.id)).toEqual(["m2"]);
    expect(filterMatters(MATTERS, " ")).toHaveLength(2);
  });

  it("puts the chosen matter on the question", async () => {
    const { onAsk } = mount({ matters: async () => MATTERS });
    act(() => button("Client")!.click());
    await flush();
    const find = document.querySelector<HTMLInputElement>('input[aria-label="Find a client or matter"]')!;
    set(find, "bell");
    press("Enter", find);
    await flush();
    expect(document.body.textContent).toContain("Bellhaven contract dispute");
    set(field(), "What is due next?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith(
      expect.objectContaining({ text: "What is due next?", matterId: "m1" }),
      { kind: "matter", matter: { id: "m1", name: "Bellhaven contract dispute" }, clientId: "k1" },
    );
  });

  it("says so when the list can't be read, and tries again", async () => {
    const matters = vi.fn<() => Promise<FilingTarget[]>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(MATTERS);
    mount({ matters });
    act(() => button("Client")!.click());
    await flush();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Couldn't load matters.");
    act(() => button("Try again")!.click());
    await flush();
    expect(document.querySelectorAll('[role="listbox"][aria-label="Matters"] [role="option"]')).toHaveLength(2);
  });
});

describe("quick actions", () => {
  it("show on the first screen only, and Collect Signature only where an agreement can be started", () => {
    mount({}, { firstRun: true });
    expect(card("Review document")).toBeDefined();
    expect(card("Client debrief")).toBeDefined();
    expect(card("Collect Signature")).toBeUndefined();
  });

  it("Collect Signature opens a new agreement and sends nothing", () => {
    const onStartAgreement = vi.fn();
    const { onAsk } = mount({ onStartAgreement }, { firstRun: true });
    act(() => card("Collect Signature")!.click());
    expect(onStartAgreement).toHaveBeenCalledTimes(1);
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("Review document asks for the file first, then puts its words in with it", () => {
    const { onAsk } = mount({}, { firstRun: true });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const opened = vi.spyOn(input, "click").mockImplementation(() => {});
    act(() => card("Review document")!.click());
    expect(opened).toHaveBeenCalledTimes(1);
    expect(field().value).toBe("");
    Object.defineProperty(input, "files", { value: [new File(["x"], "lease.pdf")], configurable: true });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(field().value).toBe(REVIEW_PROMPT);
    expect(document.body.textContent).toContain("lease.pdf");
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("Client debrief starts the notes and asks which client; typed words are never replaced", async () => {
    mount({ matters: async () => MATTERS }, { firstRun: true });
    act(() => card("Client debrief")!.click());
    await flush();
    expect(field().value).toBe(DEBRIEF_PROMPT);
    expect(document.querySelector('input[aria-label="Find a client or matter"]')).not.toBeNull();
    set(field(), "My own words");
    act(() => card("Client debrief")!.click());
    expect(field().value).toBe("My own words");
  });
});
