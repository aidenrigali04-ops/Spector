// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { QueuedEngagement } from "@/server/agreements/onboarding";

/*
 * Signed engagements with no matter (Agreements, slice 27): filed under one of the client's matters, or under one made
 * here. The action and the sheet are stood in for; server/agreements/onboarding.test.ts files one for real.
 */

const file = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/(paper)/(app)/agreements/onboarding-actions", () => ({ fileSignedEngagement: file }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("../crm/create-matter-sheet", () => ({
  CreateMatterSheet: (p: { open: boolean; numbers: string[]; onCreated: (id: string) => void }) =>
    p.open ? <button onClick={() => p.onCreated("m-new")}>Made after {p.numbers.join(", ")}</button> : null,
}));

const { IntakeQueueSection } = await import("./desk-intake");

const queued = (over: Partial<QueuedEngagement> = {}): QueuedEngagement => ({
  id: "o1",
  agreement: { id: "a1", title: "Engagement letter" },
  when: "Dec 23",
  client: { id: "c1", name: "Bellhaven Marine Supply Inc.", practiceArea: null, responsibleId: null },
  matters: [{ id: "m1", number: "1001", name: "Lease renewal" }],
  numbers: ["1000", "1001"],
  ...over,
});

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  for (const f of [file, notify, router.push, router.refresh]) f.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = (items: QueuedEngagement[]) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <IntakeQueueSection queue={{ items, options: { attorneys: [], practices: [], viewerId: "u1" } }} />
      </TooltipProvider>,
    ),
  );
const press = (name: string) => act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!.click());

describe("signed engagements with no matter", () => {
  it("shows nothing when none waits", () => {
    show([]);
    expect(host.textContent).toBe("");
  });

  it("files one under the client's only matter, and opens it", async () => {
    file.mockResolvedValue({ ok: true });
    show([queued()]);
    expect(host.textContent).toContain("Bellhaven Marine Supply Inc. · signed Dec 23");
    await press("File");
    expect(file).toHaveBeenCalledWith("o1", "m1");
    expect(router.push).toHaveBeenCalledWith("/matters/m1");
  });

  it("creates the matter when the client has none, numbered after every one it had, then files it", async () => {
    file.mockResolvedValue({ ok: true });
    show([queued({ matters: [] })]);
    expect(host.querySelector('[role="combobox"]')).toBeNull();
    await press("Create matter");
    await press("Made after 1000, 1001");
    expect(file).toHaveBeenCalledWith("o1", "m-new");
    expect(router.push).toHaveBeenCalledWith("/matters/m-new");
  });

  it("says why it couldn't, and shows the matter made meanwhile", async () => {
    file.mockResolvedValue({ ok: false, message: "This engagement already has its matter." });
    show([queued()]);
    await press("File");
    expect(notify).toHaveBeenCalledWith("This engagement already has its matter.", { tone: "danger" });
    expect(router.refresh).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});
