// @vitest-environment jsdom
import { act, useEffect, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckRecord } from "@/lib/check-record";
import { AppFrame } from "./app-frame";
import { ChatColumn } from "./chat-column";
import { FirstRunIntro, partOfDay } from "./first-run";
import { navItems, NO_FEATURES } from "./nav";
import { usePreview, usePreviewState, type PreviewState } from "./preview-state";

let wide = true;
let pathname: string | null = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
// The History page reads the retention from this server-only module (it needs the Workflow SDK, not under test here).
vi.mock("@/lib/check-retention", () => ({ retentionDays: () => 12 }));
// The firm database and the signed-in member, for the check page (fix round 1).
let foundation = false;
let signedIn: { userId: string; role: string; name: string; firmName: string } | null = null;
vi.mock("@/lib/member", () => ({
  foundationOn: () => foundation,
  currentMember: async () => signedIn,
  requireMember: async () => {
    if (!signedIn) throw new Error("NEXT_REDIRECT");
    return signedIn;
  },
}));
// A signed-out visitor's owner id, from their (signed) visitor cookie; null: no cookie yet.
let visitor: string | null = null;
vi.mock("@/lib/visitor", () => ({ currentVisitor: async () => visitor }));
// The check page over the local store, for visitors and stand-in members alike; the firm database path
// (F6: a member's checks behind `can_read_run`) is covered by lib/checks-firm-routes.test.ts.
vi.mock("@/lib/check-store", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/check-store")>();
  return { ...actual, checkStoreFor: async (env: Record<string, string | undefined>) => actual.checkStoreFromEnv(env) };
});
const listeners = new Set<() => void>();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("min-width: 1024px") ? wide : false;
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

beforeEach(() => {
  wide = true;
  pathname = "/";
  localStorage.clear();
  sessionStorage.clear();
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

// A2 N5: Recent lists the store's records (was this tab's RecentCheck list).
const record = (id: string, extra: Partial<CheckRecord> = {}): CheckRecord => ({
  id,
  documentName: "Pasted text",
  pasted: true,
  mode: "quick",
  state: "finished",
  startedAt: "2026-12-06T10:00:00.000Z",
  finishedAt: "2026-12-06T10:01:00.000Z",
  counts: null,
  summary: null,
  ...extra,
});
const recent: CheckRecord[] = [record("run_1")];

let preview: PreviewState;

/** A control inside the chat that opens the preview, as U5's citation chips will. */
function OpenSources() {
  const p = usePreview();
  return (
    <button type="button" onClick={() => p.show("sources", { user: true })}>
      Open source
    </button>
  );
}

function Harness({
  checks = recent,
  children,
  announcement,
}: {
  checks?: CheckRecord[];
  children?: ReactNode;
  announcement?: string;
}) {
  const state = usePreviewState();
  useEffect(() => {
    preview = state;
  });
  return (
    <AppFrame
      preview={state}
      title="New check"
      sidebar={{ recent: checks, onNewCheck: () => {} }}
      previewContent={{}}
      announcement={announcement}
    >
      <ChatColumn composer={<textarea aria-label="Brief to check" />} empty={false}>
        <OpenSources />
        {children}
      </ChatColumn>
    </AppFrame>
  );
}

function mount(ui: ReactNode = <Harness />) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  return host;
}

const click = (el: Element) =>
  act(() => {
    (el as HTMLElement).focus();
    (el as HTMLElement).click();
  });
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button")].find(
    (b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name,
  );

describe("AppFrame at 1024px and wider", () => {
  it("renders the three regions as nav, main and complementary landmarks", () => {
    mount();
    act(() => preview.show("document", { user: true }));
    expect(document.querySelectorAll("nav")).toHaveLength(1);
    expect(document.querySelectorAll("main")).toHaveLength(1);
    const panel = document.querySelector("aside");
    expect(panel?.getAttribute("aria-label")).toBe("Preview");
    expect(panel?.closest("main")).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("has a skip link to the main content", () => {
    mount();
    const skip = [...document.querySelectorAll("a")].find((a) => a.textContent === "Skip to content");
    expect(skip?.getAttribute("href")).toBe("#content");
    expect(document.querySelector("main")?.id).toBe("content");
  });

  it("returns focus to the control that opened the preview when it closes", () => {
    mount();
    const toggle = button("Show preview")!;
    click(toggle);
    expect(document.querySelector("aside")).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    click(button("Close preview")!);
    expect(document.querySelector("aside")).toBeNull();
    expect(document.activeElement).toBe(toggle);

    const opener = button("Open source")!;
    click(opener);
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Sources");
    click(button("Close preview")!);
    expect(document.activeElement).toBe(opener);
  });

  it("does not move focus when the preview opens on its own", () => {
    mount();
    const field = document.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => field.focus());
    act(() => preview.show("steps"));
    expect(document.querySelector("aside")).not.toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("shows each tab's empty state", () => {
    mount();
    act(() => preview.show("document"));
    expect(document.body.textContent).toContain("The brief you check appears here.");
    act(() => preview.setTab("sources"));
    expect(document.body.textContent).toContain("Pick a citation to see the passage Spector compared.");
    act(() => preview.setTab("steps"));
    expect(document.body.textContent).toContain("Steps appear here while a check runs.");
  });

  it("has a resize handle for the preview", () => {
    mount();
    act(() => preview.show("document"));
    const handle = document.querySelector('[role="separator"]');
    expect(handle?.getAttribute("aria-label")).toBe("Resize preview");
    expect(handle?.getAttribute("aria-controls")).toBe(document.querySelector("aside")?.id);
  });
});

describe("AppFrame header", () => {
  function Plain({ hideTitle = false }: { hideTitle?: boolean }) {
    const state = usePreviewState();
    return (
      <AppFrame preview={state} title="New check" hideTitle={hideTitle}>
        <div />
      </AppFrame>
    );
  }

  it("has no rule under it", () => {
    mount(<Plain />);
    expect(document.querySelector("main > header")!.className).not.toContain("border");
  });

  it("shows the title on an inner page", () => {
    mount(<Plain />);
    const h1 = document.querySelector("h1")!;
    expect(h1.textContent).toBe("New check");
    expect(h1.className).not.toContain("sr-only");
  });

  it("shows no title text on the first screen, keeping the h1 for screen readers", () => {
    mount(<Plain hideTitle />);
    const h1 = document.querySelector("h1")!;
    expect(h1.textContent).toBe("New check");
    expect(h1.className).toContain("sr-only");
  });

  it("has no panel button on a page with no panel", () => {
    mount(<Plain />);
    expect(button("Show preview")).toBeUndefined();
    expect(button("Hide preview")).toBeUndefined();
    expect(document.querySelector("aside")).toBeNull();
  });
});

describe("AppFrame below 1024px", () => {
  it("shows the preview as a dialog with a labelled close button", async () => {
    wide = false;
    mount();
    const toggle = button("Show preview")!;
    click(toggle);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const titleId = dialog.getAttribute("aria-labelledby")!;
    expect(document.getElementById(titleId)?.textContent).toBe("Preview");
    const close = [...dialog.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Close preview");
    expect(close).toBeDefined();
    expect(document.querySelector("aside")).toBeNull();
    click(close!);
    // Radix restores focus a tick after the dialog unmounts.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("does not open the preview sheet on its own", () => {
    wide = false;
    mount();
    act(() => preview.show("steps"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("opens the sidebar as a drawer from the menu button", () => {
    wide = false;
    mount();
    click(button("Open menu")!);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector("nav")).not.toBeNull();
    expect([...dialog.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === "Close menu")).toBe(true);
  });
});

describe("Sidebar", () => {
  const items = (nav: Element) =>
    [...nav.querySelectorAll("a, button, [role='link'], [role='menuitem']")]
      .map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "")
      .filter(Boolean);

  // Replaces U3's "lists only the mark, New check and Recent": the owner asked for the placements (A2 N4).
  it("lists the mark, New check, the nav items and Recent, and no model names", () => {
    mount();
    const nav = document.querySelector("nav")!;
    expect(nav.textContent).toContain("Spector");
    expect(nav.textContent).toContain("Recent");
    const labels = items(nav);
    expect(labels).toContain("New check");
    const navLabels = navItems(NO_FEATURES).map((i) => i.label);
    // The section captions are buttons: they fold their section.
    const groupCaptions = ["Tools", "Firm", "Recent"];
    const allowed = (label: string) =>
      label === "New check" || label === "Collapse sidebar" || label.startsWith("Switch to ") || label.startsWith("Pasted text") || navLabels.includes(label) || groupCaptions.includes(label);
    expect(labels.filter((l) => !allowed(l))).toEqual([]);
    expect(nav.textContent).not.toMatch(/Lyxe|Fyse|Sylis|Anton/);
  });

  it("links each recent check to its address, marks the one on screen, and says its state on one line (mode and time in the tooltip)", () => {
    pathname = "/checks/run_2";
    mount(<Harness checks={[record("run_2", { documentName: "brief.pdf", pasted: false, mode: "thorough", state: "running" }), record("run_1")]} />);
    const rows = [...document.querySelectorAll("nav a")].filter((a) => a.getAttribute("href")?.startsWith("/checks/"));
    expect(rows.map((a) => a.getAttribute("href"))).toEqual(["/checks/run_2", "/checks/run_1"]);
    expect(rows.map((a) => a.getAttribute("aria-current"))).toEqual(["page", null]);
    expect(rows[0]!.textContent).toContain("brief.pdf");
    expect(rows.map((a) => a.querySelector("[data-testid=recent-state]")?.textContent)).toEqual(["Checking", "Finished"]);
    expect(rows[0]!.getAttribute("title")).toMatch(/Thorough · Checking · \S+/);
    expect(rows[1]!.getAttribute("title")).toMatch(/Quick · Finished · \S+/);
    // One line: the name and the state word side by side, a 32px row under a mouse.
    for (const row of rows) {
      expect(row.children).toHaveLength(2);
      expect(row.className).not.toContain("flex-col");
      expect(row.className).toContain("pointer-fine:min-h-8");
    }
  });

  it("says quietly when Recent couldn't load, never the empty state (fix round 1)", () => {
    function Failed() {
      const state = usePreviewState();
      return (
        <AppFrame preview={state} title="x" sidebar={{ recent: [], recentFailed: true }}>
          <div />
        </AppFrame>
      );
    }
    mount(<Failed />);
    const nav = document.querySelector("nav")!;
    expect(nav.textContent).toContain("Couldn't load your checks.");
    expect(nav.textContent).not.toContain("Checks you run appear here");
  });

  it("says where checks will appear when there are none", () => {
    mount(<Harness checks={[]} />);
    expect(document.querySelector("nav")!.textContent).toContain("Checks you run appear here");
  });

  it("collapses and remembers it", () => {
    mount();
    click(button("Collapse sidebar")!);
    expect(button("Expand sidebar")?.getAttribute("aria-expanded")).toBe("false");
    expect(localStorage.getItem("spector:sidebar")).toBe("collapsed");
    // Collapsed, New check stays reachable as a labelled icon link.
    expect([...document.querySelectorAll("nav a")].find((a) => a.getAttribute("aria-label") === "New check")?.getAttribute("href")).toBe("/");
  });
});

describe("First-run intro", () => {
  it("greets by local time beside the mark, with the one line, in the empty column", () => {
    expect([partOfDay(8), partOfDay(13), partOfDay(20)]).toEqual(["Good morning", "Good afternoon", "Good evening"]);
    mount(<ChatColumn composer={<textarea aria-label="Message Spector" />} empty intro={<FirstRunIntro />} />);
    const heading = document.querySelector("h2")!;
    expect(heading.className).toContain("font-serif");
    expect(heading.querySelector("img")?.getAttribute("alt")).toBe("");
    expect(heading.textContent).toBe(partOfDay(new Date().getHours()));
    expect(document.body.textContent).toContain("Paste a brief or add a file to check its citations.");
  });
});

describe("first paint", () => {
  function Static() {
    const state = usePreviewState();
    return (
      <AppFrame
        preview={state}
        title=""
        sidebar={{ recent, onNewCheck: () => {} }}
        previewContent={{}}
      >
        <ChatColumn composer={null} empty pending />
      </AppFrame>
    );
  }

  it("puts the menu button in the server HTML, hidden by CSS at wide widths", () => {
    const html = renderToString(<Static />);
    const host = document.createElement("div");
    host.innerHTML = html;
    const menu = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Open menu");
    expect(menu).toBeDefined();
    expect(menu!.className).toContain("lg:hidden");
  });

  it("draws the rail without a width transition until it has mounted", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<Static />);
    const rail = host.querySelector("[data-rail]")!;
    expect(rail).not.toBeNull();
    expect(rail.hasAttribute("data-mounted")).toBe(false);
    expect(rail.className).not.toContain("transition");

    mount(<Static />);
    const live = document.querySelector("[data-rail]")!;
    expect(live.hasAttribute("data-mounted")).toBe(true);
    expect(live.className).toContain("transition-[width]");
  });

  it("renders no first-run block and no recent list until the session has been read", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<Static />);
    expect(host.textContent).not.toContain("Paste a brief or add a file");
    expect(host.textContent).not.toContain("Checks you run appear here");
  });

  it("applies a stored collapsed sidebar before paint through a style keyed to the unmounted rail", async () => {
    const { SIDEBAR_BOOT_SCRIPT } = await import("./layout-constants");
    localStorage.setItem("spector:sidebar", "collapsed");
    new Function(SIDEBAR_BOOT_SCRIPT)();
    const style = [...document.head.querySelectorAll("style")].at(-1)!;
    expect(style.textContent).toContain("[data-rail]:not([data-mounted]){width:64px!important}");
    style.remove();
  });
});

describe("preview state", () => {
  it("keeps a sheet the person opened when a late automatic show arrives", () => {
    wide = false;
    mount();
    click(button("Show preview")!);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    act(() => preview.show("steps"));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(preview.openedByUser).toBe(true);
    // The person's tab is kept: an automatic show never switches away from what they are reading.
    expect(preview.tab).toBe("document");
  });

  it("switches tab automatically only when the preview is closed or already on that tab", () => {
    mount();
    act(() => preview.show("sources", { user: true }));
    act(() => preview.show("steps"));
    expect(preview.tab).toBe("sources");
    act(() => preview.close());
    act(() => preview.show("steps"));
    expect(preview.open).toBe(true);
    expect(preview.tab).toBe("steps");
  });

  it("clears the selected citation when the run on screen changes (start, Recent, New check)", () => {
    function Scoped({ scope }: { scope: string | null }) {
      const state = usePreviewState("document", scope);
      useEffect(() => {
        preview = state;
      });
      return null;
    }
    mount(<Scoped scope="run_1" />);
    act(() => preview.selectCitation("c2"));
    expect(preview.selectedCitationId).toBe("c2");
    act(() => root!.render(<Scoped scope="run_2" />));
    expect(preview.selectedCitationId).toBeNull();
    act(() => preview.selectCitation("c5"));
    act(() => root!.render(<Scoped scope={null} />));
    expect(preview.selectedCitationId).toBeNull();
  });

  it("doesn't bring back a citation selected in an earlier visit when a run is reopened", () => {
    function Scoped({ scope }: { scope: string | null }) {
      const state = usePreviewState("document", scope);
      useEffect(() => {
        preview = state;
      });
      return null;
    }
    mount(<Scoped scope="run_1" />);
    act(() => preview.selectCitation("c2"));
    act(() => root!.render(<Scoped scope="run_2" />));
    act(() => root!.render(<Scoped scope="run_1" />));
    expect(preview.selectedCitationId).toBeNull();
    act(() => preview.selectCitation("c3"));
    expect(preview.selectedCitationId).toBe("c3");
  });

  it("selects a citation for the Sources tab", () => {
    mount();
    expect(preview.selectedCitationId).toBeNull();
    act(() => {
      preview.selectCitation("c2");
      preview.show("sources", { user: true });
    });
    expect(preview.selectedCitationId).toBe("c2");
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Sources");
  });
});

describe("announcements", () => {
  it("says the run's phase once, in a polite live region", () => {
    mount(<Harness announcement="Check finished" />);
    const regions = [...document.querySelectorAll('[aria-live="polite"]')].filter((r) => r.textContent === "Check finished");
    expect(regions).toHaveLength(1);
  });
});

describe("a check's address", () => {
  const V1 = "visitor:11111111-1111-4111-8111-111111111111";
  const V2 = "visitor:22222222-2222-4222-8222-222222222222";
  async function storeWith() {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const env = { ...process.env, SPECTOR_DATA_DIR: mkdtempSync(join(tmpdir(), "spector-n5-")), SPECTOR_CHECKS_ENABLED: "true" };
    const { checkStoreFromEnv } = await import("@/lib/check-store");
    const base = { documentName: "a.pdf", pasted: false, mode: "quick" as const, startedAt: "2026-12-06T10:00:00.000Z" };
    const store = checkStoreFromEnv(env)!;
    await store.add({ ...base, id: "wrun_dana", ownerId: "u-dana" });
    await store.add({ ...base, id: "wrun_v1", ownerId: V1 });
    await store.add({ ...base, id: "wrun_v2", ownerId: V2 });
    await store.add({ ...base, id: "wrun_old", ownerId: null });
    return env;
  }
  const screen = async (id: string, env: Record<string, string | undefined>) => {
    const { CheckScreen } = await import("./check-screen");
    return CheckScreen({ params: Promise.resolve({ id }), env });
  };

  afterEach(() => {
    foundation = false;
    signedIn = null;
    visitor = null;
  });

  it("is not found for an id this computer's store doesn't have", async () => {
    const env = await storeWith();
    await expect(screen("wrun_unknown", env)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("with no visitor cookie yet, every id is not found, a real one and a missing one alike", async () => {
    const env = await storeWith();
    foundation = true;
    for (const id of ["wrun_dana", "wrun_v1", "wrun_old", "wrun_unknown"]) await expect(screen(id, env)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("shows a visitor their own check only; never another visitor's, a member's or an ownerless one", async () => {
    const env = await storeWith();
    foundation = true;
    visitor = V1;
    const el = (await screen("wrun_v1", env)) as { props: { member: unknown; children: { props: { initial: object } } } };
    expect(el.props.member).toBeNull();
    expect(JSON.stringify(el.props.children.props.initial)).not.toContain("visitor");
    for (const id of ["wrun_v2", "wrun_dana", "wrun_old"]) await expect(screen(id, env)).rejects.toThrow("NEXT_NOT_FOUND");
    visitor = V2;
    await expect(screen("wrun_v1", env)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("never shows a member a visitor's check, even with the visitor's cookie still there", async () => {
    const env = await storeWith();
    foundation = true;
    visitor = V1;
    signedIn = { userId: "u-dana", role: "owner", name: "Dana", firmName: "Marrow & Lisle LLP" };
    await expect(screen("wrun_v1", env)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("History opens for a visitor, with no member in the sidebar", async () => {
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    foundation = true;
    const { default: HistoryPage } = await import("@/app/(classic)/checks/page");
    const { WithMember, SignedIn } = await import("./signed-in");
    const page = HistoryPage() as { props: { children: { props: { children: { type: (p: unknown) => Promise<unknown>; props: unknown } } } } };
    const inner = page.props.children.props.children;
    const tree = (await inner.type(inner.props)) as { type: unknown };
    expect(tree.type).toBe(WithMember);
    expect(tree.type).not.toBe(SignedIn);
    // The server page reads the retention and passes the number down; the client never imports it.
    const screen = (tree as unknown as { props: { children: { props: { children: { props: { retentionDays: number } } } } } }).props.children.props.children;
    expect(screen.props.retentionDays).toBe(12);
    vi.unstubAllEnvs();
  });

  it("is not found for another member's check", async () => {
    const env = await storeWith();
    foundation = true;
    signedIn = { userId: "u-priya", role: "paralegal", name: "Priya", firmName: "Marrow & Lisle LLP" };
    await expect(screen("wrun_dana", env)).rejects.toThrow("NEXT_NOT_FOUND");
    signedIn = { userId: "u-dana", role: "owner", name: "Dana", firmName: "Marrow & Lisle LLP" };
    const el = (await screen("wrun_dana", env)) as { props: { children: { props: { initial: object } } } };
    // The page prop never carries the owner.
    expect(JSON.stringify(el.props.children.props.initial)).not.toContain("ownerId");
  });
});
