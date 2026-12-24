/*
 * "Bar admission verified", as a picture for a lawyer's own website (S25). A picture on another site can't bring a
 * typeface, so the words are Arial, or whatever that computer has in its place, set to the width Arial would take.
 */

/** Arial's widths, in thousandths of the size: enough of it for the name of any state. */
const WIDTHS = new Map(
  ([[222, "ijl"], [278, " ,.Ift"], [333, "r-"], [500, "Jcksvxyz"], [556, "Labdeghnopqu0123456789"], [611, "FTZ"], [667, "ABEKPSVXY"], [722, "CDHNRUw"], [778, "GOQ"], [833, "Mm"], [944, "W"]] as const).flatMap(
    ([width, letters]) => [...letters].map((l) => [l, width] as const),
  ),
);
/** Bold is a little wider all through. */
const wide = (text: string, size: number, bold = false) => ([...text].reduce((sum, l) => sum + (WIDTHS.get(l) ?? 600), 0) / 1000) * size * (bold ? 1.075 : 1);

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const BADGE_HEIGHT = 52;
export const BADGE_TITLE = "Bar admission verified";

/** The second line: "New York and New Jersey, by Spector", or how many states once there are more than three. */
export const badgeLine = (states: readonly string[], list: (codes: string[]) => string) => `${states.length > 3 ? `${states.length} states` : list([...states])}, by Spector`;

export function badgeSvg(line: string): string {
  const [a, b] = [wide(BADGE_TITLE, 14, true), wide(line, 12)];
  const width = Math.ceil(50 + Math.max(a, b) + 14);
  const text = (words: string, y: number, size: number, weight: number, color: string, length: number) =>
    `<text x="50" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" textLength="${length.toFixed(1)}" lengthAdjust="spacingAndGlyphs">${xml(words)}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${BADGE_HEIGHT}" viewBox="0 0 ${width} ${BADGE_HEIGHT}" role="img" aria-label="${xml(`${BADGE_TITLE}: ${line}`)}">`,
    `<rect x=".5" y=".5" width="${width - 1}" height="${BADGE_HEIGHT - 1}" rx="7.5" fill="#fff" stroke="#d0d5dd"/>`,
    `<rect x="12" y="13" width="26" height="26" rx="6" fill="#2457f5"/><path d="m19 26.4 4.3 4.3 8-8.9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<g font-family="Arial, Helvetica, sans-serif">${text(BADGE_TITLE, 23, 14, 700, "#101828", a)}${text(line, 39, 12, 400, "#475467", b)}</g>`,
    "</svg>",
  ].join("");
}

/** What shows once there's nothing to vouch for: no picture at all, rather than a broken one. */
export const NO_BADGE = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
