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

  it("stops short of the top by the element's scroll margin", () => {
    const thread = box("auto", 1500, 600);
    const turn = document.createElement("div");
    turn.style.scrollMarginTop = "24px";
    turn.getBoundingClientRect = () => ({ top: 400, bottom: 700, height: 300 }) as DOMRect;
    thread.getBoundingClientRect = () => ({ top: 50, bottom: 650, height: 600 }) as DOMRect;
    thread.append(turn);
    document.body.append(thread);
    scrollWithin(turn, { block: "start" });
    expect(thread.scrollTo).toHaveBeenLastCalledWith({ top: 400 - 50 - 24, behavior: "auto" });
    // The middle of the view is the middle, margin or not.
    scrollWithin(turn, { block: "center" });
    expect(thread.scrollTo).toHaveBeenLastCalledWith({ top: 400 - 50 - (600 - 300) / 2, behavior: "auto" });
  });

  it("stops under what covers the scroller's top, by its scroll padding", () => {
    const desk = box("auto", 1500, 600);
    desk.style.scrollPaddingTop = "48px";
    desk.getBoundingClientRect = () => ({ top: 50, bottom: 650, height: 600 }) as DOMRect;
    const line = document.createElement("div");
    const at = (top: number) => {
      line.getBoundingClientRect = () => ({ top, bottom: top + 24, height: 24 }) as DOMRect;
    };
    desk.append(line);
    document.body.append(desk);
    at(400);
    scrollWithin(line, { block: "start" });
    expect(desk.scrollTo).toHaveBeenLastCalledWith({ top: 400 - 50 - 48, behavior: "auto" });
    // Inside the scroller, under what covers it.
    Object.defineProperty(desk, "scrollTop", { value: 200 });
    at(60);
    scrollWithin(line, { block: "nearest" });
    expect(desk.scrollTo).toHaveBeenLastCalledWith({ top: 200 + 60 - 50 - 48, behavior: "auto" });
    at(98);
    scrollWithin(line, { block: "nearest" });
    expect(desk.scrollTo).toHaveBeenCalledTimes(2);
  });

  it("goes up in a list laid out from its foot, where the bottom is 0 and up is negative", () => {
    const thread = box("auto", 1500, 600);
    thread.style.display = "flex";
    thread.style.flexDirection = "column-reverse";
    const message = document.createElement("div");
    message.getBoundingClientRect = () => ({ top: -650, bottom: -610, height: 40 }) as DOMRect;
    thread.getBoundingClientRect = () => ({ top: 50, bottom: 650, height: 600 }) as DOMRect;
    thread.append(message);
    document.body.append(thread);
    scrollWithin(message, { block: "center" });
    expect(thread.scrollTo).toHaveBeenLastCalledWith({ top: -700 - (600 - 40) / 2 + 80, behavior: "auto" });
    scrollWithin(message, { block: "nearest" });
    expect(thread.scrollTo).toHaveBeenLastCalledWith({ top: -700, behavior: "auto" });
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
