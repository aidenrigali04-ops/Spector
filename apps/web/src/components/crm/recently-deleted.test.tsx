// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Restore in Recently deleted: the row goes when the client is back, and stays, with the reason said, when it can't be.
 * The server is tested in clients/imports.test.ts and packages/db/test/undo-names.test.ts.
 */

const restoreRecord = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/record-actions", () => ({ restoreRecord, deleteRecord: vi.fn(), setFollowing: vi.fn() }));
vi.mock("../shell/shell-context", async (original) => ({ ...(await original<object>()), useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));

const { RecentlyDeleted } = await import("./recently-deleted");

const name = "Harborview Client 1";
let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <RecentlyDeleted
        records={[{ object: "client", id: "00000000-0000-4000-8000-0000000000c1", name, deletedAt: "2026-12-28T15:00:00Z", deletedByName: "Dana Okafor", purgeAfter: "2027-03-28T15:00:00Z" }]}
        limited={false}
        now="2026-12-29T15:00:00Z"
        timeZone="America/New_York"
      />,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const rows = () => [...container.querySelectorAll("[data-restore]")].length;
const restore = () => act(async () => container.querySelector<HTMLButtonElement>("[data-restore]")!.click());

describe("Restore", () => {
  it("brings a client back, and its row goes", async () => {
    restoreRecord.mockResolvedValue({ ok: true });
    await restore();
    expect(notify).toHaveBeenCalledWith(`${name} restored`);
    expect(rows()).toBe(0);
  });

  it.each([
    ["name_taken", `Another client is called ${name} now. Rename that one, then restore this one.`],
    ["restore_expired", `${name} was deleted more than 90 days ago, so it can't be restored.`],
    ["failed", `Couldn't restore ${name}. Try again.`],
  ])("says why it can't (%s), and leaves the row", async (reason, words) => {
    restoreRecord.mockResolvedValue({ ok: false, reason });
    const before = rows();
    await restore();
    expect(notify).toHaveBeenCalledWith(words, { tone: "danger" });
    expect(rows()).toBe(before);
  });
});
