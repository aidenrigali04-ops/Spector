// @vitest-environment jsdom
import { act, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { History } from "lucide-react";
import { MODULE_SCREENS } from "@/components/modules";
import { AppFrame } from "./app-frame";
import { ModulePlaceholder, MODULE_LINES } from "./module-placeholder";
import { navFeatures } from "@/lib/checks-server";
import { localDbOn } from "@/lib/local-db";
import { mergeNav, navItems, PLACEMENTS, type NavItem } from "./nav";

/** Placements whose page is the shell's screen, in its own frame (app/(paper)). */
const SHELL_SCREENS = new Set(["/clients", "/matters", "/agreements", "/calendar", "/messages", "/meetings"]);
const CLASSIC_PLACEMENTS = PLACEMENTS.filter((p) => !SHELL_SCREENS.has(p.href));
import { usePreviewState } from "./preview-state";
import { FOLDED_KEY, Sidebar } from "./sidebar";
import { TooltipProvider } from "@/components/ui-classic/tooltip";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import NotFound from "@/app/(classic)/not-found";
import CheckNotFound from "@/app/(classic)/checks/[id]/not-found";
import ErrorScreen from "@/app/(classic)/error";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
}));

// The firm database is off unless a test turns it on (fix round 1).
let foundation = false;
vi.mock("@/lib/member", () => ({
  foundationOn: () => foundation,
  currentMember: async () => null,
  requireMember: async () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

// "What Spector checks" reads settings on the server (its retention reader pulls in the run store); here it gets fixed facts.
vi.mock("@/lib/coverage-facts", () => ({ coverageFacts: () => ({ max: 150, cap: 50, days: 30, fixture: false, history: true, membersKept: false }) }));

let wide = true;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("min-width: 1024px") ? wide : false;
    },
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

let root: Root | undefined;
beforeEach(() => {
  wide = true;
  pathname = "/";
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  return host;
}

const PROVIDER_NAMES = /anthropic|claude|openai|gpt|gemini|lyxe|fyse|sylis|anton|opus|sonnet|haiku/i;

const EXPECTED = [
  ["/clients", "Clients", "work"],
  ["/matters", "Matters", "work"],
  ["/documents", "Documents", "work"],
  ["/templates", "Templates", "tools"],
  ["/agents", "Agents", "tools"],
  ["/review-tables", "Review tables", "tools"],
  ["/agreements", "Agreements", "tools"],
  ["/invoicing", "Invoicing", "firm"],
  ["/calendar", "Calendar", "firm"],
  ["/email", "Email", "firm"],
  ["/messages", "Messages", "firm"],
  ["/meetings", "Meetings", "firm"],
  ["/preferences", "Settings", "foot"],
  ["/coverage", "What Spector checks", "foot"],
];

describe("navItems", () => {
  it("returns exactly the placements, in order and group, when nothing is built", () => {
    expect(PLACEMENTS.map((p) => [p.href, p.label, p.group])).toEqual(EXPECTED);
    expect(PLACEMENTS.every((p) => !p.built)).toBe(true);
    expect(navItems({ checksOn: false, history: false })).toEqual(PLACEMENTS);
  });

  it("puts a built item in the place of the placement with its href", () => {
    const settings: NavItem = { href: "/preferences", label: "Settings", icon: History, place: "foot", group: "foot", built: true };
    const merged = mergeNav([settings]);
    expect(merged).toHaveLength(PLACEMENTS.length);
    expect(merged.find((i) => i.href === "/preferences")).toBe(settings);
    expect(merged.map((i) => i.href)).toEqual(PLACEMENTS.map((p) => p.href));
  });

  it("with the firm database on, Clients and Matters are built in their places in Work; nothing is added", () => {
    const items = navItems({ checksOn: false, history: false, foundation: true });
    expect(items).toHaveLength(PLACEMENTS.length);
    for (const [href, label, i] of [["/clients", "Clients", 0], ["/matters", "Matters", 1]] as const) {
      expect(items.find((item) => item.href === href)).toMatchObject({ label, group: "work", place: "main", built: true, icon: PLACEMENTS[i]!.icon });
    }
    expect(items.filter((i) => i.built).map((i) => i.href)).toEqual(["/clients", "/matters"]);
    expect(items.map((i) => i.href)).toEqual(PLACEMENTS.map((p) => p.href));
  });

  it("with the firm database off, Clients and Matters are the placements", () => {
    expect(navItems({ checksOn: false, history: false, foundation: false })).toEqual(PLACEMENTS);
  });
});

describe("navFeatures", () => {
  it("says whether checks are on and whether there is a local store, from env alone", () => {
    expect(navFeatures({ SPECTOR_CHECKS_ENABLED: "true" })).toMatchObject({ checksOn: true, history: true });
    expect(navFeatures({})).toMatchObject({ checksOn: false, history: true });
    expect(navFeatures({ SPECTOR_CHECKS_ENABLED: "true", VERCEL: "1" })).toMatchObject({ checksOn: true, history: false });
  });

  it("says the firm database is on exactly when foundationOn would", () => {
    for (const env of [{}, { VERCEL: "1" }, { NODE_ENV: "production" }, { NODE_ENV: "production", VERCEL_ENV: "production" }, { NODE_ENV: "development" }]) {
      expect(navFeatures(env).foundation).toBe(localDbOn(env));
    }
  });
});

describe("Sidebar links", () => {
  it("marks only the link for the page on screen as current, by more than colour", () => {
    pathname = "/matters";
    mount(<Sidebar items={PLACEMENTS as NavItem[]} />);
    const links = [...document.querySelectorAll("nav a")];
    const current = links.filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual(["Matters"]);
    expect(current[0]!.className).toContain("font-medium");
    expect(links.find((a) => a.textContent === "Clients")?.hasAttribute("aria-current")).toBe(false);
  });

  it("keeps New check the one prominent element, as a link to /", () => {
    mount(<Sidebar items={PLACEMENTS as NavItem[]} />);
    const newCheck = [...document.querySelectorAll("nav a")].find((a) => a.textContent?.trim() === "New check");
    expect(newCheck?.getAttribute("href")).toBe("/");
    const nav = document.querySelector("nav")!;
    for (const caption of ["Tools", "Firm"]) expect(nav.textContent).toContain(caption);
    // Work has no caption: its links sit in the top list.
    expect([...nav.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Tools", "Firm"]);
    expect(nav.textContent).not.toMatch(PROVIDER_NAMES);
  });
});

describe("folding groups", () => {
  const group = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("nav h2 button")].find((b) => b.textContent === name)!;
  const labels = () => [...document.querySelectorAll("nav a")].map((a) => a.textContent?.trim());

  // First: the hook keeps an in-memory copy, so this must run before any test writes the key.
  it("starts with Firm folded and everything else open; opening Firm is remembered", () => {
    window.localStorage.removeItem(FOLDED_KEY);
    pathname = "/";
    mount(<Sidebar items={PLACEMENTS as NavItem[]} />);
    expect(group("Firm").getAttribute("aria-expanded")).toBe("false");
    expect(labels()).not.toContain("Invoicing");
    expect(labels()).toContain("Templates");
    expect(labels()).toContain("Clients");

    act(() => group("Firm").click());
    expect(labels()).toContain("Invoicing");
    expect(window.localStorage.getItem(FOLDED_KEY)).toBe("none");
    window.localStorage.removeItem(FOLDED_KEY);
  });

  it("folds a group from its caption, keeps the page on screen, and remembers it", () => {
    window.localStorage.setItem(FOLDED_KEY, "none");
    pathname = "/agents";
    mount(<Sidebar items={PLACEMENTS as NavItem[]} />);
    expect(group("Tools").getAttribute("aria-expanded")).toBe("true");
    expect(labels()).toContain("Templates");

    act(() => group("Tools").click());
    expect(group("Tools").getAttribute("aria-expanded")).toBe("false");
    expect(labels()).not.toContain("Templates");
    expect(labels()).toContain("Agents");
    expect(labels()).toContain("Clients");
    expect(window.localStorage.getItem(FOLDED_KEY)).toBe("tools");

    act(() => group("Tools").click());
    expect(labels()).toContain("Templates");
    expect(window.localStorage.getItem(FOLDED_KEY)).toBe("none");
    window.localStorage.removeItem(FOLDED_KEY);
  });

  it("folds Recent too", () => {
    window.localStorage.setItem(FOLDED_KEY, "none");
    pathname = "/";
    mount(<Sidebar items={PLACEMENTS as NavItem[]} recent={[]} />);
    expect(document.querySelector("nav")!.textContent).toContain("Checks you run appear here");
    act(() => group("Recent").click());
    expect(group("Recent").getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector("nav")!.textContent).not.toContain("Checks you run appear here");
    expect(window.localStorage.getItem(FOLDED_KEY)).toBe("recent");
    window.localStorage.removeItem(FOLDED_KEY);
  });

  it("after mount, every section's aria-expanded matches the saved state", () => {
    forgetPersistentStateForTests();
    window.localStorage.setItem(FOLDED_KEY, "tools,recent");
    pathname = "/";
    mount(<Sidebar items={PLACEMENTS as NavItem[]} recent={[]} />);
    expect(group("Tools").getAttribute("aria-expanded")).toBe("false");
    expect(group("Recent").getAttribute("aria-expanded")).toBe("false");
    expect(group("Firm").getAttribute("aria-expanded")).toBe("true");
    expect(labels()).not.toContain("Templates");
    expect(labels()).toContain("Invoicing");
    expect(document.querySelector("nav")!.textContent).not.toContain("Checks you run appear here");
  });

  it("a missing, empty or malformed saved value means the default", () => {
    forgetPersistentStateForTests();
    pathname = "/";
    for (const bad of [null, "", "garbage", "tools,bogus"]) {
      forgetPersistentStateForTests();
      if (bad === null) window.localStorage.removeItem(FOLDED_KEY);
      else window.localStorage.setItem(FOLDED_KEY, bad);
      act(() => root?.unmount());
      mount(<Sidebar items={PLACEMENTS as NavItem[]} recent={[]} />);
      expect(group("Firm").getAttribute("aria-expanded")).toBe("false");
      expect(group("Tools").getAttribute("aria-expanded")).toBe("true");
      expect(group("Recent").getAttribute("aria-expanded")).toBe("true");
    }
  });

  it("hydrates a saved state with no warning, and the server markup lets CSS fold it before JS", async () => {
    forgetPersistentStateForTests();
    const { renderToString } = await import("react-dom/server");
    const { hydrateRoot } = await import("react-dom/client");
    window.localStorage.setItem(FOLDED_KEY, "tools,recent");
    pathname = "/agents";
    const ui = <Sidebar items={PLACEMENTS as NavItem[]} recent={[]} />;
    // What the server sends: every section's links present, the sections marked for the boot CSS.
    const html = renderToString(ui);
    expect(html).toContain('data-nav-section="tools"');
    expect(html).toContain('data-nav-section="firm"');
    expect(html).toContain('data-nav-section="recent"');
    expect(html).toContain("Invoicing");
    expect(html).toContain("Templates");

    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    const errors: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => void errors.push(args));
    let hydrated: Root | undefined;
    try {
      act(() => {
        hydrated = hydrateRoot(host, ui);
      });
      expect(errors).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(group("Tools").getAttribute("aria-expanded")).toBe("false");
    expect(group("Firm").getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("[data-nav-pre]")).toBeNull();
    expect(labels()).not.toContain("Templates");
    expect(labels()).toContain("Agents");
    expect(labels()).toContain("Invoicing");
    act(() => hydrated?.unmount());
  });

  it("the icon rail ignores folding", () => {
    window.localStorage.setItem(FOLDED_KEY, "firm");
    pathname = "/";
    mount(
      <TooltipProvider>
        <Sidebar items={PLACEMENTS as NavItem[]} collapsed />
      </TooltipProvider>,
    );
    expect(document.querySelector('nav a[href="/invoicing"]')).not.toBeNull();
    window.localStorage.removeItem(FOLDED_KEY);
  });
});

function Frame({ withPreview = false, children }: { withPreview?: boolean; children?: ReactNode }) {
  const preview = usePreviewState();
  return (
    <AppFrame preview={preview} title="Clients" sidebar={{}} previewContent={withPreview ? {} : undefined}>
      {children}
    </AppFrame>
  );
}

describe("AppFrame without a preview", () => {
  it("renders no complementary landmark and no panel button", () => {
    mount(<Frame />);
    expect(document.querySelector("aside")).toBeNull();
    expect(document.querySelector('[role="complementary"]')).toBeNull();
    expect([...document.querySelectorAll("button")].some((b) => /preview/i.test(b.getAttribute("aria-label") ?? ""))).toBe(false);
  });

  it("closes the phone drawer after the pathname changes", () => {
    wide = false;
    mount(<Frame />);
    const menu = [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Open menu")!;
    act(() => menu.click());
    expect(document.querySelector('[role="dialog"] nav')).not.toBeNull();
    pathname = "/matters";
    act(() => root!.render(<Frame />));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("placement pages", () => {
  const placeholderRegion = () => document.querySelector("[data-module-placeholder]")!;

  it.each(PLACEMENTS.map((p) => [p.label, p.href] as const))("%s says what it will do and that it isn't built", (label, href) => {
    void label;
    mount(<ModulePlaceholder line={MODULE_LINES[href]!} />);
    const region = placeholderRegion();
    expect(region.textContent).toContain(MODULE_LINES[href]);
    expect(region.textContent).toContain("Not built yet.");
    expect(region.querySelector("form, input, textarea, select")).toBeNull();
    const controls = [...region.querySelectorAll("a, button")].map((el) => el.textContent?.trim());
    expect(controls).toEqual([]);
    expect(region.textContent).not.toMatch(PROVIDER_NAMES);
  });

  // A placement's page in the chat screens' frame. The rest are the shell's screens, in its own frame.
  const pages = import.meta.glob<{ default: ComponentType }>("../../app/\\(classic\\)/\\(modules\\)/*/page.tsx", { eager: true });
  const shellPages = import.meta.glob("../../app/\\(paper\\)/\\(app\\)/*/page.tsx");
  const pageFor = (slug: string) => Object.entries(pages).find(([path]) => path.split("/").at(-2) === slug)![1];

  it("has a page for every placement, each in the frame with its title", () => {
    const slugs = Object.keys(pages).map((path) => path.split("/").at(-2));
    expect(slugs.sort()).toEqual(CLASSIC_PLACEMENTS.map((p) => p.href.slice(1)).sort());
    const shellSlugs = Object.keys(shellPages).map((path) => path.split("/").at(-2));
    for (const href of SHELL_SCREENS) expect(shellSlugs, href).toContain(href.slice(1));
    for (const p of CLASSIC_PLACEMENTS) {
      const slug = p.href.slice(1);
      const Page = pageFor(slug).default;
      pathname = p.href;
      mount(<Page />);
      expect(document.querySelector("h1")?.textContent).toBe(p.label);
      expect(document.querySelector("nav")).not.toBeNull();
      expect(document.querySelector("aside")).toBeNull();
      // A built page (Settings, What Spector checks) shows its content; a shown screen when one exists; else the placeholder.
      if (slug === "preferences") {
        expect(document.querySelector("[data-module-placeholder]")).toBeNull();
        expect(document.querySelectorAll('[role="radiogroup"]')).toHaveLength(2);
      } else if (slug === "coverage") {
        expect(document.querySelector("[data-module-placeholder]")).toBeNull();
        expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toContain("What it checks");
      } else if (!MODULE_SCREENS[slug]) {
        expect(placeholderRegion().textContent).toContain(MODULE_LINES[p.href]);
        expect(placeholderRegion().textContent).toContain("Not built yet.");
      }
      act(() => root!.unmount());
      root = undefined;
      document.body.innerHTML = "";
    }
  });
});

describe("not-found and error screens", () => {
  it("says the page wasn't found, with a link to a new check", () => {
    mount(<NotFound />);
    expect(document.querySelector("main h2, main h1")?.textContent).toBeDefined();
    expect(document.body.textContent).toContain("Page not found");
    expect(document.body.textContent).toContain("This page doesn't exist.");
    const link = [...document.querySelectorAll("main a")].find((a) => a.textContent?.trim() === "New check");
    expect(link?.getAttribute("href")).toBe("/");
  });

  it("says a check wasn't found and where checks are kept", () => {
    mount(<CheckNotFound />);
    expect(document.body.textContent).toContain("This check wasn't found");
    expect(document.body.textContent).toContain("Checks are kept on the computer that ran them.");
    const link = [...document.querySelectorAll("main a")].find((a) => a.textContent?.trim() === "New check");
    expect(link?.getAttribute("href")).toBe("/");
  });

  it("offers Try again, which calls reset once, and shows the reference", () => {
    const reset = vi.fn();
    const error = Object.assign(new Error("boom"), { digest: "abc123" });
    mount(<ErrorScreen error={error} reset={reset} />);
    expect(document.body.textContent).toContain("Something went wrong");
    expect(document.body.textContent).toContain("This page couldn't be shown.");
    expect(document.body.textContent).toContain("Reference: abc123");
    expect(document.body.textContent).not.toContain("boom");
    const again = [...document.querySelectorAll("main button")].find((b) => b.textContent?.trim() === "Try again")!;
    act(() => (again as HTMLButtonElement).click());
    expect(reset).toHaveBeenCalledTimes(1);
    const link = [...document.querySelectorAll("main a")].find((a) => a.textContent?.trim() === "New check");
    expect(link?.getAttribute("href")).toBe("/");
  });
});

describe("who may open a page (owner, 2026-12-06)", () => {
  /** Every element in a server tree, without rendering it. */
  function* walk(node: unknown): Generator<{ type?: unknown; props?: Record<string, unknown> }> {
    if (Array.isArray(node)) for (const n of node) yield* walk(n);
    else if (node && typeof node === "object") {
      const el = node as { type?: unknown; props?: Record<string, unknown> };
      yield el;
      yield* walk(el.props?.children);
    }
  }
  const uses = (tree: unknown, gate: unknown) => [...walk(tree)].some((el) => el.type === gate);
  /** A page's tree, with a ModulePage opened up. */
  const treeOf = (Screen: () => unknown) => {
    const page = Screen() as { props: { children: unknown } };
    const content = [...walk(page)].find((el) => typeof el.type === "function" && (el.type as { name?: string }).name === "ModulePage");
    return content ? (content.type as (p: unknown) => unknown)(content.props) : page;
  };

  afterEach(() => {
    foundation = false;
  });

  it("opens every shown screen, placeholder and not-found screen in the chat frame to a visitor", async () => {
    const { SignedIn, WithMember } = await import("./signed-in");
    const modules = import.meta.glob<{ default: () => unknown }>("../../app/\\(classic\\)/\\(modules\\)/*/page.tsx", { eager: true });
    const open = [...Object.values(modules).map((m) => m.default), NotFound as () => unknown, CheckNotFound as () => unknown];
    // The shell's screens (Clients, Matters and the rest) sit behind its own layout, which asks for an account.
    expect(open.length).toBe(CLASSIC_PLACEMENTS.length + 2);
    foundation = true;
    for (const Screen of open) {
      const tree = treeOf(Screen);
      expect(uses(tree, WithMember)).toBe(true);
      expect(uses(tree, SignedIn)).toBe(false);
    }
    foundation = false;
    const tree = treeOf(Object.values(modules)[0]!.default);
    expect(uses(tree, WithMember) || uses(tree, SignedIn)).toBe(false);
  });

  it("draws the error screen's sidebar with no script tag: the root layout carries the boot scripts", () => {
    mount(<ErrorScreen error={new Error("x")} reset={() => {}} />);
    expect(document.querySelectorAll("script")).toHaveLength(0);
  });
});
