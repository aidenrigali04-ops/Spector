import { brandTheme, type BrandFontId } from "@spector/core";
import type { CSSProperties } from "react";

/*
 * The firm's letterhead on what billing sends (M5, slice 7): the logo, color, font and contact lines of the brand it has
 * published (Settings, Brand). A firm that has published none has no letterhead, and its bills show its name in black.
 */

export interface Letterhead {
  /** "#1d4ed8": it reads on white, and white reads on it (the database checks). */
  color: string;
  /** On the payment page. A PDF and an email have their own. */
  font: BrandFontId;
  /** Who emails come from, and where replies go when the firm has one address for them. */
  senderName: string;
  replyTo: string | null;
  /** Up to four lines: an address, a phone, a website. */
  contact: string | null;
  /** The logo for light backgrounds, by its id: the bytes are read only where it is drawn. */
  logo: { id: string; type: "image/png" | "image/svg+xml"; width: number | null; height: number | null } | null;
}

/** The most pixels a logo may have to be drawn: a small file can unpack to hundreds of megabytes. */
const MOST_PIXELS = 6_000_000;

/** A PDF and an email take a PNG. With an SVG, or a picture far larger than a logo or of no known size, they have the firm's name. */
export function drawnLogo(l: Letterhead | null): Letterhead["logo"] {
  const logo = l?.logo;
  return logo?.type === "image/png" && logo.width && logo.height && logo.width * logo.height <= MOST_PIXELS ? logo : null;
}

/** The size a logo is drawn at, inside `maxWidth` by `maxHeight`: its own shape, never larger than it is. */
export function logoSize(logo: { width: number | null; height: number | null }, maxWidth: number, maxHeight: number): { width?: number; height: number } {
  if (!logo.width || !logo.height) return { height: maxHeight };
  const scale = Math.min(maxWidth / logo.width, maxHeight / logo.height, 1);
  return { width: Math.round(logo.width * scale * 100) / 100, height: Math.round(logo.height * scale * 100) / 100 };
}

/** The payment page in the firm's font, its buttons and links in the firm's color. On a dark screen links keep the page's ink. */
export function letterheadTheme(l: Letterhead | null): CSSProperties | undefined {
  if (!l) return undefined;
  const t = brandTheme(l);
  return {
    "--brand-font": t["--brand-font"],
    fontFamily: "var(--brand-font)",
    "--cta": t["--brand"],
    "--cta-hover": t["--brand-hover"],
    "--cta-press": t["--brand-hover"],
    "--cta-fg": t["--brand-on"],
    "--cta-ink": `light-dark(${t["--brand"]}, var(--ink))`,
  } as CSSProperties;
}
