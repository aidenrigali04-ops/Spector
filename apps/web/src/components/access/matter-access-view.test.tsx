// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { AccessInput, AccessRequest, MatterAccess, Share } from "@/server/access";

/*
 * Sharing a matter to work on or to view (firm setup, Slice 4b): the level on the form, on each share and on each
 * answer, what somebody who can only view is still down to do, and asking to work on it. The action is stood in for;
 * matters/view-only.test.ts runs the real one against the database.
 */

const accessAction = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/settings/access/actions", () => ({ accessAction }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { MatterAccessView } = await import("./matter-access-view");
const { ViewOnlyBanner } = await import("../crm/view-only-banner");

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // Radix's select measures and scrolls; jsdom does neither.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  accessAction.mockReset().mockResolvedValue({ ok: true, data: null });
  notify.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const share = (s: Partial<Share> = {}): Share => ({
  id: "g1", granteeId: "u-sam", grantee: "Sam Reyes", matterId: "m1", matterLabel: null, clientId: null, clientName: null,
  level: "member", endsAt: null, grantedBy: "Dana Okafor", createdAt: "2026-12-29T15:00:00Z", ...s,
});
const request = (r: Partial<AccessRequest> = {}): AccessRequest => ({
  id: "r1", requesterId: "u-sam", requester: "Sam Reyes", matterLabel: "BHV-0007 · Lease renewal", source: "link", toWork: false, walled: false, sharedUntil: null,
  note: null, status: "pending", outcome: null, createdAt: "2026-12-29T15:00:00Z", decidedAt: null, ...r,
});

function render(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<TooltipProvider>{ui}</TooltipProvider>));
}
const matter = (access: Partial<MatterAccess>) =>
  render(
    <MatterAccessView
      matterId="m1"
      timeZone="America/New_York"
      access={{ access: "team", canDecide: true, shares: [], requests: [], candidates: [{ id: "u-sam", name: "Sam Reyes" }], team: [{ id: "u-dana", name: "Dana Okafor" }], ...access }}
    />,
  );

const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const named = (name: string) => {
  const el = all('button, [role="radio"]').find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
  if (!el) throw new Error(`No control ${name}`);
  return el;
};
const press = (name: string) => act(async () => named(name).click());
/** A select by its name, or by its label's. */
const select = (name: string) => {
  const label = all<HTMLLabelElement>("label").find((l) => l.textContent?.trim() === name);
  const el = label ? document.getElementById(label.htmlFor) : document.querySelector<HTMLElement>(`[role="combobox"][aria-label="${name}"]`);
  if (!el) throw new Error(`No select ${name}`);
  return el;
};
async function pick(name: string, option: string) {
  act(() => void select(name).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const item = all('[role="option"]').find((o) => o.textContent?.trim() === option);
  if (!item) throw new Error(`No option ${option}`);
  await act(async () => void item.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}
const sent = () => accessAction.mock.calls.map(([input]) => input as AccessInput);

describe("sharing a matter", () => {
  it("is to work on it unless they choose view", async () => {
    matter({});
    expect(select("What they can do").textContent).toBe("Can work on it");
    await pick("Person", "Sam Reyes");
    await pick("What they can do", "Can view");
    await press("Share");
    expect(sent()).toEqual([{ op: "share_matter", matter_id: "m1", grantee_id: "u-sam", until: null, level: "viewer" }]);
    expect(notify).toHaveBeenLastCalledWith("Shared with Sam Reyes to view.");
    // The next one starts over.
    expect(select("What they can do").textContent).toBe("Can work on it");
  });

  it("changes what a share lets them do where it stands, and says what's left with them", async () => {
    accessAction.mockResolvedValue({ ok: true, data: { left: 2 } });
    matter({ shares: [share()] });
    await pick("What Sam Reyes can do", "Can view");
    expect(sent()).toEqual([{ op: "set_level", grant_id: "g1", level: "viewer" }]);
    expect(notify).toHaveBeenLastCalledWith("Sam Reyes can only view it now. 2 things are still theirs to do.");
  });

  it("only says it to whoever can't change it", () => {
    matter({ canDecide: false, shares: [share({ level: "viewer" })] });
    expect(all("li")[0]!.textContent).toBe("Sam Reyes · Can view · Until ended · shared by Dana Okafor");
    expect(all('[role="combobox"], button')).toEqual([]);
  });

  it("lists what a view-only colleague is still down to do, and gives the tasks to somebody on the team", async () => {
    accessAction.mockResolvedValue({ ok: true, data: { given: 1 } });
    matter({
      shares: [
        share({
          level: "viewer",
          left: [
            { kind: "task", id: "t1", title: "Pull the exhibits", dueOn: null } as never,
            { kind: "deadline", id: "e1", title: "Answer due", dueOn: "2027-01-11" } as never,
          ],
        }),
      ],
    });
    expect(all("li")[0]!.textContent).toContain("1 open task and 1 deadline are still theirs.");
    await press("Give to somebody else: Sam Reyes's work");
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Pull the exhibits");
    // A deadline is given on from the calendar.
    expect(dialog.querySelector("a")!.getAttribute("href")).toBe("/calendar?date=2027-01-11&event=e1");
    expect((named("Give 1 task") as HTMLButtonElement).disabled).toBe(true);
    await pick("Give the tasks to", "Dana Okafor");
    await press("Give 1 task");
    expect(sent()).toEqual([{ op: "give_tasks", grant_id: "g1", to: "u-dana", task_ids: ["t1"] }]);
    expect(notify).toHaveBeenLastCalledWith("1 task given to Dana Okafor.");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("answering a request", () => {
  it("can let them view it only", async () => {
    accessAction.mockResolvedValue({ ok: true, data: "shared" });
    matter({ requests: [request()] });
    await press("Can view");
    await press("Approve");
    expect(sent()).toEqual([{ op: "decide", request_id: "r1", approve: true, until: null, level: "viewer" }]);
    expect(notify).toHaveBeenLastCalledWith("Approved. They can view the matter now.");
  });

  it("to work on it starts from the day their share ends, with no level to choose", async () => {
    accessAction.mockResolvedValue({ ok: true, data: "shared" });
    matter({ requests: [request({ toWork: true, sharedUntil: "2027-02-01T04:59:59Z" })] });
    expect(all("li")[0]!.textContent).toContain("can view it, and asked to work on it");
    expect(all('[role="radio"]')).toEqual([]);
    await press("Approve");
    expect(sent()).toEqual([{ op: "decide", request_id: "r1", approve: true, until: "2027-01-31", level: "member" }]);
    expect(notify).toHaveBeenLastCalledWith("Approved. They can work on the matter now.");
  });

  it("on a walled matter adds them to its team: no level, no last day", () => {
    matter({ access: "walled", requests: [request({ walled: true })] });
    expect(all('[role="radio"], input')).toEqual([]);
  });
});

describe("the line across the top of what they can only view", () => {
  it("asks for them, and says so once they have", async () => {
    render(<ViewOnlyBanner object="matter" ask="Dana Okafor" request={{ matterId: "m1", asked: false }} />);
    await press("Ask to work on it");
    await press("Send request");
    expect(sent()).toEqual([{ op: "request", matter_id: "m1", note: null }]);
    expect(notify).toHaveBeenLastCalledWith("Asked. The matter's lead will see your request.");
  });

  it("says they asked, with nothing more to press", () => {
    render(<ViewOnlyBanner object="matter" ask="Dana Okafor" request={{ matterId: "m1", asked: true }} />);
    expect(document.body.textContent).toContain("You asked to work on it.");
    expect(all("button")).toEqual([]);
  });

  it("on a client only says who to ask", () => {
    render(<ViewOnlyBanner object="client" ask={null} request={null} />);
    expect(document.body.textContent).toBe("You can view this client. Ask the firm's owner or an admin if you need to work on it.");
    expect(all("button")).toEqual([]);
  });
});
