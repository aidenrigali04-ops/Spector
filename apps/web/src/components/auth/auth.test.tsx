// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// jsdom has no AnimationEvent, and without one React listens for a prefixed name that no browser sends any more.
vi.hoisted(() => {
  (globalThis as { AnimationEvent?: unknown }).AnimationEvent ??= Event;
});

const { ContractVisual } = await import("./contract-visual");
const { ProviderButtons } = await import("./provider-buttons");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  Reflect.deleteProperty(Element.prototype, "getAnimations");
});

function show(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const picture = () => document.querySelector(".contract")!;
const scene = () => picture().getAttribute("data-scene");
const stage = () => document.querySelector('[role="img"]')!;
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
const press = (name: string) => act(() => button(name).click());
const lineEnds = () => act(() => void document.querySelector(".contract-line")!.dispatchEvent(new Event("animationend", { bubbles: true })));

describe("the picture beside the signing-in forms", () => {
  it("reads the lease, writes the amendment, signs it, and goes around again", () => {
    show(<ContractVisual />);
    const seen = [[scene(), stage().getAttribute("data-turn")]];
    for (let i = 0; i < 3; i++) {
      lineEnds();
      seen.push([scene(), stage().getAttribute("data-turn")]);
    }
    expect(seen).toEqual([
      ["analyze", "first"],
      ["draft", "next"],
      ["sign", "next"],
      ["analyze", "next"],
    ]);
  });

  it("says in words what each scene shows, and which step is on", () => {
    show(<ContractVisual />);
    for (const [name, words] of [
      ["Draft", "An amendment to the lease being written"],
      ["Sign", "The amendment being signed"],
      ["Analyze", "A commercial lease being read"],
    ] as const) {
      press(name);
      expect(stage().getAttribute("aria-label")).toContain(words);
      expect(document.querySelector('[aria-current="step"]')?.textContent).toBe(name);
    }
  });

  it("holds still when paused, and plays again when a step is picked", () => {
    show(<ContractVisual />);
    press("Pause the picture");
    expect(picture().hasAttribute("data-paused")).toBe(true);
    const before = stage();
    press("Sign");
    expect(picture().hasAttribute("data-paused")).toBe(false);
    expect(button("Pause the picture")).toBeDefined();
    // A new stage each time, so that a scene picked twice starts from its beginning.
    const picked = stage();
    expect(picked).not.toBe(before);
    press("Sign");
    expect([scene(), stage() === picked]).toEqual(["sign", false]);
  });

  it("moves on when the first scene ended before the page's script arrived", () => {
    Element.prototype.getAnimations = () => [{ playState: "finished" } as Animation];
    show(<ContractVisual />);
    expect(scene()).toBe("draft");
  });
});

describe("Google and Microsoft", () => {
  it("say they're coming, and can't be pressed or sent with the form", () => {
    show(<ProviderButtons />);
    const buttons = [...document.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Continue with Google Coming soon", "Continue with Microsoft Coming soon"]);
    for (const b of buttons) {
      expect(b.disabled).toBe(true);
      // A disabled submit button here would be the form's first, and stop Enter from sending the email form.
      expect(b.type).toBe("button");
    }
  });
});
