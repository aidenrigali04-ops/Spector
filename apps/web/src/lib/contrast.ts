/**
 * WCAG 2.2 contrast ratio between two hex colours, from 1 (none) to 21 (black on white).
 * https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
 */
export function contrastRatio(fg: string, bg: string): number {
  const [a, b] = [luminance(fg), luminance(bg)];
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Not a hex colour: ${hex}`);
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export type DesignTokens = { light: Record<string, string>; dark: Record<string, string> };

/**
 * Reads the design tokens from globals.css: every `--name: light-dark(#light, #dark);` between the
 * `@tokens:start` and `@tokens:end` markers. Tests use it so the CSS stays the single source of truth.
 */
export function parseDesignTokens(css: string): DesignTokens {
  const start = css.indexOf("@tokens:start");
  const end = css.indexOf("@tokens:end");
  if (start < 0 || end < start) throw new Error("globals.css has no @tokens:start … @tokens:end block");
  const block = css.slice(start, end);
  const out: DesignTokens = { light: {}, dark: {} };
  for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*light-dark\(\s*(#[0-9a-f]+)\s*,\s*(#[0-9a-f]+)\s*\)/gi)) {
    out.light[m[1]] = m[2].toLowerCase();
    out.dark[m[1]] = m[3].toLowerCase();
  }
  return out;
}
