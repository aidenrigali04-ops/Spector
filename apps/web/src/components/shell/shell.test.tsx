// @vitest-environment jsdom
import { act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RecentCheck } from "@/lib/check-session";
import { AppFrame } from "./app-frame";
import { ChatColumn } from "./chat-column";
import { FirstRunIntro, partOfDay } from "./first-run";
import { usePreview, usePreviewState, type PreviewState } from "./preview-state";

let wide = true;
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
  localStorage.clear();
  sessionStorage.clear();
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

const recent: RecentCheck[] = [
  { id: "run_1", name: "Pasted text", size: "2 KB", pasted: true, mode: "quick", startedAt: "2026-12-06T10:00:00.000Z" },
];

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

function Harness({ checks = recent, children }: { checks?: RecentCheck[]; children?: ReactNode }) {
  const state = usePreviewState();
  useEffect(() => {
    preview = state;
  });
  return (
    <AppFrame
      preview={state}
      title="New check"
      sidebar={{ recent: checks, activeId: null, onNewCheck: () => {}, onOpenRecent: () => {} }}
      previewContent={{}}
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

  it("lists only the mark, New check and Recent", () => {
    mount();
    const nav = document.querySelector("nav")!;
    expect(nav.textContent).toContain("Spector");
    expect(nav.textContent).toContain("Recent");
    const labels = items(nav);
    expect(labels).toContain("New check");
    const allowed = (label: string) => label === "New check" || label === "Collapse sidebar" || label.startsWith("Pasted text");
    expect(labels.filter((l) => !allowed(l))).toEqual([]);
    expect(nav.textContent).not.toMatch(/Clients|Matters|Docs|Calendar|Settings|Lyxe|Fyse|Sylis|Anton/);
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
    // Collapsed, New check stays reachable as a labelled icon button.
    expect(button("New check")).toBeDefined();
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
