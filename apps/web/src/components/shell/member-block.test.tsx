// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui-classic/tooltip";

const signOut = vi.fn(async () => undefined);
vi.mock("@/app/(classic)/sign-in/actions", () => ({ signOut }));
vi.mock("next/navigation", () => ({ usePathname: () => "/preferences" }));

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
    expect(host!.querySelector('a[href="/preferences"]')).toBeNull();
    expect(host!.querySelector('a[href="/coverage"]')).toBeNull();
  });

  it("opens upward with the firm, Settings, What Spector checks and Sign out", () => {
    mount();
    const menu = openMenu();
    expect(menu.getAttribute("data-side")).toBe("top");
    expect(menu.textContent).toBe("Marrow & Lisle LLPSettingsWhat Spector checksSign out");
    const links = [...menu.querySelectorAll<HTMLAnchorElement>('a[role="menuitem"]')];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/preferences", "/coverage"]);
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
    expect(html).toContain('href="/preferences"');
    expect(html).toContain('href="/coverage"');
  });
});

describe("sidebar foot, signed out (owner, 2026-12-06)", () => {
  function mountSignedOut({ collapsed = false, accounts = true }: { collapsed?: boolean; accounts?: boolean } = {}) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <TooltipProvider>
          {/* Local testing's sign-in opts in to Create account (the default is off: real sign-in has no open sign-up). */}
          <MemberProvider member={null} signUp>
            <Sidebar items={items} collapsed={collapsed} accounts={accounts} />
          </MemberProvider>
        </TooltipProvider>,
      ),
    );
  }

  it("keeps the foot links as rows, then Sign in (outline) and Create account (quiet) side by side", () => {
    mountSignedOut();
    const foot = host!.querySelector<HTMLElement>("[data-account-foot]")!;
    const links = [...foot.querySelectorAll<HTMLAnchorElement>("a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Sign in", "/sign-in"],
      ["Create account", "/sign-up"],
    ]);
    expect(links[0]!.className).toContain("border");
    expect(links[1]!.className).not.toContain("border-border");
    // The foot links stay above, as rows.
    const settings = host!.querySelector('a[href="/preferences"]')!;
    expect(settings.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(host!.querySelector('a[href="/coverage"]')).not.toBeNull();
    expect(host!.querySelector('button[aria-haspopup="menu"]')).toBeNull();
  });

  it("collapsed, is one sign-in icon button with a tooltip", () => {
    mountSignedOut({ collapsed: true });
    const foot = host!.querySelector<HTMLElement>("[data-account-foot]")!;
    const links = [...foot.querySelectorAll<HTMLAnchorElement>("a")];
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/sign-in");
    expect(links[0]!.getAttribute("aria-label")).toBe("Sign in");
    expect(links[0]!.querySelector("svg")).not.toBeNull();
    expect(links[0]!.textContent).toBe("");
    // Its tooltip trigger.
    expect(links[0]!.hasAttribute("data-state")).toBe(true);
  });

  it("has no sign-in buttons with accounts off (the firm database off): as before", () => {
    mountSignedOut({ accounts: false });
    expect(host!.querySelector("[data-account-foot]")).toBeNull();
    expect(host!.querySelector('a[href="/sign-in"]')).toBeNull();
  });

  it("signed in, the account row is as it was, with no sign-in buttons", () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <TooltipProvider>
          <MemberProvider member={priya}>
            <Sidebar items={items} accounts />
          </MemberProvider>
        </TooltipProvider>,
      ),
    );
    expect(host!.querySelector("[data-account-foot]")).toBeNull();
    expect(host!.querySelector('a[href="/sign-in"]')).toBeNull();
    expect(host!.querySelector('button[aria-haspopup="menu"]')!.textContent).toBe("PNPriya Natarajan · Paralegal");
  });
});
