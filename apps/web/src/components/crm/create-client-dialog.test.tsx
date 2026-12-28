// @vitest-environment jsdom
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { CreateClientOptions } from "@/server/crm/clients";

/*
 * Create client sends the firm's intake form too, once there's an email to send it to: it makes the client, then their
 * link, and opens an email with it in the lawyer's mail app. The conflict check and the fields are walked in e2e/clients-create.spec.ts.
 */

const createClient = vi.fn();
const makeFormLink = vi.fn();
const notify = vi.fn();
const openRecord = vi.fn();
const writeText = vi.fn();
const openMail = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/actions", () => ({ createClient }));
vi.mock("@/app/(paper)/(app)/clients/intake-actions", () => ({ makeFormLink }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify, openRecord }) }));
vi.mock("../portal/mail-link", async (real) => ({ ...(await real<object>()), openMail }));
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
  for (const f of [createClient, makeFormLink, notify, openRecord, writeText, openMail]) f.mockReset();
});

const button = (name: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === name).at(-1);

async function open(form: CreateClientOptions["form"], sending = true, forms: CreateClientOptions["forms"] = []) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const options = Promise.resolve({ attorneys: [], practices: [], viewerId: "", form, forms });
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

async function type(label: string, value: string) {
  const input = [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!.control as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const box = () => document.querySelector<HTMLButtonElement>("[role=checkbox]");
const press = (el: HTMLElement) => act(async () => el.click());
const create = () => press(button("Create client")!);

describe("Create client", () => {
  it("offers to send the form only while there's an email to send it to", async () => {
    await open("ready");
    await type("Name", "Leah Brandt");
    expect(document.body.textContent).not.toContain("intake form");
    await type("Email", "leah@brandt");
    expect(box()).toBeNull();
    await type("Email", " leah@brandt.example ");
    expect(document.querySelector(`label[for="${box()!.id}"]`)!.textContent).toBe("Send the intake form to leah@brandt.example");
    expect(box()!.ariaChecked ?? box()!.getAttribute("aria-checked")).toBe("false");
    await press(box()!);
    await type("Email", "");
    expect(box()).toBeNull();
    await create();
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(makeFormLink).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Client created");
  });

  it("makes the client, then their link, and opens an email to them with it", async () => {
    await open("ready");
    await press([...document.querySelectorAll<HTMLElement>("[role=radio]")].find((r) => r.textContent === "Person")!);
    await type("Name", "Leah Brandt");
    await type("Email", "leah@brandt.example");
    await press(box()!);
    await create();
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(makeFormLink).toHaveBeenCalledWith(ID, null);
    const link = `${window.location.origin}/intake/fenwick-doyle/${"a".repeat(64)}`;
    expect(writeText).toHaveBeenCalledWith(link);
    const mail = new URL(openMail.mock.calls[0]![0]);
    expect(mail.protocol + mail.pathname).toBe("mailto:leah@brandt.example");
    expect(mail.searchParams.get("subject")).toBe("A few questions from Fenwick & Doyle");
    expect(mail.searchParams.get("body")).toMatch(/^Hello Leah,\n/);
    expect(mail.searchParams.get("body")).toContain(link);
    expect(notify).toHaveBeenCalledWith("Client created. Press send in your mail app.");
    expect(openRecord).toHaveBeenCalledWith({ kind: "client", id: ID, label: "Leah Brandt" });
  });

  it("sends the form for the practice area typed, and the general one otherwise", async () => {
    const forms = [
      { id: "00000000-0000-4000-8000-0000000006f1", name: "Family law", practiceArea: "Family law" },
      { id: "00000000-0000-4000-8000-0000000006f2", name: "Leases", practiceArea: null },
      { id: null, name: "Spector's short form", practiceArea: null },
    ];
    await open("ready", true, forms);
    await type("Name", "Leah Brandt");
    await type("Email", "leah@brandt.example");
    expect(document.body.textContent).not.toContain("Form to send");
    await press(box()!);
    expect(document.body.textContent).toContain("Form to send");
    await type("Practice area", "family LAW ");
    await create();
    expect(makeFormLink).toHaveBeenLastCalledWith(ID, forms[0]!.id);
    act(() => root?.unmount());
    document.body.innerHTML = "";
    await open("ready", true, forms);
    await type("Name", "Leah Brandt");
    await type("Email", "leah@brandt.example");
    await press(box()!);
    await create();
    expect(makeFormLink).toHaveBeenLastCalledWith(ID, null);
  });

  it("doesn't greet a company by its first word", async () => {
    await open("ready");
    await type("Name", "Brightwater Apartments LLC");
    await type("Email", "office@brightwater.example");
    await press(box()!);
    await create();
    expect(new URL(openMail.mock.calls[0]![0]).searchParams.get("body")).toMatch(/^Hello,\n/);
  });

  it("with the box left alone sends nothing", async () => {
    await open("ready");
    await type("Name", "Leah Brandt");
    await type("Email", "leah@brandt.example");
    await create();
    expect(makeFormLink).not.toHaveBeenCalled();
    expect(openMail).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Client created");
  });

  it("keeps the client when the form can't be sent, says so, and where to send it again", async () => {
    makeFormLink.mockResolvedValue({ ok: false, message: "The link couldn't be made. Try again." });
    await open("ready");
    await type("Name", "Leah Brandt");
    await type("Email", "leah@brandt.example");
    await press(box()!);
    await create();
    expect(openMail).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Client created, but the intake form wasn't sent. To try again, press Send form on their page.", { tone: "danger" });
    expect(openRecord).toHaveBeenCalledTimes(1);
  });

  it("sends nothing while a possible conflict waits to be seen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ hits: [{ kind: "client", id: "c1", name: "Leah Brandt", status: "client", role: null, matter: null, deleted: false, removed: false }] }), { status: 200 })));
    await open("ready");
    await type("Name", "Leah Brandt");
    await type("Email", "leah@brandt.example");
    await press(box()!);
    await create();
    expect(createClient).not.toHaveBeenCalled();
    expect(makeFormLink).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")?.textContent).toBe("Not saved yet. Review the possible conflicts, then press Create client to save.");
  });

  it("says how to open the form where the brand isn't published, and never offers it where the page doesn't go on to the client", async () => {
    await open("publish");
    expect(document.body.textContent).not.toContain("publish your firm's brand first");
    await type("Email", "leah@brandt.example");
    expect(box()).toBeNull();
    expect(document.body.textContent).toContain("publish your firm's brand first");
    act(() => root?.unmount());
    document.body.innerHTML = "";
    await open("ready", false);
    await type("Email", "leah@brandt.example");
    expect(box()).toBeNull();
  });
});
