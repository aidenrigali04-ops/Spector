// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckInput } from "@/lib/check-session";
import { TooltipProvider } from "@/components/ui";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useLayoutEffect } from "react";
import { Composer, MODE_KEY, type ComposerProps } from "./composer";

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

/** usePersistentState keeps an in-memory copy beside localStorage; put the mode back to its default. */
function ResetMode() {
  const [, set] = usePersistentState(MODE_KEY, "quick");
  set("quick");
  return null;
}

beforeEach(() => {
  const host = document.createElement("div");
  const r = createRoot(host);
  act(() => r.render(<ResetMode />));
  act(() => r.unmount());
  localStorage.clear();
  sessionStorage.clear();
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

type Start = (input: CheckInput) => Promise<boolean>;

function mount(props: Partial<ComposerProps> = {}) {
  const onStart = vi.fn<Start>(async () => true);
  const onStop = vi.fn();
  const all: ComposerProps = { onStart, onStop, starting: false, running: false, ...props };
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const render = (p: ComposerProps) =>
    act(() =>
      root!.render(
        <TooltipProvider>
          <Composer {...p} />
        </TooltipProvider>,
      ),
    );
  render(all);
  return {
    onStart: (props.onStart as typeof onStart | undefined) ?? onStart,
    onStop,
    rerender: (p: Partial<ComposerProps>) => render({ ...all, ...p }),
  };
}

const field = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button")].find(
    (b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name,
  );
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

function type(value: string) {
  const el = field();
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(key: string, init: KeyboardEventInit = {}, el: Element = field()) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(e);
  });
  return e;
}

function paste(text: string) {
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: { getData: () => text } });
  act(() => {
    field().focus();
    field().dispatchEvent(e);
  });
  return e;
}

function sized(name: string, bytes: number, kind = "application/pdf") {
  const f = new File(["x"], name, { type: kind });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
}

function choose(files: File[]) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

/** Opens the Mode menu from the keyboard and picks a mode. */
async function pickMode(name: "Quick" | "Thorough") {
  const trigger = [...document.querySelectorAll<HTMLElement>("button")].find((b) =>
    b.getAttribute("aria-label")?.startsWith("Mode: "),
  )!;
  act(() => trigger.focus());
  press("Enter", {}, trigger);
  await flush();
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((i) =>
    i.textContent?.startsWith(name),
  )!;
  act(() => item.click());
  await flush();
}

const longBrief = () => Array.from({ length: 450 }, (_, i) => `word${i}`).join(" ");
const status = () => document.querySelector('[data-testid="composer-status"]')?.textContent;

describe("pasting", () => {
  it("turns a long paste into a chip instead of filling the input", () => {
    mount();
    const e = paste(longBrief());
    expect(e.defaultPrevented).toBe(true);
    expect(field().value).toBe("");
    expect(document.body.textContent).toContain("Pasted text · 450 words");
    expect(button("Remove pasted text")).toBeDefined();
  });

  it("leaves a short paste to the input", () => {
    mount();
    const e = paste("A short question");
    expect(e.defaultPrevented).toBe(false);
    expect(document.body.textContent).not.toContain("Pasted text");
  });

  it("never writes a pasted brief to storage", () => {
    mount();
    const text = longBrief();
    paste(text);
    type("typed note");
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain("word10");
  });
});

describe("chips", () => {
  it("returns focus to the input when the last chip is removed", () => {
    mount();
    paste(longBrief());
    const remove = button("Remove pasted text")!;
    act(() => {
      remove.focus();
      remove.click();
    });
    expect(document.body.textContent).not.toContain("Pasted text ·");
    expect(document.activeElement).toBe(field());
  });

  it("shows an attached file's name and size, removable by name", () => {
    mount();
    choose([sized("brief.pdf", 1.5 * 1024 * 1024)]);
    expect(document.body.textContent).toContain("brief.pdf · 1.5 MB");
    expect(button("Remove brief.pdf")).toBeDefined();
  });

  it("lays chips out with at least an 8px gap", () => {
    mount();
    paste(longBrief());
    expect(document.querySelector('[data-testid="context-chips"]')?.className).toMatch(/\bgap-2\b/);
  });
});

describe("files", () => {
  it("refuses a 5 MB file with the exact copy and starts nothing", async () => {
    const { onStart } = mount();
    choose([sized("huge.pdf", 5 * 1024 * 1024)]);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Files up to 4 MB for now");
    expect(document.body.textContent).not.toContain("huge.pdf");
    press("Enter");
    await flush();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("accepts a file dropped anywhere on the page", () => {
    mount();
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", {
      value: { types: ["Files"], files: [sized("dropped.pdf", 2048)] },
    });
    act(() => {
      document.body.dispatchEvent(drop);
    });
    expect(drop.defaultPrevented).toBe(true);
    expect(document.body.textContent).toContain("dropped.pdf · 2 KB");
  });

  it("checks an attached file in the chosen mode", async () => {
    const { onStart } = mount();
    const f = sized("brief.pdf", 2048);
    choose([f]);
    await pickMode("Thorough");
    // The button says what it will do.
    expect(button("Send")).toBeUndefined();
    act(() => button("Check citations")!.click());
    await flush();
    expect(onStart).toHaveBeenCalledWith({ file: f, mode: "thorough" });
    expect(document.body.textContent).not.toContain("brief.pdf ·");
  });
});

describe("the slash menu", () => {
  it("follows the combobox pattern: '/' opens, arrows move, Esc closes and keeps the text", () => {
    mount();
    const el = field();
    expect(el.getAttribute("role")).toBe("combobox");
    expect(el.getAttribute("aria-expanded")).toBe("false");
    type("/");
    expect(el.getAttribute("aria-expanded")).toBe("true");
    const listbox = document.getElementById(el.getAttribute("aria-controls")!)!;
    expect(listbox.getAttribute("role")).toBe("listbox");
    const options = [...listbox.querySelectorAll('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual([
      "/cite-checkCheck the citations in this draft",
    ]);
    expect(el.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");
    const down = press("ArrowDown");
    expect(down.defaultPrevented).toBe(true);
    expect(el.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    press("Escape");
    expect(el.getAttribute("aria-expanded")).toBe("false");
    expect(el.value).toBe("/");
    expect(document.activeElement).toBe(el);
  });

  it("filters as you type", () => {
    mount();
    type("/cite");
    expect(field().getAttribute("aria-expanded")).toBe("true");
    type("/nothing");
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  it("Enter picks /cite-check; with nothing attached it asks for a document and keeps focus", async () => {
    const { onStart } = mount();
    type("/ci");
    press("Enter");
    await flush();
    expect(onStart).not.toHaveBeenCalled();
    expect(field().value).toBe("");
    expect(document.body.textContent).toContain("Add a file or paste a brief to check.");
    expect(document.activeElement).toBe(field());
  });

  it("Enter picks /cite-check; with a brief attached it starts the check", async () => {
    const { onStart } = mount();
    const text = longBrief();
    paste(text);
    type("/");
    press("Enter");
    await flush();
    expect(onStart).toHaveBeenCalledWith({ text, name: "Pasted text", mode: "quick" });
  });
});

describe("/remember (C6)", () => {
  const options = () =>
    [...document.querySelectorAll('[role="listbox"] [role="option"]')].map((o) => o.textContent);

  it("isn't offered outside a member's chat: on the first screen, or with chat on but /remember off", () => {
    mount();
    type("/");
    expect(options()).toEqual(["/cite-checkCheck the citations in this draft"]);
    act(() => root!.unmount());
    root = undefined;
    document.body.innerHTML = "";
    mount({ chat: { onAsk: vi.fn(async () => true) } });
    type("/rem");
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  it("in a member's chat it is offered; picking it leaves '/remember ' to finish, and Enter sends it as typed", async () => {
    const onAsk = vi.fn(async () => true);
    mount({ chat: { onAsk, remember: true, reads: true } });
    type("/");
    expect(options()).toEqual([
      "/cite-checkCheck the citations in this draft",
      "/rememberRemember this for later answers",
    ]);
    type("/rem");
    expect(options()).toEqual(["/rememberRemember this for later answers"]);
    press("Enter");
    expect(field().value).toBe("/remember ");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(field());
    type("/remember the client prefers email");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith({
      text: "/remember the client prefers email",
      mode: "quick",
      document: null,
      matterId: null,
    }, { kind: "unfiled" });
  });
});

describe("/send-for-signature", () => {
  const options = () =>
    [...document.querySelectorAll('[role="listbox"] [role="option"]')].map((o) => o.textContent);

  it("isn't offered in a chat that can't open an agreement", () => {
    mount({ chat: { onAsk: vi.fn(async () => true), remember: true } });
    type("/send");
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  it("picked, it opens a new agreement, clears the input and sends nothing to the chat", async () => {
    const onAsk = vi.fn(async () => true);
    const onStartAgreement = vi.fn();
    mount({ chat: { onAsk, remember: true, reads: true, onStartAgreement } });
    type("/sign");
    expect(options()).toEqual(["/send-for-signatureStart an agreement to send for signature"]);
    press("Enter");
    await flush();
    expect(onStartAgreement).toHaveBeenCalledTimes(1);
    expect(onAsk).not.toHaveBeenCalled();
    expect(field().value).toBe("");
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("sending", () => {
  it("Enter sends and Shift+Enter doesn't", async () => {
    const { onStart } = mount();
    const brief = "See 410 U.S. 113 and 505 U.S. 833.";
    type(brief);
    const shift = press("Enter", { shiftKey: true });
    expect(shift.defaultPrevented).toBe(false);
    await flush();
    expect(onStart).not.toHaveBeenCalled();
    const enter = press("Enter");
    expect(enter.defaultPrevented).toBe(true);
    await flush();
    expect(onStart).toHaveBeenCalledWith({ text: brief, mode: "quick" });
    expect(field().value).toBe("");
  });

  it("keeps the input when the check doesn't start", async () => {
    const { onStart } = mount({ onStart: vi.fn<Start>(async () => false) });
    type("See 410 U.S. 113 and 505 U.S. 833.");
    press("Enter");
    await flush();
    expect(onStart).toHaveBeenCalled();
    expect(field().value).toBe("See 410 U.S. 113 and 505 U.S. 833.");
  });

  it("answers a question honestly and offers to check its citations", async () => {
    const { onStart } = mount();
    type("Is 410 U.S. 113 still good law?");
    press("Enter");
    await flush();
    expect(onStart).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Answers aren't open yet. Spector can check the citations in a brief.",
    );
    act(() => button("Check 1 citation")!.click());
    await flush();
    expect(onStart).toHaveBeenCalledWith({
      text: "Is 410 U.S. 113 still good law?",
      mode: "quick",
    });
  });

  it("offers no check for a question without citations", async () => {
    mount();
    type("What is a tort?");
    press("Enter");
    await flush();
    expect(document.body.textContent).toContain("Answers aren't open yet.");
    expect(
      [...document.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Check ")),
    ).toBe(false);
  });

  it("disables Send with a reason when there is nothing to send", () => {
    mount();
    const send = button("Send")!;
    expect(send.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(send.getAttribute("aria-describedby")!.split(" ")[0]!);
    expect(reason?.textContent).toBe("Type a message, paste a brief or add a file to send.");
    type("hello");
    expect(send.getAttribute("aria-disabled")).toBeNull();
  });

  it("Up in an empty input restores the last message", async () => {
    mount();
    type("What is a tort?");
    press("Enter");
    await flush();
    expect(field().value).toBe("");
    const up = press("ArrowUp");
    expect(up.defaultPrevented).toBe(true);
    expect(field().value).toBe("What is a tort?");
  });
});

describe("the mode and the status line", () => {
  it("is a quiet chip opening a Mode menu with each mode's hint and a check on the selected one", async () => {
    mount();
    const trigger = button("Mode: Quick")!;
    expect(trigger.textContent).toBe("Quick");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    act(() => trigger.focus());
    press("Enter", {}, trigger);
    await flush();
    const group = document.querySelector('[role="menu"] [role="group"]')!;
    expect(group.getAttribute("aria-label")).toBe("Mode");
    const items = [...group.querySelectorAll('[role="menuitemradio"]')];
    expect(items.map((i) => i.textContent)).toEqual([
      "QuickFast checksSpeed4 of 4Depth2 of 4",
      "ThoroughDeepest reviewSpeed2 of 4Depth4 of 4",
    ]);
    // Owner, 2026-12-06: names, a short use and the bars only; no footer explanation; opens downward.
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.textContent).not.toMatch(/never in safety|every citation/i);
    expect(menu.querySelector('[role="separator"]')).toBeNull();
    expect(menu.getAttribute("data-side")).not.toBe("top");
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(document.body.textContent).not.toMatch(/claude|anthropic|lyxe|fyse|sylis|anton/i);
  });

  it("reflects the chips and the mode", async () => {
    mount();
    expect(status()).toBe("Nothing in context · Quick");
    choose([sized("brief.pdf", 2048)]);
    expect(status()).toBe("In context: 1 file · Quick");
    await pickMode("Thorough");
    expect(status()).toBe("In context: 1 file · Thorough");
    expect(button("Mode: Thorough")).toBeDefined();
  });

  it("remembers the mode between visits", async () => {
    mount();
    await pickMode("Thorough");
    act(() => root!.unmount());
    document.body.innerHTML = "";
    mount();
    expect(button("Mode: Thorough")).toBeDefined();
    expect(status()).toBe("Nothing in context · Thorough");
  });
});

describe("attaching and suggestions", () => {
  it("'Attach a file' opens the file picker in one step, and says what it takes", () => {
    mount();
    const attach = button("Attach a file")!;
    expect(attach.title).toBe("PDF, Word, text or a photo, up to 4 MB");
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const opened = vi.spyOn(input, "click").mockImplementation(() => {});
    act(() => attach.click());
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("shows 'Check citations' on first run, which focuses the input with the hint", () => {
    mount({ firstRun: true });
    const suggestion = button("Check citations")!;
    act(() => {
      suggestion.focus();
      suggestion.click();
    });
    expect(document.activeElement).toBe(field());
    expect(document.body.textContent).toContain("Add a file or paste a brief to check.");
  });

  it("shows no suggestions once a conversation exists", () => {
    mount({ firstRun: false });
    expect(button("Check citations")).toBeUndefined();
  });
});

describe("stopping", () => {
  it("someone else's running check (canStop false): no Stop button, and Esc offers nothing", async () => {
    const { onStop } = mount({ running: true, canStop: false });
    expect(button("Stop check")).toBeUndefined();
    press("Escape");
    await flush();
    expect(document.querySelector('[role="alertdialog"], [role="dialog"]')).toBeNull();
    expect(onStop).not.toHaveBeenCalled();
  });

  it("Esc while a check runs offers to stop it, truthfully", async () => {
    const { onStop } = mount({ running: true });
    press("Escape");
    await flush();
    const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]')!;
    expect(dialog.textContent).toContain("Stop this check?");
    expect(dialog.textContent).toContain(
      'Citations not checked yet will be marked "Not finished". The results so far are kept.',
    );
    expect(dialog.textContent).not.toContain("Recent");
    expect(dialog.textContent).not.toContain("background");
    expect(dialog.textContent).not.toMatch(/cancel/i);
    const confirm = [...dialog.querySelectorAll("button")].find(
      (b) => b.textContent === "Stop check",
    )!;
    act(() => confirm.click());
    await flush();
    expect(onStop).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(field());
  });

  it("Keep checking closes the offer without stopping", async () => {
    const { onStop } = mount({ running: true });
    press("Escape");
    await flush();
    act(() => button("Keep checking")!.click());
    await flush();
    expect(onStop).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("the bar's Stop check button opens the same offer, and confirming calls onStop once", async () => {
    const { onStop } = mount({ running: true });
    expect(button("Stop following")).toBeUndefined();
    act(() => button("Stop check")!.click());
    await flush();
    const dialog = document.querySelector('[role="dialog"]')!;
    const confirm = [...dialog.querySelectorAll("button")].find(
      (b) => b.textContent === "Stop check",
    )!;
    act(() => confirm.click());
    await flush();
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("reads Stopping… and is off while the stop is going, then Stop check again if it failed", async () => {
    const { rerender, onStart } = mount({ running: true, stopping: true });
    const stopping = button("Stopping…") as HTMLButtonElement;
    expect(stopping.disabled).toBe(true);
    expect(button("Stop check")).toBeUndefined();
    // Esc offers nothing while it is stopping.
    press("Escape");
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // The stop failed: the check is still running, the control is back, and the composer is usable.
    rerender({ running: true, stopping: false });
    const stop = button("Stop check") as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    expect((field() as HTMLTextAreaElement).disabled).toBe(false);
    type("Is this right?");
    expect(onStart).not.toHaveBeenCalled();
    expect((field() as HTMLTextAreaElement).value).toBe("Is this right?");
  });

  it("Esc does nothing special when no check is running", async () => {
    mount();
    press("Escape");
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("the scales", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const files = [
    "composer.tsx",
    "context-chips.tsx",
    "mode-select.tsx",
    "slash-menu.tsx",
    "../shell/first-run.tsx",
  ];

  it("uses only the five type sizes and no arbitrary spacing", () => {
    for (const f of files) {
      const src = readFileSync(resolve(here, f), "utf8");
      expect(src, f).not.toMatch(/\btext-(?:(?:2xs|md|doc|xl|2xl)\b|\[\d)/);
      expect(src, f).not.toMatch(
        /\b-?(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)-\[/,
      );
      for (const [, step] of src.matchAll(
        /\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)-(\d+(?:\.\d)?)\b/g,
      )) {
        expect(["0", "1", "1.5", "2", "3", "4", "6", "8", "12", "16"], `${f}: ${step}`).toContain(
          step,
        );
      }
    }
  });
});

describe("fix round 1", () => {
  it("names the bar's stop button for what it does", () => {
    mount({ running: true });
    const stop = [...document.querySelectorAll("#root-none, button")].find(
      (b) => b.textContent?.trim() === "Stop check",
    );
    expect(stop).toBeDefined();
    expect(
      [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Stop"),
    ).toBe(false);
  });

  it("warns that typed text beside a document isn't sent, and keeps it after sending", async () => {
    const { onStart } = mount();
    const f = sized("brief.pdf", 2048);
    choose([f]);
    type("Focus on the Fourth Circuit cases");
    expect(document.body.textContent).toContain(
      "Typed text isn't sent with a document yet. Spector checks the document's citations.",
    );
    expect(status()).toBe("In context: 1 file · typed text not sent · Quick");
    press("Enter");
    await flush();
    expect(onStart).toHaveBeenCalledWith({ file: f, mode: "quick" });
    expect(field().value).toBe("Focus on the Fourth Circuit cases");
    expect(document.body.textContent).not.toContain("Typed text isn't sent");
  });

  it("shows a disabled Send as a solid muted fill, not faded", () => {
    mount();
    const send = button("Send")!;
    expect(send.className).toContain("bg-surface");
    expect(send.className).toContain("aria-disabled:opacity-100");
    type("hello");
    expect(send.className).not.toContain("bg-surface");
  });

  it("marks focus within the bar with an outline forced colours can paint", () => {
    mount();
    const form = document.querySelector("form")!;
    expect(form.className).toContain("focus-within:outline-transparent");
    expect(form.className).toContain("forced-colors:focus-within:outline-[Highlight]");
  });

  it("renders a stored Thorough on its very first commit, before any effect", () => {
    // Store Thorough, then unmount the setter at once: left mounted, it would fight beforeEach's reset.
    function SetThorough() {
      const [, set] = usePersistentState(MODE_KEY, "quick");
      set("thorough");
      return null;
    }
    const setter = createRoot(document.createElement("div"));
    act(() => setter.render(<SetThorough />));
    act(() => setter.unmount());
    const seen: string[] = [];
    function Probe() {
      useLayoutEffect(() => {
        seen.push(
          document.querySelector('[aria-label^="Mode: "]')?.getAttribute("aria-label") ?? "none",
        );
      }, []);
      return null;
    }
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <TooltipProvider>
          <Composer onStart={async () => true} onStop={() => {}} starting={false} running={false} />
          <Probe />
        </TooltipProvider>,
      ),
    );
    expect(seen).toEqual(["Mode: Thorough"]);
  });

  it("announces a successful attach politely, and a refusal only once", () => {
    mount();
    choose([sized("brief.pdf", 2048)]);
    const polite = [...document.querySelectorAll('[aria-live="polite"]')];
    expect(polite.some((r) => r.textContent?.includes("brief.pdf added"))).toBe(true);
    act(() => button("Remove brief.pdf")!.click());
    choose([sized("big.pdf", 5 * 1024 * 1024)]);
    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe("Files up to 4 MB for now");
    expect(alert.closest("[aria-live]")).toBeNull();
    expect(polite.some((r) => r.textContent?.includes("Files up to 4 MB"))).toBe(false);
  });

  it("takes a paste, a removal, then the same paste again", () => {
    mount();
    const text = longBrief();
    paste(text);
    act(() => button("Remove pasted text")!.click());
    expect(document.activeElement).toBe(field());
    const again = paste(text);
    expect(again.defaultPrevented).toBe(true);
    expect(document.body.textContent).toContain("Pasted text · 450 words");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("");
  });

  it("Esc with the slash list open while a check runs closes the list only", async () => {
    mount({ running: true });
    type("/");
    expect(field().getAttribute("aria-expanded")).toBe("true");
    press("Escape");
    await flush();
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    press("Escape");
    await flush();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Stop this check?");
  });

  it("Esc with the mode menu open while a check runs closes the menu only", async () => {
    mount({ running: true });
    const trigger = button("Mode: Quick")!;
    act(() => trigger.focus());
    press("Enter", {}, trigger);
    await flush();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    press("Escape", {}, document.activeElement!);
    await flush();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("writes only the mode key to localStorage, and nothing to sessionStorage", async () => {
    const local = vi.spyOn(Storage.prototype, "setItem");
    try {
      const { onStart } = mount();
      paste(longBrief());
      type("a typed note");
      choose([sized("brief.pdf", 2048)]);
      await pickMode("Thorough");
      act(() => button("Check citations")!.click());
      await flush();
      expect(onStart).toHaveBeenCalled();
      type("What is a tort?");
      press("Enter");
      await flush();
      const keys = local.mock.calls.map(([k]) => k);
      expect(keys.length).toBeGreaterThan(0);
      expect(new Set(keys)).toEqual(new Set([MODE_KEY]));
      expect(local.mock.contexts.every((c) => c === localStorage)).toBe(true);
    } finally {
      local.mockRestore();
    }
    // Slow on a busy machine (it paces a paste, a file, a mode change and two sends): 5s was not enough once.
  }, 20_000);
});

describe("with chat on (C4)", () => {
  const chatProps = (over: Partial<NonNullable<ComposerProps["chat"]>> = {}) => {
    const onAsk = vi.fn(async () => true);
    return { onAsk, chat: { onAsk, ...over } };
  };

  it("sends a typed question as a chat turn, clears the input, and never says answers aren't open", async () => {
    const { onAsk, chat } = chatProps();
    const { onStart } = mount({ chat });
    type("What does the brief say about the limitations period?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith({
      text: "What does the brief say about the limitations period?",
      mode: "quick",
      document: null,
      matterId: null,
    }, { kind: "unfiled" });
    expect(onStart).not.toHaveBeenCalled();
    expect(field().value).toBe("");
    expect(document.body.textContent).not.toContain("Answers aren't open yet.");
  });

  it("sends the attached file with the question, and drops the typed-text note", async () => {
    const { onAsk, chat } = chatProps();
    mount({ chat });
    const f = sized("brief.pdf", 1000);
    choose([f]);
    type("Is it timely?");
    expect(document.body.textContent).not.toContain("Typed text isn't sent");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith({
      text: "Is it timely?",
      mode: "quick",
      document: { name: "brief.pdf", file: f },
      matterId: null,
    }, { kind: "unfiled" });
  });

  it("with nothing attached, asks about the check on screen's document", async () => {
    const current = { name: "brief.pdf", text: "The brief." };
    const { onAsk, chat } = chatProps({ currentDocument: current });
    mount({ chat });
    type("Is it timely?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ document: current }), { kind: "unfiled" });
  });

  it("in a chat, says what the answer reads in the status line under the composer (nothing inside the form), with a fixed matter chip", () => {
    const { chat } = chatProps({
      matter: { id: "m1", name: "Bellhaven contract dispute", locked: true },
      initialDocument: { name: "brief.pdf", text: "The brief." },
      filedChecks: 1,
      reads: true,
    });
    mount({ chat });
    expect(status()).toBe(
      "Reads brief.pdf · Bellhaven contract dispute fact sheet · 1 filed check · Quick",
    );
    expect(document.querySelector("form")!.textContent).not.toContain("Reads");
    expect(document.querySelectorAll('[data-testid="composer-status"]')).toHaveLength(1);
    expect(button("Remove Bellhaven contract dispute")).toBeUndefined();
    expect(button("Remove brief.pdf")).toBeDefined();
  });

  // D1, the right matter: both of a record's launch routes keep their selection as a chip, and send it as the scope.
  it("launched from a client: the client is the chip, and the question is sent on the client", async () => {
    const onScopeChange = vi.fn();
    const { onAsk, chat } = chatProps({ client: { id: "k2", name: "Bellhaven Holdings", locked: false }, onScopeChange });
    mount({ chat });
    expect(button("Remove Bellhaven Holdings")).toBeDefined();
    expect(field().placeholder).toBe("Ask about this client…");
    type("What's open for them?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ text: "What's open for them?", matterId: null }), {
      kind: "client",
      client: { id: "k2", name: "Bellhaven Holdings" },
    });
    // Removed: the page hears the chat is about nothing yet.
    act(() => button("Remove Bellhaven Holdings")!.click());
    expect(onScopeChange).toHaveBeenLastCalledWith({ kind: "unfiled" });
  });

  it("launched from a matter: the matter is the chip, and the question is sent on the matter with its client", async () => {
    const { onAsk, chat } = chatProps({ matter: { id: "m2", name: "Bellhaven lease renewal", clientId: "k1", locked: false } });
    mount({ chat });
    expect(button("Remove Bellhaven lease renewal")).toBeDefined();
    type("When does it renew?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ matterId: "m2" }), {
      kind: "matter",
      matter: { id: "m2", name: "Bellhaven lease renewal" },
      clientId: "k1",
    });
  });

  it("in a client chat, the client chip is fixed", () => {
    const { chat } = chatProps({ client: { id: "k2", name: "Bellhaven Holdings", locked: true }, reads: true });
    mount({ chat });
    expect(document.body.textContent).toContain("Bellhaven Holdings");
    expect(button("Remove Bellhaven Holdings")).toBeUndefined();
  });

  it("after a reload, the chat's kept document is a chip: a question keeps it, and removing it tells the server", async () => {
    const onDocumentRemoved = vi.fn();
    const { onAsk, chat } = chatProps({ storedDocument: { name: "lease.pdf" }, onDocumentRemoved, reads: true });
    mount({ chat });
    expect(status()).toBe("Reads lease.pdf · Quick");
    type("When does it end?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith({ text: "When does it end?", mode: "quick", document: { name: "lease.pdf", kept: true }, matterId: null }, { kind: "unfiled" });
    expect(onDocumentRemoved).not.toHaveBeenCalled();
    act(() => button("Remove lease.pdf")!.click());
    expect(onDocumentRemoved).toHaveBeenCalledTimes(1);
    expect(status()).toBe("Reads only this chat · Quick");
  });

  it("in a chat with nothing attached, the status line reads only this chat", () => {
    const { chat } = chatProps({ reads: true });
    mount({ chat });
    expect(status()).toBe("Reads only this chat · Quick");
  });

  it("on the first screen (chat on, not in a chat) the form gains nothing and the status line is as before", () => {
    const { chat } = chatProps();
    mount({ chat });
    expect(document.querySelector("form")!.textContent).not.toContain("Reads");
    expect(status()).toBe("Nothing in context · Quick");
  });

  it("with chat off there is no context line and a question still gets the not-open copy", async () => {
    mount();
    expect(document.body.textContent).not.toContain("Reads");
    type("What is a tort?");
    press("Enter");
    await flush();
    expect(document.body.textContent).toContain(
      "Answers aren't open yet. Spector can check the citations in a brief.",
    );
  });
});
