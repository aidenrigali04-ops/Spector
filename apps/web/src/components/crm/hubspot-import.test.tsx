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
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/integrations/hubspot-actions", () => ({ readFromHubspot: read }));
const updates = vi.hoisted(() => ({ readHubspotUpdates: vi.fn(async () => ({ on: false, stopped: null, checkedAt: null, changed: 0, waiting: null, differing: null })), keepHubspotUpdated: vi.fn(), lookAtHubspot: vi.fn() }));
vi.mock("@/lib/integrations/updates-actions", () => updates);
vi.mock("@/app/(paper)/(app)/clients/import-actions", () => ({ undoImport }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));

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
  here: { companies: 0, contacts: 0 },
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
    return new Response(JSON.stringify({ result: { parts, atOnce: 240, saved: !body.dry } }), { status: 200 });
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
    expect(container.querySelector('a[href="/clients"]')?.textContent).toBe("See clients");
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

  it("goes to People when only people came in", async () => {
    show();
    await press(container.querySelectorAll<HTMLElement>('[role="checkbox"]')[0]!);
    await press(button("Check 1 contact"));
    await press(button("Bring in 1 person"));
    expect(container.querySelector('a[href="/clients/people"]')?.textContent).toBe("See people");
    expect(text()).not.toContain("See clients");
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

  describe("when there are more than come in at once", () => {
    /** One company in each go, with the contacts at it, as the server takes them. `asks` is a company with a name to ask about. */
    const NAMES = ["Harbor", "Quay", "Pier", "Dock"];
    let asks: string | null;
    let fails: string | null;
    let runs: number;
    let held: null | Promise<void>;
    /** Which request's answer doesn't come, and why: something on the way gave up waiting, or the connection dropped. */
    let lost: null | { at: number; how: "timed out" | "dropped" };
    beforeEach(() => {
      [asks, fails, runs, held, lost] = [null, null, 0, null, null];
      read.mockReset().mockImplementation(async ({ kind }: { kind: string }) => ({
        ok: true,
        next: null,
        records: NAMES.map((name, i) => (kind === "companies" ? { id: `7${i}`, values: { name, lifecyclestage: "customer" } } : { id: `${i}`, values: { firstname: `${name}-er`, lifecyclestage: "customer", associatedcompanyid: `7${i}` } })),
      }));
      vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as HubspotImportRequest;
        sent.push(body);
        if (!body.dry) await held;
        if (sent.length - 1 === lost?.at) {
          if (lost.how === "dropped") throw new TypeError("Failed to fetch");
          return new Response("<html>An error occurred with your deployment</html>", { status: 504 });
        }
        const [companies, contacts] = ["companies", "contacts"].map((from) => body.parts.find((p) => p.from === from));
        const now = companies?.ids[0];
        if (fails && now === fails) return new Response(JSON.stringify({ message: "The import didn't run. Try again." }), { status: 500 });
        const asked = now === asks && (body.dry || body.onward);
        const parts = [
          ...(companies ? [part("companies", { counts: { created: 1, updated: 0, skipped: 0, refused: 0 }, waiting: companies.rows.slice(1).map((r) => r.n), adverse: asked ? [{ n: companies.rows[0]!.n, matter: "Whitaker v. Cole" }] : [], properties: [] })] : []),
          ...(contacts ? [part("contacts", { waiting: contacts.rows.flatMap((r, i) => (companies && contacts.companies![i] !== now ? [r.n] : [])) })] : []),
        ];
        const saved = !body.dry && !asked;
        return new Response(JSON.stringify({ result: { atOnce: 1, saved, parts: parts.map((p) => ({ ...p, run: saved ? `run-${runs++}` : null })) } }), { status: 200 });
      }));
    });
    const FOUR: HubspotSetup = { ...SETUP, looks: { companies: { ...SETUP.looks.companies, total: 4, stages: [{ ...stages[0]!, count: 4 }] }, contacts: { ...SETUP.looks.contacts, total: 4, stages: [{ ...stages[0]!, count: 4 }] } } };
    const start = async () => {
      show(FOUR);
      await press(button("Check 4 companies and 4 contacts"));
    };
    const settle = async () => {
      for (let i = 0; i < 20; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
    };

    it("brings them all in, go by go, from one press, reading HubSpot once", async () => {
      await start();
      expect(text()).toContain("Up to 1 new clients at a time");
      expect(text()).toContain("The rest come in after them without another press: 3 companies and 3 contacts.");
      await press(button("Bring them all in"));
      await settle();
      expect(sent.map((b) => [b.dry, b.onward ?? false, b.parts.map((p) => p.ids)])).toEqual([
        [true, false, [["70", "71", "72", "73"], ["0", "1", "2", "3"]]],
        [false, false, [["70"], ["0"]]],
        [false, true, [["71", "72", "73"], ["1", "2", "3"]]],
        [false, true, [["72", "73"], ["2", "3"]]],
        [false, true, [["73"], ["3"]]],
      ]);
      expect(text()).toContain("Brought in 4 clients and 4 people from HubSpot");
      expect(text()).toContain("Import history keeps all 8 lists, and can undo them later too.");
      expect(button("Bring in the rest")).toBeUndefined();
      expect(read).toHaveBeenCalledTimes(2);

      // The last ones first, and people before the clients they're at. One that fails is where the next press goes on.
      undoImport.mockImplementation(async (run: string) => (run === "run-4" && undoImport.mock.calls.length < 5 ? { ok: false, message: "The import wasn't undone. Try again." } : { ok: true, undone: { deleted: 1, kept: [], reverted: 0, unchanged: 0 } }));
      await press(button("Undo"));
      await settle();
      expect(text()).toContain("The import wasn't undone. Try again. 3 of 8 records are taken back so far. Undo goes on with the rest.");
      let answer = () => {};
      undoImport.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve({ ok: true, undone: { deleted: 1, kept: [], reverted: 0, unchanged: 0 } }))));
      await press(button("Undo"));
      expect(text()).toContain("Taking them back: 3 of 8. Keep this page open until it's done.");
      answer();
      await settle();
      expect(undoImport.mock.calls.map(([run]) => run)).toEqual(["run-7", "run-6", "run-5", "run-4", "run-4", "run-3", "run-2", "run-1", "run-0"]);
      expect(text()).toContain("8 records went to Recently deleted");
    });

    it("stops to ask about a name, then goes on with the answer", async () => {
      asks = "72";
      await start();
      await press(button("Bring them all in"));
      await settle();
      expect(text()).toContain("Spector stopped to ask");
      expect(text()).toContain("Pier is an adverse party in Whitaker v. Cole.");
      expect(text()).toContain("Once you've chosen, the rest come in too: 1 company and 1 contact.");
      await press(container.querySelector<HTMLElement>('[role="checkbox"]')!);
      await press(button("Bring these in and go on"));
      await settle();
      expect(sent.slice(-2).map((b) => [b.onward ?? false, b.parts.map((p) => p.ids)])).toEqual([[false, [["2"]]], [true, [["73"], ["3"]]]]);
      expect(text()).toContain("Brought in 3 clients and 4 people from HubSpot");
    });

    it("can be left at a question, and taken up again", async () => {
      asks = "71";
      await start();
      await press(button("Bring them all in"));
      await settle();
      await press(button("Stop here"));
      expect(text()).toContain("Brought in 1 client and 1 person from HubSpot");
      expect(text()).toContain("Still to come: 3 companies and 3 contacts.");
      await press(button("Bring in the rest"));
      await settle();
      expect(text()).toContain("Quay is an adverse party");
    });

    it.each(["timed out", "dropped"] as const)("says it can't tell when a go's answer %s, and where to look", async (how) => {
      const unsure = "it can't tell whether the last ones sent came in. Look in Import history in a few minutes. If they're there, undo them there, because Undo on this page doesn't cover them. You can also try again: nobody comes in twice.";
      await start();
      // The first go, after the check.
      lost = { at: 1, how };
      await press(button("Bring them all in"));
      await settle();
      expect(text()).toContain(unsure);
      expect(text()).not.toMatch(/weren't brought in|nothing was brought in/i);
      // Tried again, and then a later one, after some that did come in.
      lost = { at: 4, how };
      await press(button("Bring them all in"));
      await settle();
      expect(text()).toContain(unsure);
      expect(text()).toContain("Brought in 2 clients and 2 people from HubSpot");
      expect(text()).toContain("Still to come: 2 companies and 2 contacts.");
      await press(button("Bring in the rest"));
      await settle();
      expect(text()).not.toContain(unsure);
      expect(text()).toContain("Brought in 4 clients and 4 people from HubSpot");
    });

    it.each([["timed out", "The check didn't finish. Nothing was brought in. Try again."], ["dropped", "Spector couldn't be reached."]] as const)("knows nothing came in when it's the check whose answer %s", async (how, said) => {
      lost = { at: 0, how };
      await start();
      expect(text()).toContain(said);
      expect(text()).not.toContain("Import history");
    });

    it("takes a list for undone when the answer to its Undo was lost", async () => {
      await start();
      await press(button("Bring them all in"));
      await settle();
      const undone = { deleted: 1, kept: [], reverted: 0, unchanged: 0 };
      undoImport.mockReset().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ ok: false, message: "This import has already been undone.", undone }).mockResolvedValue({ ok: true, undone });
      await press(button("Undo"));
      await settle();
      expect(text()).toContain("Spector didn't hear back. Try again.");
      await press(button("Undo"));
      await settle();
      expect(undoImport.mock.calls.map(([run]) => run)).toEqual(["run-7", "run-7", "run-6", "run-5", "run-4", "run-3", "run-2", "run-1", "run-0"]);
      expect(text()).toContain("8 records went to Recently deleted");
    });

    it("stops when they say so, once those on their way are in, and says how far it is", async () => {
      await start();
      let go = () => {};
      held = new Promise((r) => (go = r));
      await press(button("Bring them all in"));
      expect(text()).toContain("Bringing them in: 0 of 8.");
      // The browser asks before the page is closed.
      const leaving = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leaving);
      expect(leaving.defaultPrevented).toBe(true);
      await press(button("Stop"));
      expect(button("Stopping after these").disabled).toBe(true);
      go();
      await settle();
      expect(sent).toHaveLength(2);
      expect(text()).toContain("Still to come: 3 companies and 3 contacts.");
      const after = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(after);
      expect(after.defaultPrevented).toBe(false);
      await press(button("Bring in the rest"));
      await settle();
      expect(text()).toContain("Brought in 4 clients and 4 people from HubSpot");
    });

    it("asks before a link takes them away, and stops after those on their way", async () => {
      const link = document.createElement("a");
      link.href = "/calendar?week=2";
      document.body.append(link);
      // As Next's own link does: it goes unless something before it stopped it.
      const went = vi.fn();
      link.addEventListener("click", (e) => {
        if (!e.defaultPrevented) went();
        e.preventDefault();
      });
      try {
        await start();
        let go = () => {};
        held = new Promise((r) => (go = r));
        await press(button("Bring them all in"));
        const said = () => document.querySelector('[role="dialog"]')?.textContent ?? "";
        const answer = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent === name)!;
        await press(link);
        expect(said()).toContain("The ones on their way still come in. The rest wait until you open this page again.");
        await press(answer("Stay"));
        expect([said(), push.mock.calls.length]).toEqual(["", 0]);
        // One to a place on this page takes nobody away.
        link.href = "#main";
        await press(link);
        expect([said(), went.mock.calls.length]).toEqual(["", 1]);
        went.mockClear();
        link.href = "/calendar?week=2";
        await press(link);
        await press(answer("Leave"));
        expect(push.mock.calls).toEqual([["/calendar?week=2"]]);
        go();
        await settle();
        expect(sent).toHaveLength(2);
        // Still here when they come back.
        expect(text()).toContain("Still to come: 3 companies and 3 contacts.");
        expect(went).not.toHaveBeenCalled();
        await press(link);
        expect(went).toHaveBeenCalledTimes(1);
      } finally {
        link.remove();
      }
    });

    it("stops after those on their way when the page goes without asking", async () => {
      await start();
      let go = () => {};
      held = new Promise((r) => (go = r));
      await press(button("Bring them all in"));
      act(() => root.unmount());
      go();
      await settle();
      expect(sent).toHaveLength(2);
      root = createRoot(container);
    });

    it("says when the rest were read, though the page has been refreshed since", async () => {
      asks = "71";
      await start();
      await press(button("Bring them all in"));
      await settle();
      show({ ...FOUR, at: "2026-12-29T13:00:00+00:00" });
      await press(button("Stop here"));
      asks = null;
      await press(button("Bring in the rest"));
      await settle();
      expect(new Set(sent.map((b) => b.readFrom))).toEqual(new Set([SETUP.at]));
    });

    it("says how many are in already when they come back to it", () => {
      show({ ...FOUR, here: { companies: 3, contacts: 0 } });
      expect(text()).toContain("Companies 43 already in Spector");
      expect(text().match(/\d already in Spector/g)).toHaveLength(1);
    });

    it("keeps what's in when one go fails, and goes on from there", async () => {
      fails = "72";
      await start();
      await press(button("Bring them all in"));
      await settle();
      expect(text()).toContain("The import didn't run. Try again.");
      expect(text()).toContain("Brought in 2 clients and 2 people from HubSpot");
      fails = null;
      await press(button("Bring in the rest"));
      await settle();
      expect(text()).not.toContain("The import didn't run.");
      expect(text()).toContain("Brought in 4 clients and 4 people from HubSpot");
    });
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
