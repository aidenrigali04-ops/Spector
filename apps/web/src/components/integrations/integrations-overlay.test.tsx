// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openHere, rememberLeft, takeLeft } from "@/lib/integrations/return";
import type { ToolConnections } from "@/lib/integrations/tools";
import { findIntegrations, INTEGRATION_CATEGORIES, INTEGRATIONS, STACK_TOOLS } from "./integrations";
import { IntegrationsButton, LOST_COPY } from "./integrations-overlay";

const server = {
  statuses: vi.fn<ToolConnections["statuses"]>(async () => ({})),
  connect: vi.fn<ToolConnections["connect"]>(async () => ({ ok: false })),
  disconnect: vi.fn<ToolConnections["disconnect"]>(async () => ({ ok: true })),
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root!.render(<IntegrationsButton tools={server} />));
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-tool]")];
const card = (id: string) => cards().find((c) => c.dataset.tool === id)!;
const named = (name: string) => [...dialog()!.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name)!;
async function open() {
  act(() => document.querySelector<HTMLElement>('button[aria-label^="Integrations"]')!.click());
  await flush();
}

describe("the integrations list", () => {
  it("finds a tool by its name or kind, within a category", () => {
    expect(findIntegrations("gmail", null).map((t) => t.id)).toEqual(["gmail"]);
    expect(findIntegrations("", "billing").every((t) => t.category === "billing")).toBe(true);
    expect(findIntegrations("gmail", "billing")).toEqual([]);
  });

  it("leaves out what Spector does itself, and has something in every category", () => {
    expect(INTEGRATIONS.map((t) => t.id)).toEqual(expect.not.arrayContaining(["slack", "docusign", "sheets"]));
    expect(INTEGRATION_CATEGORIES.map((c) => findIntegrations("", c.id).length)).not.toContain(0);
  });

  it("shows three logos on the button", () => {
    expect(STACK_TOOLS.map((t) => t.id)).toEqual(["gmail", "outlook", "drive"]);
  });
});

describe("the integrations overlay", () => {
  it("opens over the page with every tool, each coming soon", async () => {
    await open();
    expect(dialog()!.textContent).toContain("Integrations");
    expect(cards()).toHaveLength(INTEGRATIONS.length);
    expect(cards().every((c) => c.textContent!.includes("Coming soon"))).toBe(true);
  });

  it("a tool has its own page, where Connect is off; Back returns to its card and the category chosen", async () => {
    await open();
    act(() => named("Billing").click());
    const count = cards().length;
    const first = cards()[0]!;
    const id = first.dataset.tool;
    act(() => first.click());
    const tool = INTEGRATIONS.find((t) => t.id === id)!;
    expect(dialog()!.querySelector("h2")!.textContent).toBe(tool.name);
    expect((named("Connect") as HTMLButtonElement).disabled).toBe(true);
    expect(dialog()!.textContent).toContain(`Connecting ${tool.name} is coming soon.`);
    expect(dialog()!.querySelector("a")!.rel).toContain("noopener");
    act(() => named("All integrations").click());
    expect(cards()).toHaveLength(count);
    expect((document.activeElement as HTMLElement).dataset.tool).toBe(id);
  });

  it("says when nothing matches, and shows all again", async () => {
    await open();
    const search = dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "zzz");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(dialog()!.textContent).toContain("No integrations match “zzz”.");
    act(() => named(`Show all ${INTEGRATIONS.length}`).click());
    expect(cards()).toHaveLength(INTEGRATIONS.length);
  });
});

describe("connecting a tool that is turned on", () => {
  const openTool = async (id: string) => {
    await open();
    act(() => card(id).click());
    await flush();
  };
  const press = async (name: string) => {
    act(() => named(name).click());
    await flush();
  };

  it("offers Connect, and says so when it couldn't start", async () => {
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: null } });
    await openTool("hubspot");
    expect(dialog()!.textContent).not.toContain("Coming soon");
    expect(dialog()!.textContent).toContain("You'll approve this in HubSpot. Nothing is shared until you do.");
    await press("Connect");
    expect(server.connect).toHaveBeenCalledWith("hubspot");
    expect(dialog()!.querySelector('[role="status"]')!.textContent).toBe("HubSpot wasn't connected. Try again in a moment.");
  });

  it("names the account that is connected, and disconnects it", async () => {
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: { account: "Hale & Co", expired: false } } });
    await openTool("hubspot");
    expect(dialog()!.textContent).toContain("Connected to Hale & Co. Only you can use this connection.");
    expect(dialog()!.querySelector('a[href="/clients/imports/hubspot"]')!.textContent).toBe("Bring in clients");
    await press("Disconnect");
    expect(dialog()!.textContent).toContain("HubSpot is disconnected.");
    expect(named("Connect")).toBeTruthy();
    act(() => named("All integrations").click());
    expect(card("hubspot").textContent).toContain("Not connected");
  });

  it("offers to keep up to date what came from the one that's connected, and stops when it's disconnected", async () => {
    const read = vi.fn(async () => ({ on: true, stopped: null, checkedAt: null, changed: 0, waiting: null, differing: null }));
    act(() => root!.render(<IntegrationsButton tools={{ ...server, updates: { hubspot: { read, keep: vi.fn(), look: vi.fn() } } }} />));
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: { account: null, expired: false } } });
    await open();
    act(() => card("gmail").click());
    await flush();
    expect(read).not.toHaveBeenCalled();
    act(() => named("All integrations").click());
    act(() => card("hubspot").click());
    await flush();
    expect(dialog()!.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    await press("Disconnect");
    expect(dialog()!.querySelector('[role="switch"]')).toBeNull();
  });

  it("says it's checking until the server answers, never that the tool is still to come", async () => {
    let answer!: (s: Awaited<ReturnType<ToolConnections["statuses"]>>) => void;
    server.statuses.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await open();
    expect(card("hubspot").textContent).toContain("Checking…");
    expect(card("gmail").textContent).toContain("Coming soon");
    act(() => card("hubspot").click());
    expect(dialog()!.textContent).toContain("Checking your HubSpot connection…");
    expect((named("Connect") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => answer({ hubspot: { on: true, connection: null } }));
    expect((named("Connect") as HTMLButtonElement).disabled).toBe(false);
  });

  it("says when the server couldn't be asked", async () => {
    server.statuses.mockRejectedValueOnce(new Error("offline"));
    await openTool("hubspot");
    expect(dialog()!.textContent).toContain("Spector couldn't check your HubSpot connection.");
  });

  it("asks to connect again when the tool stopped accepting it", async () => {
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: { account: null, expired: true } } });
    await openTool("hubspot");
    expect((named("Connect again") as HTMLButtonElement).disabled).toBe(false);
  });

  it("opens at the tool on the way back, says how it went, and cleans the address", async () => {
    act(() => root!.unmount());
    window.history.replaceState(null, "", "/dashboard?integration=hubspot&result=cancelled&keep=1");
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: null } });
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<IntegrationsButton tools={server} />));
    await flush();
    await flush();
    expect(dialog()!.querySelector("h2")!.textContent).toBe("HubSpot");
    expect(dialog()!.textContent).toContain("You didn't finish connecting HubSpot, so nothing is shared.");
    expect(window.location.search).toBe("?keep=1");
    window.history.replaceState(null, "", "/");
  });

  it("opens at the tool a link names, or a notice on the same page, and says only how things stand", async () => {
    const expired = { hubspot: { on: true as const, connection: { account: null, expired: true } } };
    act(() => root!.unmount());
    window.history.replaceState(null, "", "/dashboard?integration=hubspot");
    server.statuses.mockResolvedValueOnce(expired);
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<IntegrationsButton tools={server} />));
    await flush();
    await flush();
    const said = "HubSpot stopped accepting the connection. Connect it again to carry on.";
    expect(dialog()!.textContent).toContain(said);
    expect(window.location.href).not.toContain("integration");
    act(() => dialog()!.querySelector<HTMLElement>('[aria-label="Close"]')!.click());
    expect(dialog()).toBeNull();
    server.statuses.mockResolvedValueOnce(expired);
    act(() => expect(openHere("hubspot")).toBe(true));
    await flush();
    expect(dialog()!.textContent).toContain(said);
    window.history.replaceState(null, "", "/");
  });

  it("back by the browser's Back: the tool's page says it wasn't finished, once", async () => {
    act(() => root!.unmount());
    rememberLeft("hubspot");
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: null } });
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<IntegrationsButton tools={server} />));
    await flush();
    await flush();
    expect(dialog()!.textContent).toContain("You didn't finish connecting HubSpot, so nothing is shared.");
    expect(takeLeft()).toBeNull();
  });

  it("back to a page the browser kept as it was: no longer busy connecting", async () => {
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: null } });
    await openTool("hubspot");
    server.connect.mockReturnValueOnce(new Promise(() => {}));
    await press("Connect");
    expect((named("Connecting…") as HTMLButtonElement).disabled).toBe(true);
    rememberLeft("hubspot");
    server.statuses.mockResolvedValueOnce({ hubspot: { on: true, connection: null } });
    act(() => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    await flush();
    expect((named("Connect") as HTMLButtonElement).disabled).toBe(false);
    expect(dialog()!.textContent).toContain("You didn't finish connecting HubSpot, so nothing is shared.");
  });

  it("says nothing was connected when the attempt was lost, and only then", async () => {
    await open();
    expect(dialog()!.textContent).not.toContain(LOST_COPY);
    act(() => root!.unmount());
    window.history.replaceState(null, "", "/dashboard?integration=all&result=failed");
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root!.render(<IntegrationsButton tools={server} />));
    await flush();
    await flush();
    expect(cards()).toHaveLength(INTEGRATIONS.length);
    expect(dialog()!.textContent).toContain(LOST_COPY);
    window.history.replaceState(null, "", "/");
  });

  it("shows every tool as still to come where it's given no connections (the sample firm)", async () => {
    server.statuses.mockClear();
    act(() => root!.render(<IntegrationsButton />));
    await openTool("hubspot");
    expect(dialog()!.textContent).toContain("Connecting HubSpot is coming soon.");
    expect((named("Connect") as HTMLButtonElement).disabled).toBe(true);
    expect(server.statuses).not.toHaveBeenCalled();
  });
});
