import { describe, expect, it } from "vitest";
import {
  BRAND_FONTS,
  DEFAULT_BRAND_COLOR,
  RESERVED_ADDRESSES,
  brandShades,
  brandTheme,
  contrast,
  parseBrandKit,
  portalAddressError,
  readableShade,
  suggestPortalAddress,
} from "./brand";

const LOGO = "00000000-0000-4000-8000-0000000000f1";
const KIT = {
  color: "#1D4ED8",
  font: "libre_baskerville",
  portalAddress: "marrow-lisle",
  senderName: "  Marrow & Lisle LLP ",
  replyTo: "office@marrowlisle.example",
  footerContact: "12 Hudson Street, New York, NY 10013\n(212) 555-0142",
  privacyUrl: "https://marrowlisle.example/privacy",
  logoLight: LOGO,
  logoDark: null,
};

function errorsOf(raw: unknown) {
  const r = parseBrandKit(raw);
  if (r.ok) throw new Error("expected errors");
  return r.errors;
}

describe("contrast", () => {
  it("is 21 for black on white and 1 for a colour on itself", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#2457f5", "#2457f5")).toBeCloseTo(1, 5);
  });

  it("puts Spector blue above 4.5 on white", () => {
    expect(DEFAULT_BRAND_COLOR).toBe("#2457f5");
    expect(contrast(DEFAULT_BRAND_COLOR, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("readableShade", () => {
  it("keeps a colour that already reads on white", () => {
    expect(readableShade("#1d4ed8")).toBe("#1d4ed8");
  });

  it("darkens a colour that doesn't, just enough to pass", () => {
    for (const light of ["#ffd400", "#a3c4ff", "#ffffff", "#00c2a8"]) {
      const shade = readableShade(light);
      expect(shade).not.toBe(light);
      expect(contrast(shade, "#ffffff")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(shade, "#ffffff")).toBeLessThan(5.2);
    }
  });
});

describe("brandShades", () => {
  it("derives hover, soft and text shades that all pass 4.5", () => {
    const s = brandShades("#1d4ed8");
    expect(s.base).toBe("#1d4ed8");
    expect(contrast(s.on, s.base)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(s.on, s.hover)).toBeGreaterThan(contrast(s.on, s.base));
    expect(contrast(s.soft, "#ffffff")).toBeLessThan(1.25);
    expect(contrast(s.softText, s.soft)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the soft text readable for a colour right at the line", () => {
    const s = brandShades(readableShade("#00c2a8"));
    expect(contrast(s.softText, s.soft)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("portal addresses", () => {
  it("accepts lowercase letters, numbers and single hyphens", () => {
    expect(portalAddressError("smith-law")).toBeNull();
    expect(portalAddressError("firm42")).toBeNull();
  });

  it("explains each way an address can be wrong", () => {
    expect(portalAddressError("")).toBe("Choose a portal address");
    expect(portalAddressError("ab")).toBe("Use 3 to 40 characters");
    expect(portalAddressError("a".repeat(41))).toBe("Use 3 to 40 characters");
    expect(portalAddressError("Smith Law")).toBe("Use lowercase letters, numbers and hyphens");
    expect(portalAddressError("-smith")).toBe("Start and end with a letter or number, with single hyphens between");
    expect(portalAddressError("smith--law")).toBe("Start and end with a letter or number, with single hyphens between");
    expect(portalAddressError("api")).toBe("That address is reserved. Try another.");
  });

  it("reserves the addresses Spector serves itself", () => {
    for (const word of ["www", "app", "api", "admin", "portal", "spector", "specter"]) expect(RESERVED_ADDRESSES).toContain(word);
  });

  it("suggests one from the firm's name", () => {
    expect(suggestPortalAddress("Marrow & Lisle LLP")).toBe("marrow-lisle");
    expect(suggestPortalAddress("Hale, Ortiz and Brandt, P.C.")).toBe("hale-ortiz-and-brandt");
    expect(suggestPortalAddress("Peña Law")).toBe("pena-law");
    expect(suggestPortalAddress("AB LLP")).toBe("ab-law");
    expect(portalAddressError(suggestPortalAddress("A very long firm name that keeps going well past forty characters LLP"))).toBeNull();
  });
});

describe("the font list", () => {
  it("offers six families, Spector's own first", () => {
    expect(BRAND_FONTS.map((f) => f.id)).toEqual([
      "instrument_sans",
      "inter",
      "ibm_plex_sans",
      "source_serif",
      "libre_baskerville",
      "eb_garamond",
    ]);
    expect(BRAND_FONTS.filter((f) => f.kind === "serif")).toHaveLength(3);
  });
});

describe("parseBrandKit", () => {
  it("trims text, lowercases the colour and keeps the rest", () => {
    const r = parseBrandKit(KIT);
    expect(r).toEqual({
      ok: true,
      kit: { ...KIT, color: "#1d4ed8", senderName: "Marrow & Lisle LLP" },
    });
  });

  it("allows an empty reply-to, footer, privacy link and no logos", () => {
    const r = parseBrandKit({ ...KIT, replyTo: " ", footerContact: "", privacyUrl: "", logoLight: null, logoDark: null });
    expect(r.ok && r.kit).toMatchObject({ replyTo: "", footerContact: "", privacyUrl: "", logoLight: null });
  });

  it("refuses a colour too light to read on white", () => {
    expect(errorsOf({ ...KIT, color: "#ffd400" }).color).toBe("This colour is too light to read on white");
    expect(errorsOf({ ...KIT, color: "blue" }).color).toBe("Enter a colour as # and six hex digits");
  });

  it("reports every field's error at once", () => {
    const errors = errorsOf({
      color: "#ffffff",
      font: "comic_sans",
      portalAddress: "API",
      senderName: "  ",
      replyTo: "office",
      footerContact: "1\n2\n3\n4\n5",
      privacyUrl: "http://marrowlisle.example/privacy",
      logoLight: "not-a-uuid",
      logoDark: 7,
    });
    expect(errors).toEqual({
      color: "This colour is too light to read on white",
      font: "Choose a font from the list",
      portalAddress: "Use lowercase letters, numbers and hyphens",
      senderName: "Add a sender name",
      replyTo: "Enter a full email address",
      footerContact: "Keep the footer to 4 lines",
      privacyUrl: "Use a link that starts with https://",
      logoLight: "Upload the logo again",
      logoDark: "Upload the logo again",
    });
  });

  it("takes a privacy link only as the database does: https://, lowercase, to a dotted host", () => {
    expect(errorsOf({ ...KIT, privacyUrl: "HTTPS://marrowlisle.example/privacy" }).privacyUrl).toBe("Use a link that starts with https://");
    expect(errorsOf({ ...KIT, privacyUrl: "https://localhost/privacy" }).privacyUrl).toBe("Use a link that starts with https://");
    expect(parseBrandKit({ ...KIT, privacyUrl: "https://marrowlisle.example" }).ok).toBe(true);
  });

  it("caps the sender name and footer in characters", () => {
    expect(errorsOf({ ...KIT, senderName: "𝔐".repeat(81) }).senderName).toBe("Keep the sender name to 80 characters");
    expect(parseBrandKit({ ...KIT, senderName: "𝔐".repeat(80) }).ok).toBe(true);
    expect(errorsOf({ ...KIT, footerContact: "a".repeat(301) }).footerContact).toBe("Keep the footer to 300 characters");
  });

  it("refuses something that isn't a kit at all", () => {
    expect(parseBrandKit(null).ok).toBe(false);
    expect(parseBrandKit("kit").ok).toBe(false);
  });
});

describe("brandTheme", () => {
  it("turns a kit into the variables a branded surface reads", () => {
    const theme = brandTheme({ color: "#1d4ed8", font: "libre_baskerville" });
    const s = brandShades("#1d4ed8");
    expect(theme["--brand"]).toBe(s.base);
    expect(theme["--brand-hover"]).toBe(s.hover);
    expect(theme["--brand-soft"]).toBe(s.soft);
    expect(theme["--brand-soft-text"]).toBe(s.softText);
    expect(theme["--brand-on"]).toBe("#ffffff");
    expect(theme["--brand-font"]).toContain("var(--font-brand-baskerville)");
    expect(theme["--brand-font"]).toContain("serif");
  });

  it("uses the interface's own font variables for Spector's two faces", () => {
    expect(brandTheme({ color: DEFAULT_BRAND_COLOR, font: "instrument_sans" })["--brand-font"]).toContain("var(--font-instrument)");
    expect(brandTheme({ color: DEFAULT_BRAND_COLOR, font: "source_serif" })["--brand-font"]).toContain("var(--font-source-serif)");
  });
});
