// @vitest-environment jsdom
import { parseDocsHomeQuery, type DocsHomeQuery } from "@spector/core/docs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeDoc } from "@/server/docs/queries";
import type { NotifyOptions, ShellApi } from "../shell/shell-context";

/*
 * Starred on the Docs home: the row's menu stars a document at once and puts the star back when it couldn't be
 * saved; among the starred ones, one without its star leaves the list and Undo brings it back; and with none, the
 * list says how a document gets there.
 */

const starDocument = vi.fn();
const replace = vi.fn();
vi.mock("@/app/(paper)/(app)/docs/actions", () => ({
  starDocument: (...args: unknown[]) => starDocument(...args),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ bfcacheId: "v", push: () => {}, replace, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => "/docs",
}));
vi.mock("./docs-home", () => ({ useDocsStart: () => ({ noClients: false, blank: () => {}, draft: () => {} }) }));

const { Recents } = await import("./recents");
const { IndexStateProvider } = await import("../crm/record-index");
const { ShellContext } = await import("../shell/shell-context");

const doc = (id: string, starred: boolean): HomeDoc => ({
  id,
  title: `Doc ${id}`,
  filing: { client: { id: "c1", name: "Bellhaven" }, matter: null },
  owner: { name: "Dana Okafor", me: true },
  starred,
  readOnly: false,
  at: "2026-12-25T15:00:00.000Z",
  modifiedInstead: false,
  group: "today",
  when: "10:00 AM",
  exact: "Dec 25, 2026, 10:00 AM",
  snippet: null,
  preview: null,
});

let root: Root | null = null;
const notify = vi.fn<(text: string, options?: NotifyOptions) => void>();
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  starDocument.mockReset().mockResolvedValue({ ok: true });
  replace.mockReset();
  notify.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

function mount(docs: HomeDoc[], query: Partial<DocsHomeQuery> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ShellContext value={{ notify } as unknown as ShellApi}>
        <IndexStateProvider query={{ ...parseDocsHomeQuery(new URLSearchParams()), ...query }} noun={["document", "documents"]}>
          <Recents docs={docs} more={false} labels={{ client: null, matter: null }} />
        </IndexStateProvider>
      </ShellContext>,
    ),
  );
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-doc="${id}"]`);
const marked = (id: string) => row(id)?.querySelector("[data-col='title']")?.textContent?.includes("Starred") ?? null;

async function openMenu(id: string) {
  act(() => {
    row(id)!.querySelector("a")!.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true }));
  });
  await flush();
}

async function choose(id: string, item: string) {
  await openMenu(id);
  const found = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((i) => i.textContent === item);
  expect(found, item).toBeDefined();
  act(() => found!.click());
  await flush();
}

const items = () => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].map((i) => i.textContent);

it("a document that's only theirs to read has a menu without what would change it", async () => {
  mount([{ ...doc("a", false), readOnly: true }, doc("b", false)]);
  await openMenu("a");
  expect(items()).toEqual(["Star", "Open in new tab", "Make a copy"]);
  act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await flush();
  await openMenu("b");
  expect(items()).toEqual(["Rename", "Move", "Star", "Open in new tab", "Make a copy", "Remove"]);
});

describe("Starred on the Docs home", () => {
  it("stars a document from its row's menu, and takes the star back off when it couldn't be saved", async () => {
    mount([doc("a", false), doc("b", true)]);
    expect([marked("a"), marked("b")]).toEqual([false, true]);
    await choose("a", "Star");
    expect(starDocument).toHaveBeenCalledWith("a", true);
    expect(marked("a")).toBe(true);
    expect(notify).not.toHaveBeenCalled();

    starDocument.mockResolvedValueOnce({ error: "failed" });
    await choose("b", "Unstar");
    expect(starDocument).toHaveBeenLastCalledWith("b", false);
    expect(marked("b")).toBe(true);
    expect(notify).toHaveBeenLastCalledWith("Couldn't take the star off. Try again.", { tone: "danger" });
  });

  it("among the starred ones, one without its star leaves the list, and Undo brings it back", async () => {
    mount([doc("a", true), doc("b", true)], { starred: true });
    expect(document.querySelector("h2")?.textContent).toBe("Starred documents");
    await choose("a", "Unstar");
    expect(row("a")).toBeNull();
    expect(document.activeElement?.getAttribute("data-doc-link")).toBe("b");
    expect(notify).toHaveBeenLastCalledWith("Star removed", expect.anything());
    const undo = notify.mock.calls.at(-1)![1]!.undo!;
    let done: unknown;
    await act(async () => {
      done = await undo.run();
    });
    expect(done).toBe(true);
    expect(starDocument).toHaveBeenLastCalledWith("a", true);
    expect(marked("a")).toBe(true);
  });

  it("with none, says how a document gets there; with another filter on too, that nothing matches", () => {
    mount([], { starred: true });
    expect(document.body.textContent).toContain("No starred documents");
    const all = [...document.querySelectorAll("button")].find((b) => b.textContent === "Show all documents")!;
    act(() => all.click());
    expect(replace).toHaveBeenLastCalledWith("/docs", { scroll: false });
    act(() => root!.unmount());
    document.body.innerHTML = "";
    mount([], { starred: true, owner: "me" });
    expect(document.body.textContent).toContain("No documents match");
    const clear = [...document.querySelectorAll("button")].find((b) => b.textContent === "Clear filters")!;
    act(() => clear.click());
    expect(replace).toHaveBeenLastCalledWith("/docs", { scroll: false });
  });
});
