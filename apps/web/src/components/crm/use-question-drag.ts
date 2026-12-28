"use client";

import type { QuestionType } from "@spector/core/intake";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

/*
 * Dragging a question into a form, or to another place in it. It follows the pointer, so a finger works as a mouse does. A
 * line shows where it lands; let go off the form, or with Esc, nothing moves. The keyboard has a button for each of these.
 */

export type Carried = { add: QuestionType } | { move: string };
export interface Drag {
  what: Carried;
  x: number;
  y: number;
  /** Before which question it would land, as they stand; null off the form. */
  spot: number | null;
}

/** How far a pointer goes before a press is a drag. */
const SLACK = 5;
/** How near the edge of what scrolls the page follows. */
const EDGE = 64;

/** `list`: what holds the questions, each marked data-question. `drop`: what was let go of, and where. */
export function useQuestionDrag(list: RefObject<HTMLElement | null>, drop: (what: Carried, spot: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const ended = useRef<(() => void) | null>(null);
  const dropped = useRef(drop);
  useEffect(() => {
    dropped.current = drop;
  }, [drop]);
  useEffect(() => () => ended.current?.(), []);

  const grab = useCallback(
    (what: Carried, e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !e.isPrimary) return;
      ended.current?.();
      const from = { x: e.clientX, y: e.clientY };
      const pointer = e.pointerId;
      const grip = e.currentTarget;
      let now: Drag | null = null;
      let frame = 0;

      const spotAt = (x: number, y: number): number | null => {
        const box = list.current?.getBoundingClientRect();
        if (!list.current || !box || x < box.left || x > box.right || y < box.top - EDGE || y > box.bottom + EDGE) return null;
        const items = [...list.current.querySelectorAll<HTMLElement>("[data-question]")];
        const under = items.findIndex((item) => {
          const b = item.getBoundingClientRect();
          return y < b.top + b.height / 2;
        });
        return under < 0 ? items.length : under;
      };
      const at = (x: number, y: number) => {
        now = { what, x, y, spot: spotAt(x, y) };
        setDrag(now);
      };
      const follow = () => {
        const scroller = list.current?.closest(".scroll-quiet");
        if (now && scroller && now.spot !== null) {
          const b = scroller.getBoundingClientRect();
          const by = now.y < b.top + EDGE ? now.y - b.top - EDGE : now.y > b.bottom - EDGE ? now.y - b.bottom + EDGE : 0;
          if (by) {
            scroller.scrollBy(0, by / 5);
            at(now.x, now.y);
          }
        }
        frame = requestAnimationFrame(follow);
      };
      const move = (m: PointerEvent) => {
        if (m.pointerId !== pointer) return;
        if (!now) {
          if (Math.hypot(m.clientX - from.x, m.clientY - from.y) < SLACK) return;
          document.body.style.setProperty("cursor", "grabbing");
          frame = requestAnimationFrame(follow);
        }
        m.preventDefault();
        at(m.clientX, m.clientY);
      };
      const end = () => {
        cancelAnimationFrame(frame);
        document.body.style.removeProperty("cursor");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", end);
        window.removeEventListener("keydown", key, true);
        ended.current = null;
        setDrag(null);
      };
      const up = (u: PointerEvent) => {
        if (u.pointerId !== pointer) return;
        const landed = now;
        end();
        if (!landed) return;
        // The click that comes with letting go isn't a press of the button it began on.
        const swallow = (c: MouseEvent) => (c.preventDefault(), c.stopPropagation());
        grip.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => grip.removeEventListener("click", swallow, true));
        if (landed.spot !== null) dropped.current(what, landed.spot);
      };
      const key = (k: KeyboardEvent) => {
        if (k.key !== "Escape" || !now) return;
        k.preventDefault();
        k.stopPropagation();
        end();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", end);
      window.addEventListener("keydown", key, true);
      ended.current = end;
    },
    [list],
  );
  return { drag, grab };
}
