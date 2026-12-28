// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/viewer";
import type { ShellApi } from "../shell/shell-context";

/*
 * The first-run flow of a firm with no client yet (create-first-client.tsx inside file-under-dialog.tsx, as
 * docs-home.tsx opens it): "File it under" offers main's own Create client sheet instead of a client picker, and
 * the client it makes is handed back to Docs to file the document under (not opened beside the page, as Clients
 * opens it). If Create client stops calling `openRecord` with the new client, this stops working.
 */

const createClient = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/actions", () => ({
  createClient: (...args: unknown[]) => createClient(...args),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
}));

const { FileUnderDialog } = await import("./file-under-dialog");
const { CreateClientProvider } = await import("../crm/create-client-dialog");
const { ShellContext } = await import("../shell/shell-context");
const { ViewerProvider } = await import("../viewer");

const VIEWER: Viewer = {
  id: "u-dana",
  name: "Dana Okafor",
  email: "dana@example.com",
  title: null,
  firm: { id: "f1", name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  role: "owner",
  roleLabel: "Owner",
  otherWorkspaces: [],
};
const NEW_CLIENT = "c1c1c1c1-0000-4000-8000-000000000001";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has none; Radix's radio group and dialogs measure with it.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  createClient.mockReset();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const buttons = (text: string) =>
  [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === text);

function stubFetch() {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/crm/conflicts") return Response.json({ hits: [] });
    if (url === `/api/docs/clients/${NEW_CLIENT}/matters`)
      return Response.json({
        client: { id: NEW_CLIENT, name: "Harbor Holdings" },
        matters: [{ id: "m1", number: "2026-0001", title: "Harbor lease", closed: false }],
      });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("the first client, from File it under", () => {
  it("offers Create client instead of a client picker, and files the new client's document under it", async () => {
    stubFetch();
    createClient.mockResolvedValue({ id: NEW_CLIENT });
    const shell = { openRecord: vi.fn(), notify: vi.fn() } as unknown as ShellApi;
    const onClientCreated = vi.fn();
    const onPick = vi.fn(async () => true);

    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root!.render(
        <ViewerProvider viewer={Promise.resolve(VIEWER)}>
          <ShellContext value={shell}>
            <CreateClientProvider
              options={Promise.resolve({ attorneys: [], practices: [], viewerId: VIEWER.id, form: "ready", forms: [] })}
            >
              <FileUnderDialog
                open
                onOpenChange={() => {}}
                title="New document"
                noClients
                onClientCreated={onClientCreated}
                onPick={onPick}
              />
            </CreateClientProvider>
          </ShellContext>
        </ViewerProvider>,
      ),
    );
    await flush();

    // No client picker: the dialog says why, and offers main's Create client.
    expect(document.body.textContent).toContain("Add your first client to start");
    expect(document.querySelector('[role="combobox"]')).toBeNull();
    expect(buttons("Create client")).toHaveLength(1);

    // Its sheet, as Clients opens it; the name is all it needs.
    await act(async () => buttons("Create client")[0]!.click());
    await flush();
    const name = document.querySelector<HTMLInputElement>('form input[autocomplete="off"]')!;
    expect(name).not.toBeNull();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(name, "Harbor Holdings");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // Sent before the name's check is back: the form runs it now, finds no conflict, and saves.
    const submit = buttons("Create client").find((b) => b.getAttribute("type") === "submit")!;
    await act(async () => submit.click());
    await flush();
    await flush();

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient.mock.calls[0]![0]).toMatchObject({ name: "Harbor Holdings" });
    // Handed back to Docs, not opened beside the page.
    expect(onClientCreated).toHaveBeenCalledWith({ id: NEW_CLIENT, name: "Harbor Holdings" });
    expect(shell.openRecord).not.toHaveBeenCalled();

    // The dialog now has the client picked, with its matters, and files under it.
    await flush();
    expect(document.body.textContent).toContain("2026-0001 · Harbor lease");
    const create = buttons("Create").find((b) => b.getAttribute("type") === "submit");
    expect(create).toBeDefined();
    await act(async () => create!.click());
    await flush();
    expect(onPick).toHaveBeenCalledWith({
      client: { id: NEW_CLIENT, name: "Harbor Holdings" },
      matter: null,
    });
  });
});
