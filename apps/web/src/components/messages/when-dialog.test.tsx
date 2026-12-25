// @vitest-environment jsdom
import { pauseChoices } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TitleCount } from "./title-count";
import { setWaiting } from "./waiting";
import { WhenDialog } from "./when-dialog";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root;
beforeEach(() => {
  // A Wednesday morning in New York.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim().startsWith(name))!;
const field = (name: string) => document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent === name)!.htmlFor) as HTMLInputElement;
const type = (name: string, value: string) =>
  act(async () => {
    const el = field(name);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("asking for a time", () => {
  const onSet = vi.fn();
  const onClose = vi.fn();
  beforeEach(async () => {
    onSet.mockClear();
    onClose.mockClear();
    await act(async () => root.render(<WhenDialog title="Pause notifications" description="Until when?" choices={(now) => pauseChoices(now, "America/New_York")} action="Pause" clear="Resume now" timeZone="America/New_York" onSet={onSet} onClose={onClose} />));
  });

  it("takes a usual one at once, and says when one that's a while from now is", async () => {
    const [first] = pauseChoices(new Date(), "America/New_York");
    expect(button(first!.label).textContent).toMatch(/\d:\d\d [AP]M$/);
    await act(async () => button(first!.label).click());
    expect(onSet).toHaveBeenCalledExactlyOnceWith(first!.at);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("takes one of your own, in the firm's time, unless it has passed", async () => {
    expect(button("Pause").disabled).toBe(true);
    await type("Date", "2026-12-23");
    await type("Time", "09:30");
    expect(document.body.textContent).toContain("Pick a time that hasn’t passed.");
    expect(button("Pause").disabled).toBe(true);
    await type("Time", "10:30");
    expect(document.body.textContent).not.toContain("hasn’t passed");
    await act(async () => button("Pause").click());
    expect(new Date(onSet.mock.calls[0]![0] as string).toISOString()).toBe("2026-12-23T15:30:00.000Z");
  });

  it("takes back the one there is", async () => {
    await act(async () => button("Resume now").click());
    expect(onSet).toHaveBeenCalledExactlyOnceWith(null);
  });
});

describe("the tab's title", () => {
  /** A page's title is written after it's shown; what watches it is told a moment later. */
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

  it("counts what waits for you, over whichever page is open, and is the page's own again after", async () => {
    document.title = "#bellhaven · Spector";
    await act(async () => root.render(<TitleCount />));
    expect(document.title).toBe("#bellhaven · Spector");
    act(() => setWaiting(3));
    expect(document.title).toBe("(3) #bellhaven · Spector");
    document.title = "Threads · Spector";
    await settle();
    expect(document.title).toBe("(3) Threads · Spector");
    act(() => setWaiting(120));
    expect(document.title).toBe("(99+) Threads · Spector");
    act(() => setWaiting(0));
    expect(document.title).toBe("Threads · Spector");
  });

  it("is the page's own once Messages is left", async () => {
    document.title = "Later · Spector";
    act(() => setWaiting(1));
    await act(async () => root.render(<TitleCount />));
    expect(document.title).toBe("(1) Later · Spector");
    await act(async () => root.render(null));
    expect(document.title).toBe("Later · Spector");
    act(() => setWaiting(0));
  });
});
