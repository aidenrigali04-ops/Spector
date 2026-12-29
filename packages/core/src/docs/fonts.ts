/*
 * The fonts and colors the toolbar offers, and the only ones a paragraph style may hold (styles.ts).
 * Fonts: Google Docs' everyday list, kept to what renders with nothing new to load: the app's own two
 * (Source Serif 4 is the page's font, so choosing it takes any other font off) and the fonts every
 * computer has. Colors: Google Docs' palette, by its names.
 */

export interface DocFont {
  label: string;
  /** What's stored on the text (CSS font-family); null is the page's own font. */
  value: string | null;
  /** How the menu draws its name. */
  css: string;
}

export const PAGE_FONT_LABEL = "Source Serif 4";
/** The page's own font, set on text whose paragraph style has another; elsewhere no font on the text says it. */
export const PAGE_FONT_FAMILY = "var(--font-serif)";

export const FONTS: readonly DocFont[] = [
  { label: "Arial", value: "Arial", css: "Arial, sans-serif" },
  { label: "Courier New", value: "Courier New", css: "'Courier New', monospace" },
  { label: "Georgia", value: "Georgia", css: "Georgia, serif" },
  { label: "Instrument Sans", value: "var(--font-sans)", css: "var(--font-sans)" },
  { label: PAGE_FONT_LABEL, value: null, css: "var(--font-serif)" },
  { label: "Times New Roman", value: "Times New Roman", css: "'Times New Roman', serif" },
  { label: "Verdana", value: "Verdana", css: "Verdana, sans-serif" },
];

/** The name to show for a stored font-family: its label, or the first family it names. */
export function fontLabel(value: string | null): string {
  if (!value || value === PAGE_FONT_FAMILY) return PAGE_FONT_LABEL;
  const known = FONTS.find((f) => f.value === value);
  if (known) return known.label;
  return (
    value
      .split(",")[0]!
      .trim()
      .replace(/^["']|["']$/g, "") || PAGE_FONT_LABEL
  );
}

export interface Swatch {
  name: string;
  hex: string;
}

const HUES = [
  "red berry",
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "cornflower blue",
  "blue",
  "purple",
  "magenta",
];
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const row = (names: string[], hexes: string): Swatch[] =>
  hexes.split(" ").map((hex, i) => ({ name: capital(names[i]!), hex }));
const shade = (prefix: string, n: number) => HUES.map((hue) => `${prefix} ${hue} ${n}`);

/** Google Docs' palette, row by row: the grays, the ten colors, then three lighter and three darker rows. */
export const PALETTE: readonly Swatch[][] = [
  row(
    [
      "black",
      "dark gray 4",
      "dark gray 3",
      "dark gray 2",
      "dark gray 1",
      "gray",
      "light gray 1",
      "light gray 2",
      "light gray 3",
      "white",
    ],
    "#000000 #434343 #666666 #999999 #b7b7b7 #cccccc #d9d9d9 #efefef #f3f3f3 #ffffff",
  ),
  row(HUES, "#980000 #ff0000 #ff9900 #ffff00 #00ff00 #00ffff #4a86e8 #0000ff #9900ff #ff00ff"),
  row(
    shade("light", 3),
    "#e6b8af #f4cccc #fce5cd #fff2cc #d9ead3 #d0e0e3 #c9daf8 #cfe2f3 #d9d2e9 #ead1dc",
  ),
  row(
    shade("light", 2),
    "#dd7e6b #ea9999 #f9cb9c #ffe599 #b6d7a8 #a2c4c9 #a4c2f4 #9fc5e8 #b4a7d6 #d5a6bd",
  ),
  row(
    shade("light", 1),
    "#cc4125 #e06666 #f6b26b #ffd966 #93c47d #76a5af #6d9eeb #6fa8dc #8e7cc3 #c27ba0",
  ),
  row(
    shade("dark", 1),
    "#a61c00 #cc0000 #e69138 #f1c232 #6aa84f #45818e #3c78d8 #3d85c6 #674ea7 #a64d79",
  ),
  row(
    shade("dark", 2),
    "#85200c #990000 #b45f06 #bf9000 #38761d #134f5c #1155cc #0b5394 #351c75 #741b47",
  ),
  row(
    shade("dark", 3),
    "#5b0f00 #660000 #783f04 #7f6000 #274e13 #0c343d #1c4587 #073763 #20124d #4c1130",
  ),
];
