import { describe, expect, it } from "vitest";
import { EMPTY_FIRM_PAGE, parseFirmPage, webAddress } from "./firm-page";

const NOW = new Date("2026-12-22T12:00:00Z");

describe("parseFirmPage", () => {
  it("tidies what was typed and allows an empty page", () => {
    expect(parseFirmPage({}, NOW)).toEqual({ ok: true, page: EMPTY_FIRM_PAGE });
    const r = parseFirmPage({ headline: "  Family  law ", about: " One\n\nTwo ", founded: "2009", phone: "(212) 555-0142", website: "Hale-Ortiz.com/", street: "1 Main St", city: "Newark", state: "NJ" }, NOW);
    expect(r).toEqual({ ok: true, page: { headline: "Family law", about: "One\n\nTwo", founded: 2009, phone: "(212) 555-0142", website: "https://hale-ortiz.com", street: "1 Main St", city: "Newark", state: "NJ" } });
  });
  it("names every problem at once", () => {
    const r = parseFirmPage({ headline: "x".repeat(121), founded: 2030, phone: "call us", website: "javascript:alert(1)", state: "ZZ" }, NOW);
    expect(r.ok ? [] : Object.keys(r.errors).sort()).toEqual(["founded", "headline", "phone", "state", "website"]);
  });
  it("takes only web addresses, without a sign-in hidden in them", () => {
    for (const bad of ["data:text/html,x", "https://user:pw@x.com", "localhost", "not a site", "ftp://x.com"]) expect(webAddress(bad), bad).toBeNull();
    expect(webAddress("http://x.com/team?a=1")).toBe("http://x.com/team?a=1");
  });
});
