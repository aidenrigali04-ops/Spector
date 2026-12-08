import type { DocJSON } from "./build";

/*
 * A paragraph's indents, as Google Docs keeps them and its ruler moves them: the left indent, the
 * first line (relative to the left indent, so negative is a hanging indent) and the right indent, in
 * inches, each a whole number of eighths, because the ruler moves in eighths. Increase and Decrease
 * indent move the left indent to the next or previous half-inch stop. Every change leaves the line
 * at least half an inch wide and never puts the first line left of the margin.
 */

export interface Indents {
  /** From the left margin. */
  left: number;
  /** From the left indent: negative hangs the first line out to the left. */
  firstLine: number;
  /** From the right margin. */
  right: number;
}

export type IndentMarker = "left" | "firstLine" | "right";

export const NO_INDENTS: Indents = { left: 0, firstLine: 0, right: 0 };
/** The ruler's step: an eighth of an inch. */
export const RULER_STEP = 0.125;
/** Increase and Decrease indent's stops: every half inch. */
export const INDENT_STOP = 0.5;
/** As far in as Increase indent goes. */
export const MAX_INDENT = 6;
/** The narrowest a line gets between the indents. */
export const MIN_LINE = 0.5;
/** No stored indent is believed past this, either way. */
const LIMIT = 20;

/** −0 and NaN as 0, so values compare as people read them. */
const clean = (n: number) => n || 0;
/** To the nearest eighth. */
const snap = (inches: number) => clean(Math.round(inches / RULER_STEP) * RULER_STEP);
/** Down to an eighth (with a hair of slack for the float), so a limit is never passed. */
const floor8 = (inches: number) => clean(Math.floor(inches / RULER_STEP + 1e-9) * RULER_STEP);
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** A stored indent in inches, to the nearest eighth; negative only where `signed` (the first line). */
export function indentInches(value: unknown, signed = false): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(n)) return 0;
  return snap(clamp(n, signed ? -LIMIT : 0, LIMIT));
}

/** Where the line may reach from the left margin, before the right indent's half inch. */
const reach = (right: number, textWidth: number) => floor8(textWidth - MIN_LINE - right);
/** The most the right indent may be, with the line reaching this far from the left margin. */
const rightMost = (leftmost: number, textWidth: number) =>
  Math.max(0, floor8(textWidth - MIN_LINE - leftmost));

/**
 * Brings indents within the text: the first line at or right of the margin, and at least half an
 * inch of line. When the left side and the right indent collide, `keep` says which stays: what was
 * just moved.
 */
export function fitIndents(
  indents: Indents,
  textWidth: number,
  keep: "left" | "right" = "left",
): Indents {
  let left = Math.max(0, snap(indents.left));
  let first = Math.max(0, snap(indents.left + indents.firstLine));
  let right = Math.max(0, snap(indents.right));
  // The side that stays gives way only when the text is too narrow for it alone.
  if (keep === "left") right = Math.min(right, rightMost(Math.max(left, first), textWidth));
  else right = Math.min(right, rightMost(0, textWidth));
  const limit = Math.max(0, reach(right, textWidth));
  left = Math.min(left, limit);
  first = Math.min(first, limit);
  return { left: clean(left), firstLine: clean(first - left), right: clean(right) };
}

/** Increase (1) or Decrease (−1) indent: the left indent to the next or previous half-inch stop. */
export function nextIndentStop(indents: Indents, by: 1 | -1, textWidth: number): Indents {
  const { left, firstLine, right } = indents;
  if (by === 1) {
    const next = (Math.floor(left / INDENT_STOP + 1e-9) + 1) * INDENT_STOP;
    const cap = Math.min(MAX_INDENT, reach(right, textWidth) - Math.max(0, firstLine));
    return next > cap ? indents : { left: next, firstLine, right };
  }
  if (left <= 0) return indents;
  const previous = Math.max(0, (Math.ceil(left / INDENT_STOP - 1e-9) - 1) * INDENT_STOP);
  return { left: previous, firstLine: clean(Math.max(firstLine, 0 - previous)), right };
}

/** A marker's place on the ruler, in inches from the left margin. */
export function markerPosition(indents: Indents, marker: IndentMarker, textWidth: number): number {
  if (marker === "left") return indents.left;
  if (marker === "firstLine") return clean(indents.left + indents.firstLine);
  return clean(Math.round((textWidth - indents.right) * 1e6) / 1e6);
}

/** How far a marker may go, as places from the left margin. */
export function markerRange(
  indents: Indents,
  marker: IndentMarker,
  textWidth: number,
): { min: number; max: number } {
  const { left, firstLine, right } = indents;
  if (marker === "left") {
    const min = Math.max(0, 0 - firstLine);
    return {
      min: clean(min),
      max: clean(Math.max(min, reach(right, textWidth) - Math.max(0, firstLine))),
    };
  }
  if (marker === "firstLine") return { min: 0, max: Math.max(0, reach(right, textWidth)) };
  const most = rightMost(Math.max(left, left + firstLine), textWidth);
  return {
    min: markerPosition({ left, firstLine, right: most }, "right", textWidth),
    max: textWidth,
  };
}

/** A marker moved to a place (in inches from the left margin), snapped to an eighth and kept in range. */
export function moveMarker(
  indents: Indents,
  marker: IndentMarker,
  position: number,
  textWidth: number,
): Indents {
  const { min, max } = markerRange(indents, marker, textWidth);
  if (marker === "left") return { ...indents, left: clamp(snap(position), min, floor8(max)) };
  if (marker === "firstLine")
    return { ...indents, firstLine: clean(clamp(snap(position), min, max) - indents.left) };
  return {
    ...indents,
    right: clamp(
      snap(textWidth - position),
      0,
      rightMost(Math.max(indents.left, indents.left + indents.firstLine), textWidth),
    ),
  };
}

/** What a ruler move sets on every paragraph in the selection: the left indent, the first line's place, or the right indent. */
export type IndentPatch = { left: number } | { firstLine: number } | { right: number };

/** A move made on the first paragraph, applied to another: what was moved is set, the rest is the paragraph's own. */
export function applyIndentPatch(indents: Indents, patch: IndentPatch, textWidth: number): Indents {
  if ("left" in patch) {
    const left = Math.max(0, patch.left);
    return fitIndents(
      { left, firstLine: Math.max(indents.firstLine, 0 - left), right: indents.right },
      textWidth,
      "left",
    );
  }
  if ("firstLine" in patch)
    return fitIndents(
      { ...indents, firstLine: Math.max(0, patch.firstLine) - indents.left },
      textWidth,
      "left",
    );
  return fitIndents({ ...indents, right: patch.right }, textWidth, "right");
}

/* ───────────────────────────── the first editor's indents ───────────────────────────── */

/**
 * The first editor kept a left indent as `indent`, a number of half-inch steps. Those become
 * `indentLeft` in inches, and `indent` goes. A document with none is returned as it is.
 */
export function upgradeLegacyIndents(doc: DocJSON): DocJSON {
  let changed = false;
  const visit = (node: DocJSON): DocJSON => {
    let next = node;
    if (node.attrs && "indent" in node.attrs) {
      const { indent, ...rest } = node.attrs;
      const steps =
        typeof indent === "number" && Number.isFinite(indent) ? Math.max(0, Math.round(indent)) : 0;
      const attrs =
        steps > 0 && !("indentLeft" in rest)
          ? { ...rest, indentLeft: Math.min(MAX_INDENT, steps * INDENT_STOP) }
          : rest;
      next = { ...node, attrs };
      changed = true;
    }
    if (node.content) {
      const content = node.content.map(visit);
      if (content.some((child, i) => child !== node.content![i])) next = { ...next, content };
    }
    return next;
  };
  const upgraded = visit(doc);
  return changed ? upgraded : doc;
}
