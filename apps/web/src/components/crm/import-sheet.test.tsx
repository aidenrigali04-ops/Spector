// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * The Import sheet (Task 32): Upload, Map columns, Review (the dry run) and Done, against a stubbed route. The
 * server and the database are tested in clients/imports.test.ts.
 */

const loadImportSetup = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/import-actions", () => ({ loadImportSetup, undoImport: vi.fn() }));
const hubspotForImport = vi.hoisted(() => vi.fn(async (): Promise<{ waiting: string | null } | null> => null));
vi.mock("@/lib/integrations/hubspot-actions", () => ({ hubspotForImport }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {}, replace: () => {} }) }));

const { ImportButton } = await import("./import-sheet");

const TIER = {
  id: "def-tier",
  object: "client",
  key: "tier",
  label: "Tier",
  type: "choice",
  options: [
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
  ],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
};

const sent: { dry: boolean; onMatch: string; mapping: Record<string, string | null> }[] = [];
const answer = (dry: boolean) => ({
  result: {
    run: dry ? null : "00000000-0000-4000-8000-0000000000f1",
    counts: { created: 1, updated: 0, skipped: 1, refused: 1 },
    rows: [
      { n: 2, outcome: "created", record_id: null, record_name: null, reason: null, column: null, detail: null, changes: null },
      { n: 3, outcome: "refused", record_id: null, record_name: null, reason: "invalid", column: "Tier", detail: "Choose Gold or Silver.", changes: null },
      {
        n: 4,
        outcome: "skipped",
        record_id: "00000000-0000-4000-8000-0000000000c1",
        record_name: "Bellhaven Marine Supply Inc.",
        reason: "duplicate",
        column: null,
        detail: null,
        changes: null,
      },
    ],
  },
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  sent.length = 0;
  loadImportSetup.mockResolvedValue({ ok: true, defs: [TIER], remembered: null });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      sent.push(body);
      return new Response(JSON.stringify(answer(body.dry)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const text = () => document.body.textContent ?? "";
const button = (name: string | RegExp) =>
  [...document.querySelectorAll("button, a")].find((b) => (typeof name === "string" ? b.textContent?.trim() === name : name.test(b.textContent ?? ""))) as HTMLElement | undefined;
const settle = async () => {
  for (let i = 0; i < 10; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

async function choose(csv: string, name = "clients.csv") {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([csv], name, { type: "text/csv" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

describe("the Import sheet", () => {
  it("offers HubSpot to someone who has connected it, with what's new there, and never mentions it otherwise", async () => {
    for (const hubspot of [null, { waiting: null }, { waiting: "2 companies and 5 contacts" }]) {
      const connected = hubspot !== null;
      hubspotForImport.mockResolvedValueOnce(hubspot);
      container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      act(() =>
        root.render(
          <TooltipProvider>
            <ImportButton object="client" />
          </TooltipProvider>,
        ),
      );
      await act(async () => button("Import")!.click());
      await settle();
      expect(text().includes("HubSpot")).toBe(connected);
      expect(document.querySelector('a[href="/clients/imports/hubspot"]') !== null).toBe(connected);
      expect(text().includes("New there since last time: 2 companies and 5 contacts.")).toBe(Boolean(hubspot?.waiting));
      if (!hubspot?.waiting) {
        act(() => root.unmount());
        container.remove();
      }
    }
  });

  it("goes from Upload to Map columns, Review and Done, naming a refused cell's column", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <TooltipProvider>
          <ImportButton object="client" />
        </TooltipProvider>,
      ),
    );
    await act(async () => button("Import")!.click());
    await settle();
    expect(text()).toContain("CSV or Excel (.xlsx), up to 10,000 rows and 5 MB");

    await choose("Company,Tier,Notes\nAcme Supply,Gold,first\nBirch Co,Platinum,\nBellhaven Marine Supply Inc.,,\n");
    // Map columns: each column with its first values and its guess.
    expect(text()).toContain("Map columns");
    expect(text()).toContain("Acme Supply, Birch Co, Bellhaven Marine Supply Inc.");
    const mapped = [...document.querySelectorAll("[data-column]")].map((row) => [row.getAttribute("data-column"), row.querySelector("[role=combobox]")?.textContent]);
    expect(mapped).toEqual([
      ["Company", "Name"],
      ["Tier", "Tier"],
      ["Notes", "Don't import"],
    ]);

    await act(async () => button("Review")!.click());
    await settle();
    expect(sent.at(-1)).toMatchObject({ dry: true, onMatch: "skip", mapping: { Company: "name", Tier: "properties.tier", Notes: null } });
    expect(text()).toContain("1 will be created");
    expect(text()).toContain("1 skipped");
    expect(text()).toContain("1 refused");
    expect(text()).toContain("Row 3");
    expect(text()).toContain("Tier: Choose Gold or Silver.");
    expect(text()).toContain("Already in Spector: Bellhaven Marine Supply Inc.");

    await act(async () => button("Import 1 client")!.click());
    await settle();
    expect(sent.at(-1)).toMatchObject({ dry: false });
    expect(text()).toContain("Imported 1 client from clients.csv");
    expect(button("View in Import history")?.getAttribute("href")).toBe("/clients/imports/00000000-0000-4000-8000-0000000000f1");
    expect(refresh).toHaveBeenCalled();
  });

  it("sends one run however often Import is pressed while it runs", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<ImportButton object="client" />));
    await act(async () => button("Import")!.click());
    await settle();
    await choose("Company\nAcme Supply\n");
    await act(async () => button("Review")!.click());
    await settle();

    // The route holds the run open, as a large file does.
    const reply = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (await held, reply(url, init))));
    const importButton = button("Import 1 client")!;
    await act(async () => importButton.click());
    await act(async () => importButton.click());
    release();
    await settle();
    expect(sent.filter((body) => !body.dry)).toHaveLength(1);
    expect(text()).toContain("Imported 1 client from clients.csv");
  });

  it("says what to do with a file it can't read, and stays on Upload", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<ImportButton object="client" />));
    await act(async () => button("Import")!.click());
    await settle();
    await choose("x", "clients.pdf");
    expect(document.querySelector("[role=alert]")?.textContent).toContain("Choose a CSV or an Excel (.xlsx) file.");
    expect(document.querySelector("[aria-current=step]")?.textContent).toContain("Upload");
  });

  it("lists its steps outside a paragraph, which can't hold a list", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<ImportButton object="client" />));
    await act(async () => button("Import")!.click());
    await settle();
    expect(document.querySelector("[aria-current=step]")?.closest("ol")).not.toBeNull();
    expect(document.querySelector("p ol")).toBeNull();
  });
});
