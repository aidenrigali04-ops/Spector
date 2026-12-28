// @vitest-environment jsdom
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { CreateClientOptions } from "@/server/crm/clients";

/*
 * Create client's two ways to save: the client alone, or with a link to the firm's intake form made and copied. The
 * conflict check and the fields are walked in e2e/clients-create.spec.ts.
 */

const createClient = vi.fn();
const makeFormLink = vi.fn();
const notify = vi.fn();
const openRecord = vi.fn();
const writeText = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/actions", () => ({ createClient }));
vi.mock("@/app/(paper)/(app)/clients/intake-actions", () => ({ makeFormLink }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify, openRecord }) }));
vi.mock("../viewer", () => ({ useViewerOrNull: () => ({ firm: { name: "Fenwick & Doyle" } }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const { CreateClientButton, CreateClientProvider } = await import("./create-client-dialog");

const ID = "00000000-0000-4000-8000-0000000006a1";
let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});
beforeEach(() => {
  createClient.mockResolvedValue({ id: ID });
  makeFormLink.mockResolvedValue({ ok: true, link: { path: `/intake/fenwick-doyle/${"a".repeat(64)}`, expiresAt: "2027-01-10T12:00:00.000Z" } });
  writeText.mockResolvedValue(undefined);
  // No conflicts, and nothing to read about the form.
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ hits: [] }), { status: 200 })));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  for (const f of [createClient, makeFormLink, notify, openRecord, writeText]) f.mockReset();
});

const button = (name: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === name).at(-1);

async function open(form: CreateClientOptions["form"], sending = true) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const options = Promise.resolve({ attorneys: [], practices: [], viewerId: "", form });
  await act(async () => {
    root!.render(
      <TooltipProvider>
        <Suspense>
          <CreateClientProvider options={options}>
            <CreateClientButton sending={sending} />
          </CreateClientProvider>
        </Suspense>
      </TooltipProvider>,
    );
  });
  await act(async () => button("Create client")!.click());
}

async function name(value: string) {
  const input = document.querySelector<HTMLInputElement>("form input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Create client", () => {
  it("and send form: makes the client, then their link, copies it and opens them", async () => {
    await open("ready");
    await name("Leah Brandt");
    await act(async () => button("Create and send form")!.click());
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(makeFormLink).toHaveBeenCalledWith(ID);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/intake/fenwick-doyle/${"a".repeat(64)}`);
    expect(notify).toHaveBeenCalledWith("Client created and form link copied");
    expect(openRecord).toHaveBeenCalledWith({ kind: "client", id: ID, label: "Leah Brandt" });
  });

  it("alone sends nothing", async () => {
    await open("ready");
    await name("Leah Brandt");
    await act(async () => button("Create client")!.click());
    expect(makeFormLink).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Client created");
  });

  it("keeps the client when the link can't be made, and says so", async () => {
    makeFormLink.mockResolvedValue({ ok: false, message: "The link couldn't be made. Try again." });
    await open("ready");
    await name("Leah Brandt");
    await act(async () => button("Create and send form")!.click());
    expect(notify).toHaveBeenCalledWith("Client created, but the form link wasn't. The link couldn't be made. Try again.", { tone: "danger" });
    expect(openRecord).toHaveBeenCalledTimes(1);
  });

  it("names the button pressed when a possible conflict stops it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ hits: [{ kind: "client", id: "c1", name: "Leah Brandt", status: "client", role: null, matter: null, deleted: false, removed: false }] }), { status: 200 })));
    await open("ready");
    await name("Leah Brandt");
    await act(async () => button("Create and send form")!.click());
    expect(createClient).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")?.textContent).toBe("Not saved yet. Review the possible conflicts, then press Create and send form to save.");
  });

  it("says how to open the form where the brand isn't published, and never offers it where the page doesn't go on to the client", async () => {
    await open("publish");
    expect(button("Create and send form")).toBeUndefined();
    expect(document.body.textContent).toContain("publish your firm's brand first");
    act(() => root?.unmount());
    document.body.innerHTML = "";
    await open("ready", false);
    expect(button("Create and send form")).toBeUndefined();
  });
});
