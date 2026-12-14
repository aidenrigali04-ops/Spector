import { afterEach, describe, expect, it, vi } from "vitest";
import { browserBus, leaseTabs, TAB_GONE_MS, type TabBus, type TabNote } from "./lease-tabs";

/*
 * A person's tabs on one document, so that one leaving doesn't let go of the lease another is using. The tabs
 * talk over a stand-in for BroadcastChannel that, like it, never hands a tab its own notes.
 */

/** One browser's tabs: each call is a new tab's end of the channel. */
function browser() {
  const ends = new Set<(note: TabNote) => void>();
  return (): TabBus => {
    let mine: ((note: TabNote) => void) | null = null;
    return {
      post: (note) => {
        for (const end of [...ends]) if (end !== mine) end(note);
      },
      listen: (on) => {
        mine = on;
        ends.add(on);
      },
      close: () => {
        if (mine) ends.delete(mine);
      },
    };
  };
}

const DOC = "d0c00000-0000-4000-8000-000000000001";
const OTHER_DOC = "d0c00000-0000-4000-8000-000000000002";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a person's tabs on one document", () => {
  it("a tab alone may let the lease go; with another tab of the document open, neither does", () => {
    const bus = browser();
    const first = leaseTabs(DOC, bus());
    first.here();
    expect(first.othersHere()).toBe(false);

    // A second tab opens: the first hears it, and answers, so each knows the other at once.
    const second = leaseTabs(DOC, bus());
    second.here();
    expect(first.othersHere()).toBe(true);
    expect(second.othersHere()).toBe(true);
  });

  it("a tab that leaves says so, and the one left is alone again", () => {
    const bus = browser();
    const first = leaseTabs(DOC, bus());
    const second = leaseTabs(DOC, bus());
    first.here();
    second.here();
    second.gone();
    second.close();
    expect(first.othersHere()).toBe(false);
    // Back from the back-forward cache, it says it's here again.
    const again = leaseTabs(DOC, bus());
    again.here();
    expect(first.othersHere()).toBe(true);
  });

  it("tabs on another document don't count", () => {
    const bus = browser();
    const first = leaseTabs(DOC, bus());
    const elsewhere = leaseTabs(OTHER_DOC, bus());
    first.here();
    elsewhere.here();
    expect(first.othersHere()).toBe(false);
    expect(elsewhere.othersHere()).toBe(false);
  });

  it("a tab not heard from for a lease and a poll is gone (it crashed); one still polling stays", () => {
    const bus = browser();
    let now = 1_000_000;
    const clock = () => now;
    const first = leaseTabs(DOC, bus(), clock);
    const second = leaseTabs(DOC, bus(), clock);
    first.here();
    second.here();
    now += TAB_GONE_MS - 1;
    expect(first.othersHere()).toBe(true);
    second.here();
    now += TAB_GONE_MS - 1;
    expect(first.othersHere()).toBe(true);
    now += 2;
    expect(first.othersHere()).toBe(false);
  });

  it("without BroadcastChannel every tab is alone", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    expect(browserBus()).toBeNull();
    const tab = leaseTabs(DOC, null);
    tab.here();
    expect(tab.othersHere()).toBe(false);
  });
});
