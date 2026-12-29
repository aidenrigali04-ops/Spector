// @vitest-environment jsdom
import type { HubspotProperty } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { HubspotImportRequest, HubspotPartResult } from "@/server/crm/hubspot-import";
import type { HubspotSetup } from "@/server/crm/hubspot-setup";

/* Bring in from HubSpot: choose, check, bring in, undo, against a stubbed HubSpot and route. The import itself is tested in clients/imports/hubspot.test.ts. */

const read = vi.hoisted(() => vi.fn());
const undoImport = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/integrations/hubspot-actions", () => ({ readFromHubspot: read }));
const updates = vi.hoisted(() => ({ readHubspotUpdates: vi.fn(async () => ({ on: false, stopped: null, checkedAt: null, changed: 0, waiting: null, differing: null })), keepHubspotUpdated: vi.fn(), lookAtHubspot: vi.fn() }));
vi.mock("@/lib/integrations/updates-actions", () => updates);
vi.mock("@/app/(paper)/(app)/clients/import-actions", () => ({ undoImport }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { HubspotImport } = await import("./hubspot-import");

const prop = (name: string, label: string, p: Partial<HubspotProperty> = {}): HubspotProperty => ({ name, label, type: "string", fieldType: "text", options: [], own: false, calculated: false, readOnly: false, money: false, ...p });
const stages = [{ value: "customer", label: "Customer", count: 2 }];
const SETUP: HubspotSetup = {
  at: "2026-12-29T12:00:00.123456+00:00",
  account: { id: "248", host: "app-eu1.hubspot.com" },
  looks: {
    companies: {
      total: 2,
      stages,
      properties: [prop("name", "Company name"), prop("fleet", "Fleet size", { type: "number", own: true }), prop("createdate", "Create Date", { type: "date", readOnly: true })],
      looked: [{ id: "71", values: { name: "Harbor", fleet: "4", createdate: "2024-03-01" } }],
    },
    contacts: { total: 1, stages: [{ ...stages[0]!, count: 1 }], properties: [prop("firstname", "First Name")], looked: [{ id: "1", values: { firstname: "Lena" } }] },
  },
  defs: { client: [], person: [] },
  remembered: { companies: null, contacts: null },
  canMake: true,
  timeZone: "America/New_York",
};
const part = (from: "companies" | "contacts", p: Partial<HubspotPartResult> = {}): HubspotPartResult => ({
  from,
  object: from === "companies" ? "client" : "person",
  run: null,
  counts: { created: from === "companies" ? 2 : 1, updated: 0, skipped: 0, refused: 0 },
  notes: [],
  waiting: [],
  namesakes: 0,
  adverse: [],
  differing: [],
  differingCount: 0,
  joined: from === "contacts" ? 1 : 0,
  properties: from === "companies" ? ["Fleet size"] : [],
  ...p,
});

let sent: HubspotImportRequest[] = [];
let answers: HubspotPartResult[] = [];
let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // As Chrome does now: scrolling answers with a promise.
  Element.prototype.scrollTo = (() => Promise.resolve()) as unknown as typeof Element.prototype.scrollTo;
});
beforeEach(() => {
  sent = [];
  answers = [part("companies"), part("contacts")];
  read.mockReset().mockImplementation(async ({ kind, after }: { kind: string; after: string | null }) =>
    kind === "contacts"
      ? { ok: true, records: [{ id: "1", values: { firstname: "Lena", lifecyclestage: "customer", associatedcompanyid: "71" } }], next: null }
      : after
        ? { ok: true, records: [{ id: "72", values: { name: "Quay", lifecyclestage: "customer" } }], next: null }
        : { ok: true, records: [{ id: "71", values: { name: "Harbor", fleet: "4", lifecyclestage: "customer" } }], next: "a" },
  );
  undoImport.mockReset().mockResolvedValue({ ok: true, undone: { deleted: 1, kept: [], reverted: 0, unchanged: 0 } });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as HubspotImportRequest;
    sent.push(body);
    const parts = answers.filter((a) => body.parts.some((p) => p.from === a.from)).map((a, i) => ({ ...a, run: body.dry ? null : `run-${i}` }));
    return new Response(JSON.stringify({ result: { parts, atOnce: 240 } }), { status: 200 });
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const text = () => container.textContent ?? "";
const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === name)!;
const show = (setup: HubspotSetup = SETUP) => act(() => root.render(<TooltipProvider><HubspotImport setup={setup} /></TooltipProvider>));
const press = async (b: HTMLElement) => {
  await act(async () => b.click());
  for (let i = 0; i < 10; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

describe("bringing in from HubSpot", () => {
  it("goes from the likely choices to the check, in, and back out, reading HubSpot once", async () => {
    show();
    expect(text()).toContain("Companies 2");
    expect([...container.querySelectorAll("[data-column]")].map((r) => r.getAttribute("data-column"))).toEqual(["Company name", "Fleet size", "First Name"]);
    expect(text()).toContain("Left out 1");

    await press(button("Check 2 companies and 1 contact"));
    expect(read.mock.calls.map(([a]) => [a.kind, a.after])).toEqual([["companies", null], ["companies", "a"], ["contacts", null]]);
    expect(sent[0]).toMatchObject({ account: { id: "248", host: "app-eu1.hubspot.com" }, dry: true, onMatch: "fill", parts: [{ from: "companies", ids: ["71", "72"], make: [{ header: "Fleet size", label: "Fleet size", type: "number" }] }, { from: "contacts", companies: ["71"] }] });
    expect(text()).toContain("2 new clients");
    expect(text()).toContain("1 new person");
    expect(text()).toContain("One new property");

    await press(button("Back"));
    await press(button("Check 2 companies and 1 contact"));
    expect(read).toHaveBeenCalledTimes(3);

    await press(button("Bring in 2 clients and 1 person"));
    expect(sent.at(-1)).toEqual({ ...sent[0], dry: false });
    expect(text()).toContain("Brought in 2 clients and 1 person from HubSpot");
    expect(text()).toContain("1 person is at their client.");
    expect(refresh).toHaveBeenCalled();
    expect(sent.at(-1)).toMatchObject({ readFrom: SETUP.at, parts: [{ sources: ["name", "fleet"], stages: { customer: "client" } }, { sources: ["firstname"] }] });
    // Offered, and off.
    expect(container.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("false");

    await press(button("Undo"));
    // People first, then the clients they were at.
    expect(undoImport.mock.calls).toEqual([["run-1"], ["run-0"]]);
    expect(text()).toContain("2 records went to Recently deleted");
    expect(container.querySelector('[role="switch"]')).toBeNull();
    expect(text()).toContain("The new property stays, empty.");
  });

  it("asks about a name on the other side of a matter, and leaves it out when told to", async () => {
    answers = [part("companies", { adverse: [{ n: 3, matter: "Whitaker v. Cole" }], counts: { created: 1, updated: 1, skipped: 0, refused: 0 }, differingCount: 1, differing: [{ n: 2, record: "Harbor", header: "Phone", spector: "555-0101", hubspot: "555-0102" }] }), part("contacts")];
    show();
    await press(button("Check 2 companies and 1 contact"));
    expect(text()).toContain("Quay is an adverse party in Whitaker v. Cole.");
    expect(text()).toContain("Phone: Spector has 555-0101, HubSpot has 555-0102");
    expect(button("Bring in 1 client and 1 person, fill in 1")).toBeTruthy();
    await press(container.querySelector<HTMLElement>('[role="checkbox"]')!);
    await press(button("Bring in 1 person, fill in 1"));
    expect(sent.at(-1)!.parts[0]).toMatchObject({ ids: ["71"], rows: [{ n: 2 }] });
  });

  it("says who a note is about, by name and never by row", async () => {
    answers = [part("companies", { counts: { created: 0, updated: 0, skipped: 1, refused: 1 }, notes: [
      { n: 2, outcome: "refused", reason: "invalid", column: "Fleet size", detail: "Enter a number, like 42 or 3.5.", record_name: null, namesake: false },
      { n: 3, outcome: "skipped", reason: "duplicate_in_file", column: null, detail: "Repeats row 2", record_name: null, namesake: false },
    ] }), part("contacts", { counts: { created: 0, updated: 0, skipped: 0, refused: 0 }, joined: 0 })];
    show();
    await press(button("Check 2 companies and 1 contact"));
    expect(text()).toContain("HarborFleet size: Enter a number, like 42 or 3.5.");
    await press([...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Skipped"))!);
    expect(text()).toContain("QuayHubSpot has them twice. They come in once, as Harbor");
    expect(text()).not.toMatch(/row \d/i);
    expect(button("Nothing to bring in").disabled).toBe(true);
  });

  it("lists apart those who share only a name with someone else", async () => {
    answers = [part("companies"), part("contacts", { counts: { created: 0, updated: 0, skipped: 1, refused: 0 }, namesakes: 1, notes: [
      { n: 2, outcome: "skipped", reason: "ambiguous", column: null, detail: "Matches a person by name, but not their email or phone", record_name: null, namesake: true },
    ] })];
    show();
    await press(button("Check 2 companies and 1 contact"));
    expect(text()).toContain("Someone else has this name 1");
    expect(text()).toContain("LenaSpector has someone of this name, with a different email or phone");
    // Said once: it isn't among the rest that were skipped.
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.startsWith("Skipped"))).toBe(false);
  });

  it("brings in the first of many, then the ones that waited, without reading HubSpot again", async () => {
    answers = [part("companies", { counts: { created: 1, updated: 0, skipped: 0, refused: 0 }, waiting: [3] }), part("contacts")];
    show();
    await press(button("Check 2 companies and 1 contact"));
    expect(text()).toContain("240 new clients at a time");
    expect(text()).toContain("1 client is left for the next go");
    await press(button("Bring in 1 client and 1 person"));
    expect(sent.at(-1)!.parts.map((p) => p.ids)).toEqual([["71"], ["1"]]);
    expect(text()).toContain("1 client is still to come.");
    answers = [part("companies", { counts: { created: 1, updated: 0, skipped: 0, refused: 0 } })];
    await press(button("Check the next ones"));
    expect(sent.at(-1)).toMatchObject({ dry: true, parts: [{ from: "companies", ids: ["72"] }] });
    expect(sent.at(-1)!.parts).toHaveLength(1);
    await press(button("Bring in 1 client"));
    expect(button("Check the next ones")).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("stops, with nothing sent, when HubSpot stops accepting the connection", async () => {
    read.mockResolvedValue({ ok: false, why: "expired" });
    show();
    await press(button("Check 2 companies and 1 contact"));
    expect(text()).toContain("HubSpot stopped accepting the connection.");
    expect(sent).toEqual([]);
    expect(button("Check 2 companies and 1 contact").disabled).toBe(false);
  });

  it("brings in one kind alone, and says what stops the check", async () => {
    show();
    await press(container.querySelectorAll<HTMLElement>('[role="checkbox"]')[1]!);
    expect(button("Check 2 companies")).toBeTruthy();
    const name = container.querySelector<HTMLInputElement>('[aria-label="Name in Spector for Fleet size"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(text()).toContain("Name the new property for “Fleet size”.");
    expect(button("Check 2 companies").disabled).toBe(true);
  });

  it("offers no new property to someone who can't add one", () => {
    show({ ...SETUP, canMake: false });
    expect(container.querySelector('[data-column="Fleet size"]')).toBeNull();
    act(() => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Left out"))!.click());
    const row = container.querySelector('[data-column="Fleet size"]')!;
    expect(row.textContent).toContain("Only an owner or admin can add a property");
    expect(row.querySelector<HTMLButtonElement>('[role="checkbox"]')!.disabled).toBe(true);
  });
});
