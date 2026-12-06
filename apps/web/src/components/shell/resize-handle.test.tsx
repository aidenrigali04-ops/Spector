// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { clampWidth, keyWidth, ResizeHandle } from "./resize-handle";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const limits = { min: 320, max: 720, step: 16 };

describe("keyWidth", () => {
  it("grows a right-hand panel with Left and shrinks it with Right", () => {
    expect(keyWidth("ArrowLeft", 400, limits)).toBe(416);
    expect(keyWidth("ArrowRight", 400, limits)).toBe(384);
  });
  it("mirrors for a left-hand panel", () => {
    expect(keyWidth("ArrowLeft", 400, { ...limits, side: "left" })).toBe(384);
    expect(keyWidth("ArrowRight", 400, { ...limits, side: "left" })).toBe(416);
  });
  it("jumps to the limits with Home and End", () => {
    expect(keyWidth("Home", 400, limits)).toBe(320);
    expect(keyWidth("End", 400, limits)).toBe(720);
  });
  it("never steps past a limit", () => {
    expect(keyWidth("ArrowLeft", 715, limits)).toBe(720);
    expect(keyWidth("ArrowRight", 322, limits)).toBe(320);
  });
  it("ignores other keys", () => {
    expect(keyWidth("Enter", 400, limits)).toBeNull();
  });
});

describe("clampWidth", () => {
  it("keeps a width inside the limits and rounds it", () => {
    expect(clampWidth(100, 320, 720)).toBe(320);
    expect(clampWidth(900.4, 320, 720)).toBe(720);
    expect(clampWidth(500.6, 320, 720)).toBe(501);
  });
  it("lets min win when the window is too narrow for both", () => {
    expect(clampWidth(500, 320, 200)).toBe(320);
  });
});

let commits: number[] = [];
let drags: (number | null)[] = [];

function Harness() {
  const [width, setWidth] = useState(400);
  return (
    <ResizeHandle
      label="Resize preview"
      value={width}
      min={320}
      max={720}
      onChange={(w) => {
        commits.push(w);
        setWidth(w);
      }}
      onDrag={(w) => drags.push(w)}
    />
  );
}

describe("ResizeHandle", () => {
  function mount() {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<Harness />));
    return host.querySelector<HTMLElement>('[role="separator"]')!;
  }
  const press = (el: HTMLElement, key: string) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  it("is a focusable vertical separator with its value and limits", () => {
    const handle = mount();
    expect(handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle.getAttribute("aria-label")).toBe("Resize preview");
    expect(handle.getAttribute("aria-valuenow")).toBe("400");
    expect(handle.getAttribute("aria-valuemin")).toBe("320");
    expect(handle.getAttribute("aria-valuemax")).toBe("720");
    expect(handle.tabIndex).toBe(0);
  });

  it("has a 44px grab area around a 1px line that takes no layout width", () => {
    const handle = mount();
    expect(handle.className).toContain("w-11");
    expect(handle.parentElement!.className).toContain("w-px");
  });

  it("follows a drag live and stores the width once, on pointer-up", () => {
    commits = [];
    drags = [];
    const handle = mount();
    const fire = (type: string, clientX: number) =>
      act(() => {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
        Object.defineProperty(e, "pointerId", { value: 1 });
        handle.dispatchEvent(e);
      });
    fire("pointerdown", 500);
    fire("pointermove", 450);
    fire("pointermove", 400);
    expect(handle.getAttribute("aria-valuenow")).toBe("500");
    expect(drags).toEqual([450, 500]);
    expect(commits).toEqual([]);
    fire("pointerup", 400);
    expect(commits).toEqual([500]);
    expect(drags.at(-1)).toBeNull();
    expect(handle.getAttribute("aria-valuenow")).toBe("500");
  });

  it("resizes with the arrow keys, Home and End", () => {
    const handle = mount();
    press(handle, "ArrowLeft");
    expect(handle.getAttribute("aria-valuenow")).toBe("416");
    press(handle, "ArrowRight");
    press(handle, "ArrowRight");
    expect(handle.getAttribute("aria-valuenow")).toBe("384");
    press(handle, "End");
    expect(handle.getAttribute("aria-valuenow")).toBe("720");
    press(handle, "Home");
    expect(handle.getAttribute("aria-valuenow")).toBe("320");
  });
});
