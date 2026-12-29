// @vitest-environment jsdom
import type { PastedField, PasteDraft } from "@spector/core";
import { act, createRef, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Smart fill in the three places it's offered (M1, Slice 6): Create client, Create person and Import, against a stubbed
 * route. What the route reads, and what's saved, is tested in server/crm/paste.test.ts.
 */

const createClient = vi.fn();
const addPerson = vi.fn();
const loadImportSetup = vi.fn();
const openRecord = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/actions", () => ({ createClient }));
vi.mock("@/app/(paper)/(app)/clients/connect-actions", () => ({ addPerson, linkPerson: vi.fn(), findPeople: async () => [] }));
vi.mock("@/app/(paper)/(app)/clients/intake-actions", () => ({ makeFormLink: vi.fn() }));
vi.mock("@/app/(paper)/(app)/clients/import-actions", () => ({ loadImportSetup }));
vi.mock("@/lib/integrations/hubspot-actions", () => ({ hubspotConnected: async () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn(), openRecord }) }));
vi.mock("../viewer", () => ({ useViewerOrNull: () => null }));

const { CreateClientButton, CreateClientProvider } = await import("./create-client-dialog");
const { AddPersonSheet } = await import("./add-person");
const { ImportButton } = await import("./import-sheet");

const LABELS: Record<string, [string, PastedField["type"]]> = { kind: ["Type", "choice"], name: ["Name", "text"], email: ["Email", "email"], phone: ["Phone", "phone"], address: ["Address", "text"], first_name: ["First name", "text"], last_name: ["Last name", "text"], title: ["Job title", "text"] };
const KINDS = [{ value: "organization", label: "Organization" }, { value: "person", label: "Person" }];
const f = (property: string, value: string, words = value, others?: string[]): PastedField => ({
  key: property, property, label: LABELS[property]![0], type: LABELS[property]![1], ...(property === "kind" ? { options: KINDS } : {}), was: null, value, words, from: 1,
  ...(others ? { others: others.map((v) => ({ value: v, words: v, from: 1 })) } : {}),
});
const NORTHLAKE = [f("kind", "organization", "Inc."), f("name", "Northlake Cold Storage, Inc."), f("email", "ines@northlakecold.example"), f("phone", "(206) 555-0150", "o: (206) 555-0150", ["(206) 555-0163"]), f("address", "2210 Harbor Avenue SW, Seattle, WA 98126")];

let root: Root | null = null;
let draft: PasteDraft | { error: string };
let status = 200;
let waits: Promise<void> | null = null;
let hits: unknown[] = [];
const sent: Record<string, unknown>[] = [];
const imported: { mapping: unknown; headers: string[]; rows: { n: number; cells: string[] }[]; dry: boolean; fileName: string }[] = [];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
beforeEach(() => {
  draft = { status: "read", records: [NORTHLAKE] };
  status = 200;
  waits = null;
  hits = [];
  sent.length = 0;
  imported.length = 0;
  createClient.mockResolvedValue({ id: "00000000-0000-4000-8000-0000000006a1" });
  addPerson.mockResolvedValue({ ok: true, id: "p" });
  loadImportSetup.mockResolvedValue({ ok: true, defs: [], remembered: null, paste: true });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    if (url === "/api/crm/conflicts") return Response.json({ hits });
    if (url === "/api/crm/imports") {
      imported.push(body);
      return Response.json({ result: { run: null, counts: { created: body.rows.length, updated: 0, skipped: 0, refused: 0 }, rows: [] } });
    }
    expect(url).toBe("/api/crm/paste");
    sent.push(body);
    await waits;
    return Response.json(draft, { status });
  }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const show = async (what: React.ReactNode) => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<TooltipProvider><Suspense>{what}</Suspense></TooltipProvider>));
};
const text = () => document.body.textContent!;
const buttons = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const press = async (name: string) => {
  const button = buttons(name).at(-1);
  if (!button) throw new Error(`No ${name} in: ${text()}`);
  await act(async () => button.click());
};
const field = (label: string) => [...document.querySelectorAll("label")].find((l) => l.textContent!.replace(/ Optional$/, "") === label)!.control as HTMLInputElement;
const type = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const paste = async (verb = "Fill in") => {
  await type(document.querySelector("textarea")!, "Ines Calloway\nNorthlake Cold Storage, Inc.");
  await press(verb);
};
const under = (property: string) => document.querySelector(`[data-from="${property}"]`)?.textContent ?? null;

const newClient = async (on = true) => {
  await show(<CreateClientProvider options={Promise.resolve({ attorneys: [], practices: [], viewerId: "", form: "unpublished", forms: [], paste: on })}><CreateClientButton /></CreateClientProvider>);
  await press("Create client");
};

describe("Create client", () => {
  it("is filled in, each value with the words it's from, and marked until someone looks at it", async () => {
    await newClient();
    await press("Fill from pasted text");
    await paste();
    expect(sent).toEqual([{ object: "client", clientId: null, text: "Ines Calloway\nNorthlake Cold Storage, Inc." }]);
    expect([field("Name").value, field("Email").value, field("Phone").value]).toEqual(["Northlake Cold Storage, Inc.", "ines@northlakecold.example", "(206) 555-0150"]);
    // An organization is what the form shows already, so there's nothing to look at.
    expect(under("kind")).toBeNull();
    expect(under("phone")).toBe("“o: (206) 555-0150”Looks rightOr (206) 555-0163Use this");
    expect(text()).toContain("Still to look at: Name, Email, Phone, and Address.");
    expect(field("Name").className).toContain("bg-cta-soft");

    await press("Looks right: Name");
    expect(under("name")).toBe("“Northlake Cold Storage, Inc.”Looked at");
    expect(field("Name").className).not.toContain("bg-cta-soft");
    // Choosing the other number, and typing over the email, are both looking.
    await press("Use this: (206) 555-0163, for Phone");
    expect(field("Phone").value).toBe("(206) 555-0163");
    expect(under("phone")).toContain("Looked at");
    await type(field("Email"), "accounts@northlakecold.example");
    expect(under("email")).toBeNull();
    expect(text()).toContain("Still to look at: Address.");
    await press("Looks right: Address");
    expect(text()).toContain("You've looked at everything Spector filled in.");

    await press("Create client");
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient.mock.calls[0]![0]).toMatchObject({ kind: "organization", name: "Northlake Cold Storage, Inc.", email: "accounts@northlakecold.example", phone: "(206) 555-0163", extras: [{ property: "address", value: "2210 Harbor Avenue SW, Seattle, WA 98126" }] });
  });

  it("stops once when something wasn't looked at, and names it", async () => {
    await newClient();
    await press("Fill from pasted text");
    await paste();
    await press("Looks right: Name");
    // The form can be longer than its sheet: what stopped it is brought to where it's seen.
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    await press("Create client");
    expect(shown.map((el) => el.getAttribute("role"))).toEqual(["alert"]);
    expect(createClient).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")!.textContent).toBe("Not saved yet. Look at what Spector filled in: Email, Phone, and Address. Then press Create client again.");
    await press("Create client");
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it("stops for the name's conflicts and what wasn't looked at together, not one after the other", async () => {
    hits = [{ kind: "client", id: "c", name: "Northlake Marine", role: null, status: "former", deleted: false, removed: false, matter: null }];
    await newClient();
    await press("Fill from pasted text");
    await paste();
    await press("Create client");
    expect(createClient).not.toHaveBeenCalled();
    expect([...document.querySelectorAll("[role=alert]")].map((a) => a.textContent!.slice(0, 40)).sort()).toEqual(["Not saved yet. Look at what Spector fill", "Not saved yet. Review the possible confl"]);
    await press("Create client");
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it("never replaces what someone typed, even while it's reading, and offers what was pasted beside it", async () => {
    let done = () => {};
    waits = new Promise((resolve) => (done = resolve));
    await newClient();
    await type(field("Name"), "Northlake");
    await press("Fill from pasted text");
    await paste();
    expect(text()).toContain("Reading what you pasted…");
    await type(field("Email"), "office@northlakecold.example");
    await act(async () => done());
    expect([field("Name").value, field("Email").value, field("Phone").value]).toEqual(["Northlake", "office@northlakecold.example", "(206) 555-0150"]);
    expect(under("name")).toBe("What you pasted says Northlake Cold Storage, Inc.Use this");
    expect(text()).toContain("Still to look at: Phone and Address.");
    await press("Use this: Northlake Cold Storage, Inc., for Name");
    expect(field("Name").value).toBe("Northlake Cold Storage, Inc.");
    // Undo takes back what was filled in, and not what was typed.
    await press("Undo");
    expect([field("Email").value, field("Phone").value]).toEqual(["office@northlakecold.example", ""]);
    expect(text()).not.toContain("Also from what you pasted");
  });

  it("gives way to something else pasted, and leaves out what someone leaves out", async () => {
    await newClient();
    await press("Fill from pasted text");
    await paste();
    draft = { status: "read", records: [[f("kind", "person", "Leah Brandt"), f("name", "Leah Brandt"), f("address", "4 Pier Lane, Seattle, WA 98104")]] };
    await press("Paste something else");
    await paste();
    expect([field("Name").value, field("Email").value, field("Phone").value]).toEqual(["Leah Brandt", "", ""]);
    expect(under("kind")).toBe("“Leah Brandt”Looks right");
    await press("Leave out Address");
    await press("They all look right");
    await press("Create client");
    expect(createClient.mock.calls[0]![0]).toMatchObject({ kind: "person", name: "Leah Brandt", email: "", phone: "", extras: [] });
  });

  it("asks which one it is when there are several", async () => {
    draft = { status: "read", records: [NORTHLAKE, [f("name", "Tern Logistics"), f("email", "ops@tern.example")]] };
    await newClient();
    await press("Fill from pasted text");
    await paste();
    expect(text()).toContain("What you pasted gives 2. Which one is this?");
    expect(field("Name").value).toBe("");
    await act(async () => document.querySelectorAll<HTMLButtonElement>("[role=radiogroup][aria-label='Who to fill in'] [role=radio]")[1]!.click());
    await press("Fill in");
    expect([field("Name").value, field("Email").value]).toEqual(["Tern Logistics", "ops@tern.example"]);
  });

  it("says when there's nobody in it, when it's refused and when it's too long, and isn't there when it's off", async () => {
    await newClient();
    await press("Fill from pasted text");
    draft = { status: "none" };
    await paste();
    expect(text()).toContain("Spector found nobody to add in this.");
    [draft, status] = [{ error: "This names Tern Logistics, a client who declined AI use, so Spector didn't read it." }, 403];
    await paste();
    expect(text()).toContain("a client who declined AI use");
    await type(document.querySelector("textarea")!, "x".repeat(40_001));
    expect(text()).toContain("That's too long to read at once.");
    expect(buttons("Fill in")[0]!.disabled).toBe(true);
    await press("Cancel");
    act(() => root?.unmount());
    document.body.innerHTML = "";
    await newClient(false);
    expect(buttons("Fill from pasted text")).toEqual([]);
  });
});

describe("Create person", () => {
  it("is filled in and saved at the client, stopping once for what wasn't looked at", async () => {
    draft = { status: "read", records: [[f("first_name", "Ines"), f("last_name", "Calloway"), f("title", "Director of Operations"), f("phone", "(206) 555-0163")]] };
    const onAdded = vi.fn();
    await show(<AddPersonSheet client={{ id: "c1", name: "Bellhaven" }} open onOpenChange={() => {}} opener={createRef<HTMLElement>()} onAdded={onAdded} paste />);
    await press("Fill from pasted text");
    await paste();
    expect(sent[0]).toMatchObject({ object: "person", clientId: "c1" });
    expect([field("First name").value, field("Last name").value, field("Title").value, field("Phone").value]).toEqual(["Ines", "Calloway", "Director of Operations", "(206) 555-0163"]);
    await press("Create person");
    expect(addPerson).not.toHaveBeenCalled();
    expect(text()).toContain("Then press Create person again.");
    await press("They all look right");
    expect(text()).not.toContain("Not saved yet.");
    await press("Create person");
    expect(addPerson.mock.calls[0]![0]).toMatchObject({ clientId: "c1", firstName: "Ines", lastName: "Calloway", title: "Director of Operations", extras: [] });
    expect(onAdded).toHaveBeenCalled();
  });
});

describe("Import", () => {
  it("lists who was pasted, ticks nobody, and sends those ticked to Review as a file's rows", async () => {
    draft = { status: "read", records: [NORTHLAKE, [f("name", "Tern Logistics"), f("email", "ops@tern.example")], [f("name", "Quayside Survey")]] };
    await show(<ImportButton object="client" />);
    await press("Import");
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Paste text instead"))!.click());
    await paste("Read it");
    expect(text()).toContain("Spector found 3 clients in what you pasted.");
    expect(buttons("Review")[0]!.disabled).toBe(true);
    await press("Use this: (206) 555-0163, for Northlake Cold Storage, Inc.'s Phone");
    for (const i of [0, 2]) await act(async () => document.querySelector<HTMLButtonElement>(`[data-pasted="${i}"] [role=checkbox]`)!.click());
    await press("Review 2 clients");
    expect(imported).toEqual([{
      object: "client", fileName: "Pasted text", onMatch: "skip", dry: true,
      headers: ["Name", "Client type", "Email", "Phone", "Address"],
      mapping: { Name: "name", "Client type": "kind", Email: "email", Phone: "phone", Address: "address" },
      rows: [
        { n: 2, cells: ["Northlake Cold Storage, Inc.", "Organization", "ines@northlakecold.example", "(206) 555-0163", "2210 Harbor Avenue SW, Seattle, WA 98126"] },
        { n: 3, cells: ["Quayside Survey", "", "", "", ""] },
      ],
    }]);
    expect(text()).toContain("will be created");
    await press("Import 2 clients");
    expect(imported[1]).toMatchObject({ fileName: "Pasted text", dry: false });
  });
});
