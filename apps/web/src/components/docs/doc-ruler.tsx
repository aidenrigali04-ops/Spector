"use client";

import {
  markerPosition,
  markerRange,
  moveMarker,
  PX_PER_INCH,
  RULER_STEP,
  type IndentMarker,
  type IndentPatch,
  type Indents,
  type PageBox,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { indentableBlocks, indentsOf } from "./indents";
import { RULER_HEIGHT, RulerTrack, SCALE_HEIGHT, SCALE_TOP } from "./ruler-track";

/*
 * Google Docs' ruler, over the page: the margins shaded, and the indents of the paragraph the
 * selection starts in as three markers: the first line (a bar), the left indent (a triangle under
 * it) and the right indent (a triangle at the right). Dragging one shows a guide down the page and
 * sets the indent where it's let go, on every paragraph in the selection, as one undo step; the text
 * keeps the keyboard. Each marker is a slider: Tab reaches it, the arrows move it an eighth of an
 * inch (one undo step a press), Home and End to its ends. Its value is its place on the ruler from
 * the left margin, in inches; the right indent also says how far it is from the right margin. List
 * items aren't moved here (their list indents them), so in a list the markers step aside.
 */

const MARKERS: { marker: IndentMarker; label: string; row: 0 | 1 }[] = [
  { marker: "firstLine", label: "First line indent", row: 0 },
  { marker: "left", label: "Left indent", row: 1 },
  { marker: "right", label: "Right indent", row: 1 },
];

const tidy = (inches: number) => Math.round(inches * 1000) / 1000;
const inchesText = (inches: number) => `${tidy(inches)} ${tidy(inches) === 1 ? "inch" : "inches"}`;

/** What a marker's value means, said in words. */
function valueText(
  marker: IndentMarker,
  indents: Indents,
  position: number,
  textWidth: number,
): string {
  if (marker === "right") return `${inchesText(textWidth - position)} from the right margin`;
  return `${inchesText(position)} from the left margin`;
}

/** The indents of the first paragraph in the selection that has its own (null in a list), as text so the store can compare it. */
function readIndents(editor: Editor | null): string {
  if (!editor || editor.isDestroyed) return "";
  const first = indentableBlocks(editor.state)[0];
  return first ? JSON.stringify(indentsOf(first.node.attrs)) : "";
}

/** The selection's indents, as they change. */
function useSelectedIndents(editor: Editor | null): Indents | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!editor) return () => undefined;
      editor.on("transaction", onChange);
      return () => void editor.off("transaction", onChange);
    },
    [editor],
  );
  const text = useSyncExternalStore(
    subscribe,
    () => readIndents(editor),
    () => "",
  );
  return text ? (JSON.parse(text) as Indents) : null;
}

/** What a marker moved to sets on every paragraph in the selection. */
function patchFor(marker: IndentMarker, moved: Indents): IndentPatch {
  if (marker === "left") return { left: moved.left };
  if (marker === "firstLine") return { firstLine: moved.left + moved.firstLine };
  return { right: moved.right };
}

export interface DocRulerProps {
  editor: Editor | null;
  box: PageBox;
  scale: number;
  /** How wide the text is, in inches. */
  textWidth: number;
  /** False in the trash or after a newer save elsewhere: the markers show, but don't move. */
  editable: boolean;
}

export function DocRuler({ editor, box, scale, textWidth, editable }: DocRulerProps) {
  const indents = useSelectedIndents(editor);
  // A marker being dragged, and where it is now (in inches from the left margin).
  const [drag, setDrag] = useState<{ marker: IndentMarker; position: number } | null>(null);
  const start = useRef<{
    marker: IndentMarker;
    pointerX: number;
    from: number;
    indents: Indents;
    position: number;
  } | null>(null);

  const apply = useCallback(
    (marker: IndentMarker, from: Indents, position: number) => {
      if (!editor || editor.isDestroyed) return;
      const moved = moveMarker(from, marker, position, textWidth);
      if (markerPosition(moved, marker, textWidth) === markerPosition(from, marker, textWidth))
        return;
      editor.commands.setIndents(patchFor(marker, moved));
    },
    [editor, textWidth],
  );

  // Escape while dragging puts the marker back.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      start.current = null;
      setDrag(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drag]);

  const live = editable && Boolean(indents);
  const toX = (inches: number) => (box.margins.left + inches * PX_PER_INCH) * scale;

  return (
    <RulerTrack box={box} scale={scale}>
      {indents ? (
        <div role="group" aria-label="Ruler" className="absolute inset-0">
          {MARKERS.map(({ marker, label, row }) => {
            const position =
              drag?.marker === marker ? drag.position : markerPosition(indents, marker, textWidth);
            const { min, max } = markerRange(indents, marker, textWidth);
            return (
              <div
                key={marker}
                role="slider"
                aria-label={label}
                aria-orientation="horizontal"
                aria-valuenow={tidy(position)}
                aria-valuemin={tidy(min)}
                aria-valuemax={tidy(max)}
                aria-valuetext={valueText(marker, indents, position, textWidth)}
                aria-disabled={live ? undefined : true}
                tabIndex={live ? 0 : -1}
                className={clsx(
                  "absolute flex size-6 -translate-x-1/2 touch-none justify-center rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-cta",
                  row === 0 ? "items-end pb-[2px]" : "items-start",
                  live ? "cursor-ew-resize" : "cursor-default",
                )}
                style={{ left: toX(position), top: row === 0 ? 0 : SCALE_TOP + SCALE_HEIGHT / 2 }}
                // The text keeps the keyboard and its selection while a marker is dragged.
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (!live || e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const from = markerPosition(indents, marker, textWidth);
                  start.current = { marker, pointerX: e.clientX, from, indents, position: from };
                  setDrag({ marker, position: from });
                }}
                onPointerMove={(e) => {
                  const s = start.current;
                  if (!s || s.marker !== marker) return;
                  const moved = moveMarker(
                    s.indents,
                    marker,
                    s.from + (e.clientX - s.pointerX) / (PX_PER_INCH * scale),
                    textWidth,
                  );
                  s.position = markerPosition(moved, marker, textWidth);
                  setDrag({ marker, position: s.position });
                }}
                onPointerUp={() => {
                  const s = start.current;
                  start.current = null;
                  setDrag(null);
                  if (s && s.marker === marker) apply(marker, s.indents, s.position);
                }}
                onPointerCancel={() => {
                  start.current = null;
                  setDrag(null);
                }}
                onKeyDown={(e) => {
                  if (!live || e.altKey || e.ctrlKey || e.metaKey) return;
                  const now = markerPosition(indents, marker, textWidth);
                  const to =
                    e.key === "ArrowRight" || e.key === "ArrowUp"
                      ? now + RULER_STEP
                      : e.key === "ArrowLeft" || e.key === "ArrowDown"
                        ? now - RULER_STEP
                        : e.key === "Home"
                          ? min
                          : e.key === "End"
                            ? max
                            : null;
                  if (to === null) return;
                  e.preventDefault();
                  apply(marker, indents, to);
                }}
              >
                {row === 0 ? (
                  <span
                    aria-hidden
                    className={clsx(
                      "block h-[5px] w-[11px] rounded-[1px]",
                      live ? "bg-cta" : "bg-faint",
                    )}
                  />
                ) : (
                  <span
                    aria-hidden
                    className={clsx(
                      "block h-[7px] w-[11px] [clip-path:polygon(0_0,100%_0,50%_100%)]",
                      live ? "bg-cta" : "bg-faint",
                    )}
                  />
                )}
              </div>
            );
          })}
          {drag ? (
            <div
              aria-hidden
              className="pointer-events-none absolute h-screen border-l border-dashed border-cta"
              style={{ left: toX(drag.position), top: RULER_HEIGHT - SCALE_TOP }}
            />
          ) : null}
        </div>
      ) : null}
    </RulerTrack>
  );
}
