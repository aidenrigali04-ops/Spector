// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findIntegrations, INTEGRATIONS, STACK_TOOLS } from "./integrations";
import { IntegrationsButton } from "./integrations-overlay";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root!.render(<IntegrationsButton />));
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-tool]")];
const named = (name: string) => [...dialog()!.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name)!;
async function open() {
  act(() => document.querySelector<HTMLElement>('button[aria-label^="Integrations"]')!.click());
  await flush();
}

describe("the integrations list", () => {
  it("finds a tool by its name or kind, within a category", () => {
    expect(findIntegrations("gmail", null).map((t) => t.id)).toEqual(["gmail"]);
    expect(findIntegrations("", "billing").every((t) => t.category === "billing")).toBe(true);
    expect(findIntegrations("gmail", "billing")).toEqual([]);
  });

  it("shows three logos on the button", () => {
    expect(STACK_TOOLS).toHaveLength(3);
  });
});

describe("the integrations overlay", () => {
  it("opens over the page with every tool, each coming soon", async () => {
    await open();
    expect(dialog()!.textContent).toContain("Integrations");
    expect(cards()).toHaveLength(INTEGRATIONS.length);
    expect(cards().every((c) => c.textContent!.includes("Coming soon"))).toBe(true);
  });

  it("a tool has its own page, where Connect is off; Back returns to its card and the category chosen", async () => {
    await open();
    act(() => named("Billing").click());
    const count = cards().length;
    const first = cards()[0]!;
    const id = first.dataset.tool;
    act(() => first.click());
    const tool = INTEGRATIONS.find((t) => t.id === id)!;
    expect(dialog()!.querySelector("h2")!.textContent).toBe(tool.name);
    expect((named("Connect") as HTMLButtonElement).disabled).toBe(true);
    expect(dialog()!.textContent).toContain(`Connecting ${tool.name} is coming soon.`);
    expect(dialog()!.querySelector("a")!.rel).toContain("noopener");
    act(() => named("All integrations").click());
    expect(cards()).toHaveLength(count);
    expect((document.activeElement as HTMLElement).dataset.tool).toBe(id);
  });

  it("says when nothing matches, and shows all again", async () => {
    await open();
    const search = dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "zzz");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(dialog()!.textContent).toContain("No integrations match “zzz”.");
    act(() => named(`Show all ${INTEGRATIONS.length}`).click());
    expect(cards()).toHaveLength(INTEGRATIONS.length);
  });
});
