// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollWithin } from "./scroll-within";

function box(overflowY: string, scrollHeight: number, clientHeight: number) {
  const el = document.createElement("div");
  el.style.overflowY = overflowY;
  Object.defineProperty(el, "scrollHeight", { value: scrollHeight });
  Object.defineProperty(el, "clientHeight", { value: clientHeight });
  el.scrollTo = vi.fn() as unknown as typeof el.scrollTo;
  return el;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("scrollWithin", () => {
  it("moves only the nearest scroller, never a clipped frame around it", () => {
    const frame = box("hidden", 2000, 800);
    const thread = box("auto", 1500, 600);
    const turn = document.createElement("div");
    thread.append(turn);
    frame.append(thread);
    document.body.append(frame);
    const intoView = vi.fn();
    turn.scrollIntoView = intoView;
    scrollWithin(turn, { block: "start" });
    expect(thread.scrollTo).toHaveBeenCalledTimes(1);
    expect(frame.scrollTo).not.toHaveBeenCalled();
    expect(intoView).not.toHaveBeenCalled();
  });

  it("does nothing when no ancestor scrolls, or the element has left the page", () => {
    const frame = box("hidden", 2000, 800);
    const turn = document.createElement("div");
    frame.append(turn);
    document.body.append(frame);
    scrollWithin(turn);
    expect(frame.scrollTo).not.toHaveBeenCalled();
    turn.remove();
    scrollWithin(turn);
    scrollWithin(null);
  });
});
