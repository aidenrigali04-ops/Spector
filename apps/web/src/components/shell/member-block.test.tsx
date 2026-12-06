// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

const signOut = vi.fn(async () => undefined);
vi.mock("@/app/sign-in/actions", () => ({ signOut }));
vi.mock("next/navigation", () => ({ usePathname: () => "/settings" }));

const { MemberBlock, MemberProvider, initials } = await import("./member-block");
const { Sidebar } = await import("./sidebar");
const { navItems, NO_FEATURES } = await import("./nav");

const priya = { name: "Priya Natarajan", role: "paralegal" as const, firmName: "Marrow & Lisle LLP" };
const items = navItems(NO_FEATURES);

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // Radix menus measure and scroll; jsdom has neither.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  signOut.mockClear();
});

function mount(collapsed = false) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <MemberProvider member={priya}>
          <Sidebar items={items} collapsed={collapsed} />
        </MemberProvider>
      </TooltipProvider>,
    ),
  );
}

function openMenu() {
  const trigger = host!.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
  act(() => trigger.focus());
  act(() => {
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  return document.querySelector<HTMLElement>('[role="menu"]')!;
}

describe("account row", () => {
  it("makes initials from the first and last name", () => {
    expect(initials("Dana Okafor")).toBe("DO");
    expect(initials("Priya  K. Natarajan")).toBe("PN");
    expect(initials("Sam")).toBe("S");
    expect(initials("")).toBe("");
  });

  it("shows initials, then the name and role on one line, in one button at the sidebar's foot", () => {
    mount();
    const trigger = host!.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(trigger.textContent).toBe("PNPriya Natarajan · Paralegal");
  });

  it("moves the foot links into the menu: no Settings row in the sidebar itself", () => {
    mount();
    expect(host!.querySelector('a[href="/settings"]')).toBeNull();
    expect(host!.querySelector('a[href="/coverage"]')).toBeNull();
  });

  it("opens upward with the firm, Settings, What Spector checks and Sign out", () => {
    mount();
    const menu = openMenu();
    expect(menu.getAttribute("data-side")).toBe("top");
    expect(menu.textContent).toBe("Marrow & Lisle LLPSettingsWhat Spector checksSign out");
    const links = [...menu.querySelectorAll<HTMLAnchorElement>('a[role="menuitem"]')];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/settings", "/coverage"]);
    expect(links[0]!.getAttribute("aria-current")).toBe("page");
    expect(links[1]!.hasAttribute("aria-current")).toBe(false);
  });

  it("signs out from the menu", () => {
    mount();
    const menu = openMenu();
    const item = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent === "Sign out")!;
    act(() => item.click());
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("collapsed, is the initials alone, named for the person, with the same menu", () => {
    mount(true);
    const trigger = host!.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(trigger.getAttribute("aria-label")).toBe("Account: Priya Natarajan");
    expect(trigger.textContent).toBe("PN");
    expect(openMenu().textContent).toContain("Sign out");
  });

  it("signed out, there is no account row and the foot links are plain rows", () => {
    expect(renderToString(<MemberBlock />)).toBe("");
    const html = renderToString(
      <TooltipProvider>
        <Sidebar items={items} />
      </TooltipProvider>,
    );
    expect(html).not.toContain("Sign out");
    expect(html).toContain('href="/settings"');
    expect(html).toContain('href="/coverage"');
  });
});
