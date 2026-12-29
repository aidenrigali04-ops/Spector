// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MatterFollowThrough, MatterStatus, WaitingItem } from "@/server/crm/follow-through";

/*
 * Slice 8's status pane and follow-through sections. Every count is a link to its rows; last contact with
 * nothing logged reads Unknown; a paralegal sees no Accept; an update's menu offers only the moves the
 * database allows.
 */

const notify = vi.fn();
const actions = {
  cancelWaitingItem: vi.fn(),
  createPromise: vi.fn(),
  createUpdate: vi.fn(),
  createWaitingItem: vi.fn(),
  moveUpdate: vi.fn(),
  receivePart: vi.fn(),
  resolvePromise: vi.fn(),
  reviewPart: vi.fn(async () => ({ ok: true })),
};
vi.mock("@/app/(paper)/(app)/clients/follow-through-actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { MatterFollowThroughView, StatusPane, WaitingCard, dayLabel, todayIn, updateMoves } = await import("./follow-through");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});
function render(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<TooltipProvider>{node}</TooltipProvider>));
}

const MATTER = "00000000-0000-4000-8000-0000000000a1";
const SAM = "00000000-0000-4000-8000-0000000000e2";
const context = {
  matter: { id: MATTER, name: "Harbor lease", clientId: "00000000-0000-4000-8000-0000000000c1" },
  members: [{ id: SAM, name: "Sam Reyes" }],
  people: [],
  viewerId: SAM,
  canReview: true,
  timeZone: "America/New_York",
  now: "2026-12-20T15:00:00.000Z",
};
const EMPTY: MatterStatus = { lastChange: null, waitingOpen: 0, waitingPartly: 0, reviewParts: 0, reviewUpdates: 0, nextTask: null, lastContact: null };

const ITEM: WaitingItem = {
  id: "00000000-0000-4000-8000-0000000000d1",
  matter: { id: MATTER, name: "Harbor lease", number: "1001.001" },
  client: { id: context.matter.clientId, name: "Harbor Co" },
  taskId: null,
  expectedResult: "Records and the bill",
  counterparty: "North Imaging",
  proofRequired: null,
  ownerId: SAM,
  backupId: null,
  reviewOn: "2026-12-18",
  state: "partly",
  partsTotal: 2,
  partsAccepted: 1,
  partsToReview: 1,
  parts: [
    { id: "p1", label: "Bill", receivedAt: "2026-12-19T15:00:00.000Z", receivedNote: null, review: "accepted", reviewNote: null, asked: null },
    { id: "p2", label: "Records", receivedAt: "2026-12-20T14:00:00.000Z", receivedNote: "Arrived by fax", review: "pending", reviewNote: null, asked: null },
  ],
};

describe("the status pane", () => {
  it("reads Unknown for last contact and says which sources count", () => {
    render(<StatusPane status={EMPTY} context={context} onActivities={() => {}} />);
    expect(host.textContent).toContain("Last verified client contactUnknown");
    expect(host.textContent).toContain("Email isn't connected.");
    expect(host.textContent).toContain("Next actionNone planned");
  });

  it("links every count to its rows", () => {
    render(<StatusPane status={{ ...EMPTY, waitingOpen: 3, waitingPartly: 1, reviewParts: 2, reviewUpdates: 1 }} context={context} onActivities={() => {}} />);
    const links = [...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toEqual([
      ["3 items", `/clients/waiting?tab=open&matter=${MATTER}`],
      ["2 parts received", `/clients/waiting?tab=attention&review=1&matter=${MATTER}`],
      ["1 update held", "#client-updates"],
    ]);
  });

  it("links a delivered update's contact date to the update", () => {
    render(<StatusPane status={{ ...EMPTY, lastContact: { at: "2026-12-19T15:00:00.000Z", kind: "update", ref: "u1" } }} context={context} onActivities={() => {}} />);
    expect(host.querySelector('a[href="#update-u1"]')).not.toBeNull();
    expect(host.textContent).toContain("delivered update");
  });
});

describe("waiting items", () => {
  it("show their parts, the late review date, and Accept only to someone who reviews", () => {
    render(<WaitingCard item={ITEM} context={context} readOnly={false} showMatter={false} />);
    expect(host.textContent).toContain("Partly satisfied");
    expect(host.textContent).toContain("Review was due Dec 18");
    expect(host.querySelector('button[aria-label="Accept Records"]')).not.toBeNull();
    act(() => root!.unmount());
    root = createRoot(host);
    act(() => root!.render(<TooltipProvider><WaitingCard item={ITEM} context={{ ...context, canReview: false }} readOnly={false} showMatter={false} /></TooltipProvider>));
    expect(host.querySelector('button[aria-label="Accept Records"]')).toBeNull();
    expect(host.textContent).toContain("Needs review");
  });

  it("Accept asks the database and says what happened", async () => {
    render(<WaitingCard item={ITEM} context={context} readOnly={false} showMatter={false} />);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Accept Records"]')!.click());
    expect(actions.reviewPart).toHaveBeenCalledWith("p2", "accepted", "", null);
    expect(notify).toHaveBeenCalledWith("Part accepted");
  });
});

describe("the matter's sections", () => {
  it("say what's empty and offer Add on a live matter, not a deleted one", () => {
    const data: MatterFollowThrough = { status: EMPTY, waiting: [], updates: [], promises: [] };
    render(<MatterFollowThroughView data={data} context={context} readOnly={false} onActivities={() => {}} />);
    expect(host.querySelector('button[aria-label="Add a waiting item"]')).not.toBeNull();
    expect(host.textContent).toContain("A draft or a failed send never counts as contact.");
    act(() => root!.unmount());
    root = createRoot(host);
    act(() => root!.render(<TooltipProvider><MatterFollowThroughView data={data} context={context} readOnly onActivities={() => {}} /></TooltipProvider>));
    expect(host.querySelector('button[aria-label="Add a waiting item"]')).toBeNull();
  });
});

describe("update moves", () => {
  it("offer only what the database allows, and approval only to a reviewer", () => {
    expect(updateMoves("draft", false).map((m) => m.to)).toEqual(["held", "sent"]);
    expect(updateMoves("held", false).map((m) => m.to)).toEqual(["draft"]);
    expect(updateMoves("held", true).map((m) => m.to)).toEqual(["sent", "draft"]);
    expect(updateMoves("sent", false).map((m) => m.to)).toEqual(["delivered", "failed"]);
    expect(updateMoves("failed", false).map((m) => m.to)).toEqual(["sent"]);
    expect(updateMoves("delivered", true)).toEqual([]);
    // Held once and back in draft: it still waits for a reviewer.
    expect(updateMoves("draft", false, "portal", true).map((m) => m.to)).toEqual(["held"]);
    expect(updateMoves("draft", true, "portal", true).map((m) => m.label)).toEqual(["Hold for attorney review", "Approve and show in the portal"]);
  });
});

describe("dates", () => {
  it("today is the firm's day, and a date-only value reads in any time zone the same", () => {
    expect(todayIn("America/New_York", new Date("2026-12-21T03:30:00.000Z"))).toBe("2026-12-20");
    expect(dayLabel("2026-12-18", "2026-12-20")).toBe("Dec 18");
    expect(dayLabel("2025-12-18", "2026-12-20")).toBe("Dec 18, 2025");
  });
});
