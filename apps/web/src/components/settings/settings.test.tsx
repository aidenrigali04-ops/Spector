// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer, MODE_KEY } from "@/components/composer/composer";
import { TooltipProvider } from "@/components/ui-classic/tooltip";
import { readTheme, setTheme, THEME_KEY } from "@/lib/theme";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import { SettingsForm } from "./settings-form";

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

beforeEach(() => {
  forgetPersistentStateForTests();
  localStorage.clear();
  document.documentElement.className = "";
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

function mount(ui: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<TooltipProvider>{ui}</TooltipProvider>));
  return host;
}

const radio = (host: ParentNode, name: string) =>
  [...host.querySelectorAll<HTMLElement>('[role="radio"]')].find((r) => r.textContent?.startsWith(name))!;
const checked = (group: Element) => [...group.querySelectorAll('[role="radio"]')].filter((r) => r.getAttribute("aria-checked") === "true");
const click = (el: HTMLElement) => act(() => el.click());
const key = (el: HTMLElement, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

describe("Settings: the intro", () => {
  it("says only Theme and Mode are kept in this browser", () => {
    const host = mount(<SettingsForm />);
    expect(host.querySelector("[data-page-intro] p")!.textContent).toBe("Theme and mode are kept in this browser and take effect as you choose them.");
  });
});

describe("Settings: theme", () => {
  it("starts on System with neither class on <html>", () => {
    const host = mount(<SettingsForm />);
    expect(radio(host, "System").getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.classList.contains("dark") || document.documentElement.classList.contains("light")).toBe(false);
  });

  it("choosing Dark stores dark and puts it on <html>; System removes both classes", () => {
    const host = mount(<SettingsForm />);
    click(radio(host, "Dark"));
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    click(radio(host, "Light"));
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    click(radio(host, "System"));
    expect(document.documentElement.classList.contains("light") || document.documentElement.classList.contains("dark")).toBe(false);
    expect(radio(host, "System").getAttribute("aria-checked")).toBe("true");
  });

  it("shows a stored theme as chosen, and a bad stored value as System", () => {
    localStorage.setItem(THEME_KEY, "dark");
    let host = mount(<SettingsForm />);
    expect(radio(host, "Dark").getAttribute("aria-checked")).toBe("true");
    act(() => root!.unmount());
    document.body.innerHTML = "";
    forgetPersistentStateForTests();
    localStorage.setItem(THEME_KEY, "nonsense");
    host = mount(<SettingsForm />);
    expect(radio(host, "System").getAttribute("aria-checked")).toBe("true");
  });
});

describe("Settings: mode for new checks", () => {
  it("lists Quick and Thorough with their use lines, no model or provider names", () => {
    const host = mount(<SettingsForm />);
    expect(host.textContent).toContain("Mode for new checks");
    expect(host.textContent).toContain("Quick");
    expect(host.textContent).toContain("Fast checks");
    expect(host.textContent).toContain("Thorough");
    expect(host.textContent).toContain("Deepest review");
    expect(host.textContent).toContain("You can change it for any check in the bar.");
    expect(host.textContent).not.toMatch(/Lyxe|Fyse|Sylis|Anton|Claude|Gemini|Anthropic|Google|OpenAI|Opus|Sonnet|Haiku|GPT/);
    expect(radio(host, "Quick").getAttribute("aria-checked")).toBe("true");
  });

  it("choosing Thorough writes the composer's key, and a newly mounted composer starts in Thorough", () => {
    const host = mount(<SettingsForm />);
    click(radio(host, "Thorough"));
    expect(localStorage.getItem(MODE_KEY)).toBe("thorough");
    act(() => root!.unmount());
    document.body.innerHTML = "";

    const bar = mount(<Composer onStart={vi.fn(async () => true)} onStop={vi.fn()} starting={false} running={false} />);
    expect(bar.querySelector('[aria-label="Mode: Thorough"]')).not.toBeNull();
  });

  it("shows the mode the bar stored", () => {
    localStorage.setItem(MODE_KEY, "thorough");
    const host = mount(<SettingsForm />);
    expect(radio(host, "Thorough").getAttribute("aria-checked")).toBe("true");
  });
});

describe("Settings: structure and keys", () => {
  it("is a list of sections: each a fieldset with a legend, one radio checked, roving tab stop", () => {
    const host = mount(<SettingsForm />);
    const sets = [...host.querySelectorAll("fieldset")];
    expect(sets.map((s) => s.querySelector("legend")?.textContent)).toEqual(["Theme", "Mode for new checks"]);
    for (const set of sets) {
      expect(set.getAttribute("role")).toBe("radiogroup");
      expect(checked(set)).toHaveLength(1);
      const stops = [...set.querySelectorAll<HTMLElement>('[role="radio"]')].filter((r) => r.tabIndex === 0);
      expect(stops).toHaveLength(1);
      expect(stops[0]).toBe(checked(set)[0]);
    }
    expect(host.querySelectorAll("h1")).toHaveLength(0);
  });

  it("moves with the arrow keys, wrapping, and chooses as it goes", () => {
    const host = mount(<SettingsForm />);
    const theme = host.querySelectorAll("fieldset")[0]!;
    // Starts on System (last): ArrowRight wraps to Light.
    key(radio(host, "System"), "ArrowRight");
    expect(checked(theme)[0]!.textContent).toMatch(/^Light/);
    expect(document.activeElement).toBe(radio(host, "Light"));
    key(radio(host, "Light"), "ArrowDown");
    expect(checked(theme)[0]!.textContent).toMatch(/^Dark/);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    key(radio(host, "Dark"), "ArrowLeft");
    expect(checked(theme)[0]!.textContent).toMatch(/^Light/);
    key(radio(host, "Light"), "ArrowUp");
    expect(checked(theme)[0]!.textContent).toMatch(/^System/);
    const mode = host.querySelectorAll("fieldset")[1]!;
    key(radio(host, "Quick"), "ArrowDown");
    expect(checked(mode)[0]!.textContent).toMatch(/^Thorough/);
    expect(localStorage.getItem(MODE_KEY)).toBe("thorough");
  });

  it("makes every option at least 44px tall", () => {
    const host = mount(<SettingsForm />);
    const options = host.querySelectorAll('[role="radio"]');
    expect(options).toHaveLength(5);
    for (const o of options) expect(o.className).toMatch(/\bmin-h-11\b/);
  });

  it("renders on the server with no account and no browser storage, with the shared body", () => {
    const html = renderToString(<SettingsForm />);
    const page = document.createElement("div");
    page.innerHTML = html;
    expect(page.querySelectorAll("[data-page-body]")).toHaveLength(1);
    expect(page.querySelectorAll("[data-page-intro] h1, [data-page-intro] h2")).toHaveLength(0);
    expect(page.querySelectorAll("h1")).toHaveLength(0);
    // Saves on change: no primary button.
    expect(page.querySelectorAll("button:not([role=radio]), a")).toHaveLength(0);
  });
});

describe("Settings: theme follows the shared store", () => {
  it("a change made through setTheme moves the radios, and the radios move the store", () => {
    const host = mount(<SettingsForm />);
    expect(radio(host, "System").getAttribute("aria-checked")).toBe("true");
    act(() => setTheme("dark"));
    expect(radio(host, "Dark").getAttribute("aria-checked")).toBe("true");
    act(() => setTheme("light"));
    expect(radio(host, "Light").getAttribute("aria-checked")).toBe("true");
    click(radio(host, "System"));
    expect(readTheme()).toBe("system");
  });
});
