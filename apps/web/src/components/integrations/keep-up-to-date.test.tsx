// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeepUpToDate, ToolUpdates } from "@/lib/integrations/tools";
import { differingLine, KeepUpToDateSwitch, updatesLine } from "./keep-up-to-date";

const off: KeepUpToDate = { on: false, stopped: null, checkedAt: null, changed: 0, waiting: null, differing: null };
const updates = { read: vi.fn<ToolUpdates["read"]>(), keep: vi.fn<ToolUpdates["keep"]>(), look: vi.fn<ToolUpdates["look"]>() };

let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  for (const f of Object.values(updates)) f.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});
const show = (now: KeepUpToDate | null, connected = true) => {
  updates.read.mockResolvedValue(now);
  return act(async () => root.render(<KeepUpToDateSwitch tool="HubSpot" updates={updates} connected={connected} />));
};
const flip = () => document.querySelector<HTMLButtonElement>('[role="switch"]')!;
const line = () => document.querySelector('[role="status"]')!.textContent;
const press = (el: HTMLElement) => act(async () => el.click());

describe("keeping what came from a tool up to date", () => {
  it("isn't offered until something has been brought in", async () => {
    await show(null);
    expect(document.body.textContent).toBe("");
  });

  it("is off until they turn it on, and then looks at once", async () => {
    await show(off);
    expect([flip().getAttribute("aria-checked"), line()]).toEqual(["false", ""]);
    expect(document.body.textContent).toContain("unless someone has changed them in Spector");
    expect(document.body.textContent).not.toContain("Check now");
    const on = { ...off, on: true };
    updates.keep.mockResolvedValue({ ok: true, now: on });
    updates.look.mockResolvedValue({ ok: true, now: { ...on, checkedAt: new Date().toISOString(), changed: 3 } });
    await press(flip());
    expect(updates.keep.mock.calls).toEqual([[true]]);
    expect(updates.look).toHaveBeenCalledTimes(1);
    expect([flip().getAttribute("aria-checked"), line()]).toEqual(["true", "Checked a moment ago. 3 records were updated. Spector checks when you open Clients, at most once an hour."]);
    updates.keep.mockResolvedValue({ ok: true, now: off });
    await press(flip());
    expect([updates.keep.mock.lastCall, flip().getAttribute("aria-checked"), updates.look.mock.calls.length]).toEqual([[false], "false", 1]);
  });

  it("stays off when a colleague's is on, and names them; and says when it didn't work", async () => {
    await show(off);
    updates.keep.mockResolvedValue({ ok: false, keeper: "Dana Marrow" });
    await press(flip());
    expect([flip().getAttribute("aria-checked"), line()]).toEqual(["false", "Dana Marrow already keeps this HubSpot account up to date for the firm."]);
    updates.keep.mockRejectedValue(new Error("offline"));
    await press(flip());
    expect(line()).toBe("That wasn't saved. Try again in a moment.");
  });

  it("carries on by itself once they've connected again, and not before", async () => {
    const stopped: KeepUpToDate = { ...off, on: true, stopped: "expired" };
    await show(stopped, false);
    expect(line()).toBe("Changes have stopped coming in. They carry on once HubSpot is connected again.");
    expect(updates.look).not.toHaveBeenCalled();
    updates.look.mockResolvedValue({ ok: true, now: { ...off, on: true, checkedAt: new Date().toISOString() } });
    await show(stopped);
    expect(updates.look).toHaveBeenCalledTimes(1);
    expect(line()).toContain("Nothing needed updating.");
  });

  it("says what's new there, which waits for them", async () => {
    await show({ ...off, on: true, checkedAt: new Date().toISOString(), waiting: "2 companies and 5 contacts" });
    expect(line()).toContain("New in HubSpot since you last brought some in: 2 companies and 5 contacts.");
    updates.look.mockResolvedValue({ ok: true, now: { ...off, on: true, checkedAt: new Date().toISOString() } });
    await press([...document.querySelectorAll("button")].find((b) => b.textContent === "Check now")!);
    expect(line()).not.toContain("New in HubSpot");
  });

  it("counts the details that differ, and opens the list of them, whether or not it's on", async () => {
    await show({ ...off, differing: { n: 1, more: false } });
    expect(line()).toBe("1 detail here isn't what HubSpot has. Choose which to keep");
    expect(document.querySelector("[role=status] a")?.getAttribute("href")).toBe("/clients/data-quality?show=hubspot");
    expect(differingLine("HubSpot", { n: 2400, more: true })).toBe("At least 2,400 details here aren't what HubSpot has.");
  });

  it("says why it isn't running", () => {
    const said = (now: Partial<KeepUpToDate>) => updatesLine("HubSpot", { ...off, ...now }, new Date("2026-12-29T15:00:00Z"), "UTC");
    expect(said({})).toBe("");
    expect(said({ on: true })).toBe("Spector checks when you open Clients, at most once an hour.");
    expect(said({ on: true, checkedAt: "2026-12-29T14:20:00Z", changed: 1 })).toMatch(/^Checked 40 minutes ago\. 1 record was updated\./);
    expect(said({ stopped: "colleague" })).toContain("a colleague keeps this HubSpot account up to date now");
    expect(said({ on: true, stopped: "other_account" })).toContain("a different HubSpot account is connected now");
  });
});
