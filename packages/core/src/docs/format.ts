/*
 * The numbers behind the editor's formatting controls: font sizes in points, each paragraph style's
 * size, and the page's zoom. Plain values and arithmetic, so they're tested here and the editor only
 * draws them.
 */

/** Google Docs' font size list, in points. */
export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96] as const;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 96;

const clampSize = (pt: number) => Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, pt));

/** A size typed in the box ("14", "14pt", "10.5"), to the nearest half point and within range; null if it isn't one. */
export function parseFontSize(input: string): number | null {
  const m = /^\s*(\d{1,4}(?:\.\d+)?)\s*(?:pt)?\s*$/i.exec(input);
  if (!m) return null;
  const pt = Number(m[1]);
  if (!Number.isFinite(pt) || pt <= 0) return null;
  return clampSize(Math.round(pt * 2) / 2);
}

/** One point bigger or smaller, as Google Docs' − and + do, within range. */
export function stepFontSize(pt: number, by: 1 | -1): number {
  return clampSize(pt + by);
}

export type NamedStyle = "normal" | "title" | "subtitle" | "heading1" | "heading2" | "heading3";

/** Each paragraph style's size in points: Google Docs' sizes, with Normal text at 12 as a legal document is set. */
export const STYLE_SIZES: Record<NamedStyle, number> = {
  normal: 12,
  title: 26,
  subtitle: 15,
  heading1: 20,
  heading2: 16,
  heading3: 14,
};

/** Google Docs' zoom levels, in percent. */
export const ZOOM_LEVELS = [50, 75, 90, 100, 125, 150, 200] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];
export type Zoom = ZoomLevel | "fit";

/** A remembered zoom; anything else is 100%. */
export function parseZoom(stored: unknown): Zoom {
  if (stored === "fit") return "fit";
  const n = Number(stored);
  return (ZOOM_LEVELS as readonly number[]).includes(n) && stored !== null && stored !== ""
    ? (n as ZoomLevel)
    : 100;
}

export function zoomLabel(zoom: Zoom): string {
  return zoom === "fit" ? "Fit" : `${zoom}%`;
}

/** The scale at which the page's width (with the desk's padding) fills the room there is: 50% to 200%. */
export function fitZoom(available: number, pageWidth: number, padding: number): number {
  if (!(available > 0) || !(pageWidth > 0)) return 1;
  const scale = (available - padding) / pageWidth;
  return Math.min(2, Math.max(0.5, Math.round(scale * 1000) / 1000));
}
