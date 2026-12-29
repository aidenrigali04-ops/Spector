import { describe, expect, it } from "vitest";
import { drawnLogo, letterheadTheme, logoSize, type Letterhead } from "./billing-letterhead";

const letterhead = (logo: Letterhead["logo"] = null): Letterhead => ({ color: "#0f766e", font: "inter", senderName: "Marrow & Lisle", replyTo: null, contact: null, logo });

describe("a letterhead's logo", () => {
  it("keeps its shape inside the space it has, and is never drawn larger than it is", () => {
    expect(logoSize({ width: 480, height: 160 }, 180, 44)).toEqual({ width: 132, height: 44 });
    expect(logoSize({ width: 1000, height: 100 }, 180, 44)).toEqual({ width: 180, height: 18 });
    expect(logoSize({ width: 60, height: 20 }, 180, 44)).toEqual({ width: 60, height: 20 });
    // An SVG may not say how large it is.
    expect(logoSize({ width: null, height: null }, 180, 44)).toEqual({ height: 44 });
  });

  it("is drawn in a PDF and an email only as a PNG", () => {
    const png = { id: "a", type: "image/png" as const, width: 480, height: 160 };
    expect(drawnLogo(letterhead(png))).toBe(png);
    expect(drawnLogo(letterhead({ ...png, type: "image/svg+xml" }))).toBeNull();
    expect(drawnLogo(letterhead({ ...png, width: 3000, height: 2000 }))).not.toBeNull();
    expect(drawnLogo(letterhead({ ...png, width: 9000, height: 9000 }))).toBeNull();
    // One that doesn't say how large it is could be any size.
    for (const size of [{ width: null }, { height: null }, { width: 0 }]) expect(drawnLogo(letterhead({ ...png, ...size }))).toBeNull();
    expect(drawnLogo(letterhead())).toBeNull();
    expect(drawnLogo(null)).toBeNull();
  });
});

describe("the payment page's theme", () => {
  it("is the firm's font and color, and Spector's own without a brand", () => {
    expect(letterheadTheme(null)).toBeUndefined();
    const theme = letterheadTheme(letterhead()) as Record<string, string>;
    expect(theme["--cta"]).toBe("#0f766e");
    expect(theme["--brand-font"]).toContain("--font-brand-inter");
    expect(theme.fontFamily).toBe("var(--brand-font)");
  });
});
