// @vitest-environment jsdom
import { act, useEffect, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckRecord } from "@/lib/check-record";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import { AppFrame } from "./app-frame";
import { ChatColumn } from "./chat-column";
import { FirstRunIntro, partOfDay } from "./first-run";
import { usePreview, usePreviewState, type PreviewState } from "./preview-state";
import { TOP_BAR_ACTIONS } from "./top-bar-crumbs";

let wide = true;
let pathname: string | null = "/dashboard";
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
  return {
    ...actual,
    checkStoreFor: async (env: Record<string, string | undefined>) => actual.checkStoreFromEnv(env),
  };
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
  pathname = "/dashboard";
  localStorage.clear();
  sessionStorage.clear();
  forgetPersistentStateForTests();
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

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
    <AppFrame preview={state} title="New check" previewContent={{}} announcement={announcement}>
      <ChatColumn composer={<textarea aria-label="Brief to check" />} empty={false}>
        <OpenSources />
        {children}
      </ChatColumn>
    </AppFrame>
  );
}

function mount(ui: ReactNode = <Harness />) {
  // The shell's top bar, where a page's tools (the preview toggle) are placed.
  const bar = document.createElement("div");
  bar.id = TOP_BAR_ACTIONS;
  document.body.append(bar);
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
  it("puts the preview beside the page's content as a complementary region, not a dialog", () => {
    mount();
    act(() => preview.show("document", { user: true }));
    const panel = document.querySelector("aside");
    expect(panel?.getAttribute("aria-label")).toBe("Preview");
    expect(panel?.closest("[data-frame-content]")).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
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
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe(
      "Sources",
    );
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
    expect(document.body.textContent).toContain(
      "Pick a citation to see the passage Spector compared.",
    );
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
    const close = [...dialog.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "Close preview",
    );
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
});

describe("First-run intro", () => {
  it("greets by local time beside the mark, with the one line, in the empty column", () => {
    expect([partOfDay(8), partOfDay(13), partOfDay(20)]).toEqual([
      "Good morning",
      "Good afternoon",
      "Good evening",
    ]);
    mount(
      <ChatColumn
        composer={<textarea aria-label="Message Spector" />}
        empty
        intro={<FirstRunIntro />}
      />,
    );
    const heading = document.querySelector("h2")!;
    expect(heading.className).toContain("font-serif");
    expect(heading.querySelector("[data-spector-mark]")?.getAttribute("aria-hidden")).toBe("true");
    expect(heading.textContent).toBe(partOfDay(new Date().getHours()));
    expect(document.body.textContent).toContain(
      "Paste a brief or add a file to check its citations.",
    );
  });
});

describe("the chat column's own scrolling", () => {
  it.each([true, false])("keeps screen-reader text inside the part that scrolls (empty: %s)", (empty) => {
    const host = mount(<ChatColumn composer={<textarea aria-label="Message Spector" />} empty={empty}><p>Q?</p></ChatColumn>);
    const scrolls = [...host.querySelectorAll<HTMLElement>("[class*='overflow-y-auto']")];
    expect(scrolls).toHaveLength(1);
    expect(scrolls[0]!.classList.contains("relative")).toBe(true);
  });
});

describe("first paint", () => {
  function Static() {
    const state = usePreviewState();
    return (
      <AppFrame preview={state} title="" previewContent={{}}>
        <ChatColumn composer={null} empty pending />
      </AppFrame>
    );
  }

  it("renders no first-run block and no recent list until the session has been read", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<Static />);
    expect(host.textContent).not.toContain("Paste a brief or add a file");
    expect(host.textContent).not.toContain("Checks you run appear here");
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
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe(
      "Sources",
    );
  });
});

describe("announcements", () => {
  it("says the run's phase once, in a polite live region", () => {
    mount(<Harness announcement="Check finished" />);
    const regions = [...document.querySelectorAll('[aria-live="polite"]')].filter(
      (r) => r.textContent === "Check finished",
    );
    expect(regions).toHaveLength(1);
  });
});

describe("a check's address", () => {
  const V1 = "visitor:11111111-1111-4111-8111-111111111111";
  const V2 = "visitor:22222222-2222-4222-8222-222222222222";
  // The check page and the store pull in the server side (workflow, checks, the store) on first import. That
  // cold load is setup, not the test: done once here, it no longer counts against the first test's 5 s on a
  // busy machine (it took over 5 s in a full parallel run, about 1 s alone; the tests themselves take ~10 ms).
  let checkStoreFromEnv: typeof import("@/lib/check-store").checkStoreFromEnv;
  let CheckScreen: typeof import("./check-screen").CheckScreen;
  beforeAll(async () => {
    ({ checkStoreFromEnv } = await import("@/lib/check-store"));
    ({ CheckScreen } = await import("./check-screen"));
  }, 60_000);
  async function storeWith() {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const env = {
      ...process.env,
      SPECTOR_DATA_DIR: mkdtempSync(join(tmpdir(), "spector-n5-")),
      SPECTOR_CHECKS_ENABLED: "true",
    };
    const base = {
      documentName: "a.pdf",
      pasted: false,
      mode: "quick" as const,
      startedAt: "2026-12-06T10:00:00.000Z",
    };
    const store = checkStoreFromEnv(env)!;
    await store.add({ ...base, id: "wrun_dana", ownerId: "u-dana" });
    await store.add({ ...base, id: "wrun_v1", ownerId: V1 });
    await store.add({ ...base, id: "wrun_v2", ownerId: V2 });
    await store.add({ ...base, id: "wrun_old", ownerId: null });
    return env;
  }
  const screen = async (id: string, env: Record<string, string | undefined>) =>
    CheckScreen({ params: Promise.resolve({ id }), env });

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
    for (const id of ["wrun_dana", "wrun_v1", "wrun_old", "wrun_unknown"])
      await expect(screen(id, env)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("shows a visitor their own check only; never another visitor's, a member's or an ownerless one", async () => {
    const env = await storeWith();
    foundation = true;
    visitor = V1;
    const el = (await screen("wrun_v1", env)) as {
      props: { member: unknown; children: { props: { initial: object } } };
    };
    expect(el.props.member).toBeNull();
    expect(JSON.stringify(el.props.children.props.initial)).not.toContain("visitor");
    for (const id of ["wrun_v2", "wrun_dana", "wrun_old"])
      await expect(screen(id, env)).rejects.toThrow("NEXT_NOT_FOUND");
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
    const { default: HistoryPage } = await import("@/app/(paper)/(app)/checks/page");
    const { WithMember, SignedIn } = await import("./signed-in");
    const page = HistoryPage() as {
      props: {
        children: {
          props: { children: { type: (p: unknown) => Promise<unknown>; props: unknown } };
        };
      };
    };
    const inner = page.props.children.props.children;
    const tree = (await inner.type(inner.props)) as { type: unknown };
    expect(tree.type).toBe(WithMember);
    expect(tree.type).not.toBe(SignedIn);
    // The server page reads the retention and passes the number down; the client never imports it.
    const screen = (
      tree as unknown as {
        props: { children: { props: { children: { props: { retentionDays: number } } } } };
      }
    ).props.children.props.children;
    expect(screen.props.retentionDays).toBe(12);
    vi.unstubAllEnvs();
  });

  it("is not found for another member's check", async () => {
    const env = await storeWith();
    foundation = true;
    signedIn = {
      userId: "u-priya",
      role: "paralegal",
      name: "Priya",
      firmName: "Marrow & Lisle LLP",
    };
    await expect(screen("wrun_dana", env)).rejects.toThrow("NEXT_NOT_FOUND");
    signedIn = { userId: "u-dana", role: "owner", name: "Dana", firmName: "Marrow & Lisle LLP" };
    const el = (await screen("wrun_dana", env)) as {
      props: { children: { props: { initial: object } } };
    };
    // The page prop never carries the owner.
    expect(JSON.stringify(el.props.children.props.initial)).not.toContain("ownerId");
  });
});

describe("AppFrame panel toggle remembers the choice", () => {
  it("stores open and closed, and a page with a panel opens it again when it was left open", () => {
    mount();
    click(button("Show preview")!);
    expect(localStorage.getItem("spector:preview-open")).toBe("open");
    act(() => root!.unmount());
    document.body.innerHTML = "";
    mount();
    expect(document.querySelector("aside")).not.toBeNull();
    click(button("Hide preview")!);
    expect(localStorage.getItem("spector:preview-open")).toBe("closed");
    expect(document.querySelector("aside")).toBeNull();
  });

  it("left closed, the panel doesn't open on its own, but a click on a citation still opens it", () => {
    localStorage.setItem("spector:preview-open", "closed");
    mount();
    act(() => preview.show("sources"));
    expect(document.querySelector("aside")).toBeNull();
    expect(button("Show preview")!.getAttribute("aria-expanded")).toBe("false");
    click(button("Open source")!);
    expect(document.querySelector("aside")).not.toBeNull();
  });

  it("closing with the panel's own close button counts as the choice too", () => {
    localStorage.setItem("spector:preview-open", "open");
    mount();
    click(button("Close preview")!);
    expect(localStorage.getItem("spector:preview-open")).toBe("closed");
  });

  it("a page without a panel shows no toggle", () => {
    function NoPanel() {
      const state = usePreviewState();
      return (
        <AppFrame preview={state} title="Plain">
          <p>Page</p>
        </AppFrame>
      );
    }
    mount(<NoPanel />);
    expect(button("Show preview")).toBeUndefined();
    expect(button("Hide preview")).toBeUndefined();
  });
});
