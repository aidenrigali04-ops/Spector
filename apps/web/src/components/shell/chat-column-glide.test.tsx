// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ChatColumn, COMPOSER_GLIDE_MS } from "./chat-column";

/** The composer glides from the centre to the bottom as a conversation starts: never a jump (owner, 2026-12-08). */

let reduced = false;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = ((query: string) => ({ matches: reduced && query.includes("reduce"), media: query })) as unknown as typeof window.matchMedia;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  reduced = false;
});

/** Mounts a column; the dock reads 400 px from the top while centred and 900 px once docked. */
function setup() {
  const animate = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const draw = (empty: boolean) =>
    act(() => root!.render(<ChatColumn empty={empty} composer={<textarea aria-label="Ask" />}>{empty ? null : <p>Q?</p>}</ChatColumn>));
  draw(true);
  const dock = () => document.querySelector<HTMLElement>("[data-composer-dock]")!;
  const place = (top: number) => {
    dock().getBoundingClientRect = () => ({ top }) as DOMRect;
    dock().animate = animate;
  };
  return { draw, dock, place, animate };
}

describe("ChatColumn: the composer's move to the bottom", () => {
  it("glides from where it was centred when a send there starts the conversation", () => {
    const { draw, dock, place, animate } = setup();
    place(400);
    act(() => void dock().querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    const el = dock();
    el.getBoundingClientRect = () => ({ top: 900 }) as DOMRect;
    draw(false);
    expect(dock()).toBe(el);
    expect(animate).toHaveBeenCalledWith([{ transform: "translateY(-500px)" }, { transform: "translateY(0)" }], expect.objectContaining({ duration: COMPOSER_GLIDE_MS }));
  });

  it("doesn't move for typing alone, nor for a reader who asked for reduced motion", () => {
    const first = setup();
    first.place(400);
    act(() => void first.dock().querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true })));
    first.draw(false);
    expect(first.animate).not.toHaveBeenCalled();
    act(() => root?.unmount());

    reduced = true;
    const second = setup();
    second.place(400);
    act(() => void second.dock().querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    second.draw(false);
    expect(second.animate).not.toHaveBeenCalled();
  });
});
