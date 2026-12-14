/*
 * The brand kit's rules (Phase 1, Slice 2): the colour maths, the font list, the portal address, the kit's
 * validation and the variables a branded surface reads. Browser-safe; the database repeats every check
 * (20261224000700_brand_kit.sql).
 *
 * Firms choose their identity and Spector keeps the quality: only the colour, the font and the logo change with a
 * brand. Spacing, radius, layout and status colours never do.
 */

export const DEFAULT_BRAND_COLOR = "#2457f5"; // Spector blue (--cta in globals.css)
const WHITE = "#ffffff";
/** WCAG 2.x AA for body text. */
export const MIN_CONTRAST = 4.5;

// ───────────────────────────── colour ─────────────────────────────

const HEX = /^#[0-9a-f]{6}$/;
type Rgb = [number, number, number];

const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hexOf = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG 2.x contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function hslOf(hex: string): Rgb {
  const [r, g, b] = rgbOf(hex).map((c) => c / 255) as Rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hexOfHsl([h, s, l]: Rgb): string {
  if (s === 0) return hexOf([l * 255, l * 255, l * 255]);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return hexOf([channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255]);
}

/** `hex` with its lightness lowered by `by` (0 to 1), hue and saturation kept. */
function darker(hex: string, by: number): string {
  const [h, s, l] = hslOf(hex);
  return hexOfHsl([h, s, Math.max(0, l - by)]);
}

/** The lightest shade of `hex`'s hue, no lighter than `hex`, that reaches 4.5:1 on `ground`. */
function readableOn(hex: string, ground: string): string {
  if (contrast(hex, ground) >= MIN_CONTRAST) return hex;
  const [h, s, l] = hslOf(hex);
  let lo = 0; // passes: black always reaches 4.5 on a light ground
  let hi = l; // fails
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(hexOfHsl([h, s, mid]), ground) >= MIN_CONTRAST) lo = mid;
    else hi = mid;
  }
  let shade = hexOfHsl([h, s, lo]);
  // Rounding to whole channels can dip just under the line; step down until it holds.
  while (contrast(shade, ground) < MIN_CONTRAST) shade = darker(shade, 0.005);
  return shade;
}

/** `hex` when it reads on white (4.5:1), otherwise the lightest darker shade of its hue that does. */
export function readableShade(hex: string): string {
  return readableOn(hex, WHITE);
}

export interface BrandShades {
  /** Buttons and links. */
  base: string;
  /** A button under the pointer. */
  hover: string;
  /** A light tint for selected rows and badges. */
  soft: string;
  /** Text on `soft`. */
  softText: string;
  /** Text on `base`. */
  on: string;
}

/** The shades a brand colour gives a surface. Every pair reaches 4.5:1 when `base` reads on white. */
export function brandShades(hex: string): BrandShades {
  const base = hex.toLowerCase();
  const tint = rgbOf(base).map((c) => 255 - (255 - c) * 0.1) as Rgb;
  const soft = hexOf(tint);
  return { base, hover: darker(base, 0.08), soft, softText: readableOn(base, soft), on: WHITE };
}

// ───────────────────────────── fonts ─────────────────────────────

export const BRAND_FONTS = [
  { id: "instrument_sans", label: "Instrument Sans", kind: "sans", variable: "--font-instrument" },
  { id: "inter", label: "Inter", kind: "sans", variable: "--font-brand-inter" },
  { id: "ibm_plex_sans", label: "IBM Plex Sans", kind: "sans", variable: "--font-brand-plex" },
  { id: "source_serif", label: "Source Serif", kind: "serif", variable: "--font-source-serif" },
  { id: "libre_baskerville", label: "Libre Baskerville", kind: "serif", variable: "--font-brand-baskerville" },
  { id: "eb_garamond", label: "EB Garamond", kind: "serif", variable: "--font-brand-garamond" },
] as const satisfies readonly { id: string; label: string; kind: "sans" | "serif"; variable: string }[];
export type BrandFontId = (typeof BRAND_FONTS)[number]["id"];
export const DEFAULT_BRAND_FONT: BrandFontId = "instrument_sans";

const FALLBACK = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
};

/** The CSS font stack for a brand font. */
export function brandFontStack(id: BrandFontId): string {
  const font = BRAND_FONTS.find((f) => f.id === id) ?? BRAND_FONTS[0];
  return `var(${font.variable}), ${FALLBACK[font.kind]}`;
}

// ───────────────────────────── portal address ─────────────────────────────

/** Addresses Spector serves itself, or that would confuse a client. */
export const RESERVED_ADDRESSES = [
  "www", "app", "api", "admin", "portal", "mail", "email", "help", "support", "status", "docs", "blog",
  "spector", "specter", "login", "auth", "static", "assets", "cdn",
] as const;
export const PORTAL_ADDRESS_MAX = 40;

/** Why `addr` can't be a portal address, or null when it can. */
export function portalAddressError(addr: string): string | null {
  if (addr === "") return "Choose a portal address";
  if (addr.length < 3 || addr.length > PORTAL_ADDRESS_MAX) return "Use 3 to 40 characters";
  if (!/^[a-z0-9-]+$/.test(addr)) return "Use lowercase letters, numbers and hyphens";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(addr)) return "Start and end with a letter or number, with single hyphens between";
  if ((RESERVED_ADDRESSES as readonly string[]).includes(addr)) return "That address is reserved. Try another.";
  return null;
}

const FIRM_SUFFIXES = new Set(["llp", "llc", "pllc", "pc", "pa", "plc", "lp", "ltd", "inc", "esq", "esquire"]);

/** A portal address made from the firm's name: "Marrow & Lisle LLP" → "marrow-lisle". */
export function suggestPortalAddress(firmName: string): string {
  const words = firmName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(".", "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  while (words.length > 1 && FIRM_SUFFIXES.has(words.at(-1)!)) words.pop();
  let addr = "";
  for (const w of words) {
    const next = addr ? `${addr}-${w}` : w;
    if (next.length > PORTAL_ADDRESS_MAX) break;
    addr = next;
  }
  if (!addr && words[0]) addr = words[0].slice(0, PORTAL_ADDRESS_MAX);
  if (portalAddressError(addr) && addr.length <= PORTAL_ADDRESS_MAX - 4) addr = addr ? `${addr}-law` : "law-firm";
  return portalAddressError(addr) ? "law-firm" : addr;
}

// ───────────────────────────── the kit ─────────────────────────────

export interface BrandKit {
  color: string;
  font: BrandFontId;
  portalAddress: string;
  senderName: string;
  /** Empty when replies go to the sender's own address. */
  replyTo: string;
  footerContact: string;
  /** Empty when the firm links no privacy notice. */
  privacyUrl: string;
  /** brand_assets ids. */
  logoLight: string | null;
  logoDark: string | null;
}
export type BrandKitField = keyof BrandKit;

/** A logo file's largest size, in bytes (512 KB); the database checks it too. */
export const BRAND_LOGO_MAX_BYTES = 524_288;
export const SENDER_NAME_MAX = 80;
export const FOOTER_MAX = 300;
export const FOOTER_LINES = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const chars = (s: string) => [...s].length;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : null);

/** The kit as a firm sends it: every field checked, text trimmed, the colour lowercased. */
export function parseBrandKit(
  raw: unknown,
): { ok: true; kit: BrandKit } | { ok: false; errors: Partial<Record<BrandKitField, string>> } {
  if (!raw || typeof raw !== "object") return { ok: false, errors: {} };
  const r = raw as Record<string, unknown>;
  const errors: Partial<Record<BrandKitField, string>> = {};

  const color = text(r.color)?.toLowerCase() ?? "";
  if (!HEX.test(color)) errors.color = "Enter a colour as # and six hex digits";
  else if (contrast(color, WHITE) < MIN_CONTRAST) errors.color = "This colour is too light to read on white";

  const font = r.font as BrandFontId;
  if (!BRAND_FONTS.some((f) => f.id === font)) errors.font = "Choose a font from the list";

  const portalAddress = text(r.portalAddress) ?? "";
  const addrError = portalAddressError(portalAddress);
  if (addrError) errors.portalAddress = addrError;

  const senderName = text(r.senderName) ?? "";
  if (!senderName) errors.senderName = "Add a sender name";
  else if (chars(senderName) > SENDER_NAME_MAX) errors.senderName = `Keep the sender name to ${SENDER_NAME_MAX} characters`;

  const replyTo = text(r.replyTo) ?? "";
  if (replyTo && (!EMAIL.test(replyTo) || replyTo.length > 254)) errors.replyTo = "Enter a full email address";

  const footerContact = text(r.footerContact) ?? "";
  if (footerContact.split("\n").length > FOOTER_LINES) errors.footerContact = `Keep the footer to ${FOOTER_LINES} lines`;
  else if (chars(footerContact) > FOOTER_MAX) errors.footerContact = `Keep the footer to ${FOOTER_MAX} characters`;

  const privacyUrl = text(r.privacyUrl) ?? "";
  if (privacyUrl && !isHttps(privacyUrl)) errors.privacyUrl = "Use a link that starts with https://";

  const logo = (v: unknown) => (v === null || v === undefined ? null : typeof v === "string" && UUID.test(v) ? v : undefined);
  const logoLight = logo(r.logoLight);
  const logoDark = logo(r.logoDark);
  if (logoLight === undefined) errors.logoLight = "Upload the logo again";
  if (logoDark === undefined) errors.logoDark = "Upload the logo again";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    kit: {
      color,
      font,
      portalAddress,
      senderName,
      replyTo,
      footerContact,
      privacyUrl,
      logoLight: logoLight ?? null,
      logoDark: logoDark ?? null,
    },
  };
}

/** An https link to a dotted host, written as the database checks it (lowercase scheme, no spaces). */
function isHttps(url: string): boolean {
  if (url.length > 500 || !/^https:\/\/[^\s/?#]+\.[^\s/?#]+([/?#]\S*)?$/.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.includes(".");
  } catch {
    return false;
  }
}

export type BrandTheme = Record<
  "--brand" | "--brand-hover" | "--brand-soft" | "--brand-soft-text" | "--brand-on" | "--brand-font",
  string
>;

/** The CSS variables a branded surface (the portal, an email, an invoice) reads. */
export function brandTheme(kit: Pick<BrandKit, "color" | "font">): BrandTheme {
  const s = brandShades(kit.color);
  return {
    "--brand": s.base,
    "--brand-hover": s.hover,
    "--brand-soft": s.soft,
    "--brand-soft-text": s.softText,
    "--brand-on": s.on,
    "--brand-font": brandFontStack(kit.font),
  };
}
