// @vitest-environment jsdom
import { doc, para, type DocJSON } from "@spector/core/docs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import type { VersionView } from "./versions-data";

/*
 * Version history over a list of its own: what Show changes compares, to the end of a long agreement, and which version
 * the keyboard reaches. Text kept in the browser is compared and copied whole too.
 */

vi.mock("@/app/(paper)/(app)/docs/actions", () => ({ copyDocument: vi.fn(), removeDocument: vi.fn() }));
const { KeptConflictDialog } = await import("./kept-conflict");
const { VersionHistory } = await import("./version-history");

/** Past where a document's searched text stops (200,000 characters). */
const LONG = Array.from({ length: 2_100 }, (_, i) => para(`${i} ${"The parties agree. ".repeat(6)}`));
const BEFORE = doc(...LONG, para("The fee is $5,000."));
const AFTER = doc(...LONG, para("The fee is $50,000."));

const version = (id: string, name: string | null, savedAt: string) =>
  ({ id, name, savedAt, savedBy: "Dana Okafor" }) as unknown as VersionView;
const VERSIONS = [
  version("v3", null, "2026-12-28T15:00:00Z"),
  version("v2", null, "2026-12-28T14:00:00Z"),
  version("v1", "Sent to client", "2026-12-28T13:00:00Z"),
];
const TEXTS: Record<string, DocJSON> = { v3: AFTER, v2: BEFORE, v1: BEFORE };

let root: Root | undefined;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string) => {
    const id = /versions\/(\w+)$/.exec(url)?.[1];
    if (!id) return Response.json({ versions: VERSIONS });
    return Response.json({ version: { ...VERSIONS.find((v) => v.id === id)!, content: TEXTS[id] } });
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function show(children: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<TooltipProvider>{children}</TooltipProvider>));
}
const history = () =>
  show(
    <VersionHistory
      open
      docId="d1"
      timeZone="America/New_York"
      textWidth={6.5}
      restoreBlocked={null}
      prepare={async () => undefined}
      onRestore={async () => true}
      onClose={() => undefined}
      notify={() => undefined}
    />,
  );
const row = (id: string) => document.querySelector<HTMLButtonElement>(`[data-version="${id}"]`);
const compare = () => document.querySelector<HTMLButtonElement>("[role='combobox'][aria-label='Show changes']")!;
async function compareWith(label: string) {
  await act(async () => compare().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((o) => o.textContent === label)!;
  await act(async () => {
    option.focus();
    option.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

describe("version history", () => {
  it("shows a change at the end of a long agreement", async () => {
    await history();
    await vi.waitFor(() => expect(row("v3")).not.toBeNull());
    await compareWith("With the version before");
    await vi.waitFor(() => expect(document.querySelector("[data-version-changes]")).not.toBeNull());
    expect(document.querySelector("[data-version-changes] del")?.textContent).toBe("$5,000.");
    expect(document.querySelector("[data-version-changes] ins")?.textContent).toBe("$50,000.");
  });

  it("keeps the list in reach of Tab when the filter leaves out the version on show", async () => {
    await history();
    await vi.waitFor(() => expect(row("v2")).not.toBeNull());
    await act(async () => row("v2")!.click());
    expect(row("v2")!.tabIndex).toBe(0);
    await act(async () => document.querySelector<HTMLElement>("[role='checkbox']")!.click());
    expect(row("v2")).toBeNull();
    expect(row("v3")!.tabIndex).toBe(0);
    expect(row("v1")!.tabIndex).toBe(-1);
  });

  it("says Off when the version it compared with is the one on show", async () => {
    await history();
    await vi.waitFor(() => expect(row("v1")).not.toBeNull());
    await compareWith("With Sent to client");
    expect(compare().textContent).toContain("With Sent to client");
    await act(async () => row("v1")!.click());
    expect(compare().textContent).toContain("Off");
  });
});

describe("text this browser kept", () => {
  it("is compared and copied to its end", async () => {
    const onCopy = vi.fn(async () => undefined);
    await show(
      <KeptConflictDialog
        open
        onOpenChange={() => undefined}
        kept={{ revision: 1, content: AFTER, at: Date.UTC(2026, 11, 28, 15) }}
        current={BEFORE}
        timeZone="America/New_York"
        onCopy={onCopy}
        onSaveApart={async () => undefined}
        onDiscard={async () => undefined}
      />,
    );
    const copy = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Copy text"))!;
    await act(async () => copy.click());
    expect(onCopy).toHaveBeenCalledWith(expect.stringMatching(/The fee is \$50,000\.$/));
  });
});
