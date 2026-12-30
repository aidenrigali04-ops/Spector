// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ImportRun, ImportRunRow } from "@/server/crm/imports";

/*
 * A run in Import history (Task 32): its rows by outcome, each naming its record or reason; the rows not imported
 * downloaded as a CSV with the file's own columns; and Undo import. The server is tested in clients/imports.test.ts.
 */

const undoImport = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/import-actions", () => ({ undoImport, loadImportSetup: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {}, replace: () => {} }) }));
vi.mock("../shell/top-bar-crumbs", () => ({ TopBarCrumbs: () => null }));
vi.mock("./list-memory", () => ({ useClientListHref: () => "/clients" }));

const { ImportRunView } = await import("./import-history");

const RUN: ImportRun = {
  id: "00000000-0000-4000-8000-0000000000f1",
  object: "client",
  fileName: "clients.csv",
  hubspot: false,
  onMatch: "skip",
  headers: ["Company", "Email"],
  rowCount: 3,
  counts: { created: 1, updated: 0, skipped: 1, refused: 1 },
  createdAt: "2026-12-13T15:00:00.000Z",
  createdBy: "Dana Okafor",
  createdById: "00000000-0000-4000-8000-0000000000a1",
  undoneAt: null,
  undoneBy: null,
  undo: null,
};
const ROWS: ImportRunRow[] = [
  { n: 2, outcome: "created", recordId: "00000000-0000-4000-8000-0000000000c2", recordName: "Acme Supply", reason: null, column: null, detail: null, cells: null },
  {
    n: 3,
    outcome: "skipped",
    recordId: "00000000-0000-4000-8000-0000000000c1",
    recordName: "Bellhaven Marine Supply Inc.",
    reason: "duplicate",
    column: null,
    detail: null,
    cells: ["Bellhaven Marine Supply Inc.", ""],
  },
  { n: 4, outcome: "refused", recordId: null, recordName: null, reason: "invalid", column: "Email", detail: "Enter an email address like name@example.com.", cells: ["Cobalt, Labs", "nope"] },
];

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function show(run: ImportRun = RUN, rows = ROWS) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<ImportRunView run={run} rows={rows} now="2026-12-13T18:00:00.000Z" timeZone="America/New_York" />));
}
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll("button, a")].find((b) => b.textContent?.trim() === name) as HTMLElement | undefined;

describe("a run in Import history", () => {
  it("lists its rows, each naming its record or why it wasn't imported", () => {
    show();
    expect(text()).toContain("Imported by Dana Okafor on Dec 13");
    const rows = [...document.querySelectorAll("[data-row]")].map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/^Row 2.*Created.*Acme Supply/),
      expect.stringMatching(/^Row 3.*Skipped.*Already in Spector.*Bellhaven Marine Supply Inc\./),
      expect.stringMatching(/^Row 4.*Refused.*Email: Enter an email address like name@example\.com\./),
    ]);
    expect(document.querySelector('a[href="/clients/00000000-0000-4000-8000-0000000000c2"]')?.textContent).toBe("Acme Supply");
  });

  it("speaks of records, not rows, when they came from HubSpot", () => {
    const twice: ImportRunRow = { ...ROWS[1]!, reason: "duplicate_in_file", detail: "Repeats row 2", recordId: null, recordName: null };
    show({ ...RUN, hubspot: true, fileName: "HubSpot companies" }, [ROWS[0]!, twice, ROWS[2]!]);
    expect(text()).toContain("3 records. 1 created");
    expect(text()).toContain("Any client already in Spector was left as it was.");
    expect(text()).toContain("HubSpot has them twice");
    expect(button("Download those not imported")).toBeDefined();
    expect(text()).not.toMatch(/\brows?\b/i);
  });

  it("downloads the rows not imported with the file's own columns, to fix and import again", async () => {
    let saved: Blob | null = null;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => ((saved = b), "blob:rows"), revokeObjectURL: () => {} }));
    show();
    await act(async () => button("Download rows not imported")!.click());
    // With a byte-order mark first, so Excel reads it as UTF-8, as Export view's CSV is.
    expect((await saved!.text()).replace(/^\uFEFF/, "")).toBe('Company,Email\r\nBellhaven Marine Supply Inc.,\r\n"Cobalt, Labs",nope\r\n');
  });

  it("is undone once, saying what Undo did", async () => {
    undoImport.mockResolvedValue({ ok: true, undone: { deleted: 1, kept: [], reverted: 0, unchanged: 0 } });
    show();
    await act(async () => button("Undo import")!.click());
    expect(text()).toContain("The client this import created goes to Recently deleted");
    await act(async () => [...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent === "Undo import")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(undoImport).toHaveBeenCalledWith(RUN.id);
    expect(text()).toContain("Undid the import: 1 client went to Recently deleted.");
    expect(refresh).toHaveBeenCalled();
  });

  it("offers no Undo once a run is undone, and says who undid it", () => {
    show({ ...RUN, undoneAt: "2026-12-13T16:00:00.000Z", undoneBy: "Sam Reyes", undo: { deleted: 1, kept: [], reverted: 0, unchanged: 0 } });
    expect(button("Undo import")).toBeUndefined();
    expect(text()).toContain("Undone by Sam Reyes on Dec 13");
  });
});
