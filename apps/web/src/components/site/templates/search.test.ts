import { describe, expect, it } from "vitest";
import { TEMPLATES } from "./catalog";
import { akin, nearly, search } from "./search";

const entries = TEMPLATES.map((t) => ({ slug: t.slug, name: t.name, also: t.also.join(";"), use: t.use, shelf: t.shelf.slug }));
const first = (typed: string, n = 1) =>
  search(entries, typed)
    .slice(0, n)
    .map((e) => e.slug);

describe("finding a template", () => {
  it("puts each one first when someone types its own name", () => {
    expect(TEMPLATES.filter((t) => first(t.name)[0] !== t.slug).map((t) => `${t.name}: ${first(t.name)[0]}`)).toEqual([]);
  }, 60_000);

  it("finds each one near the top by any of its other names", () => {
    const missed = TEMPLATES.flatMap((t) => t.also.filter((a) => !first(a, 4).includes(t.slug)).map((a) => `${t.slug} by "${a}": ${first(a, 4).join(", ")}`));
    expect(missed).toEqual([]);
  }, 60_000);

  // Typed the way people type: half a name, a wrong letter, the word they know and not the one we chose.
  it.each([
    ["nda", "mutual-nda"],
    ["non disclosure", "mutual-nda"],
    ["texas lease", "residential-lease"],
    ["co signer", "lease-guaranty"],
    ["eviction notice", "notice-to-vacate"],
    ["3 day notice to pay rent", "late-rent-notice"],
    ["lease termination", "lease-termination-agreement"],
    ["break my lease", "lease-termination-agreement"],
    ["contract for deed", "lease-option"],
    ["airbnb cohost", "cohost-agreement"],
    ["photographer contract", "wedding-photography"],
    ["photography contract", "photography-contract"],
    ["florist", "event-services-contract"],
    ["chair rental", "booth-rental"],
    ["employee handbook", "employee-handbook"],
    ["pto policy", "employee-handbook"],
    ["hipaa", "hipaa-authorization"],
    ["baa", "business-associate-agreement"],
    ["cookie policy", "privacy-policy"],
    ["due diligence checklist", "diligence-request-list"],
    ["phantom stock", "phantom-stock-plan"],
    ["botox consent", "aesthetic-consent"],
    ["o-1", "expert-opinion-letter"],
    ["dog daycare", "dog-boarding-agreement"],
    ["goat", "livestock-sale"],
    ["boat bill of sale", "vehicle-bill-of-sale"],
    ["zelle fraud", "bank-fraud-dispute"],
    ["iep", "special-education-request"],
    ["slander", "cease-desist-letter"],
    ["timeshare", "timeshare-cancellation"],
    ["proof of income", "employment-verification-letter"],
    ["pro hac vice", "pro-hac-vice-motion"],
    ["26(f)", "discovery-plan"],
  ])("%s", (typed, slug) => {
    expect(first(typed)[0]).toBe(slug);
  });

  it("forgives a wrong letter, and finds nothing for nonsense", () => {
    expect(first("resignaton letter")[0]).toBe("resignation-letter");
    expect(first("sublaese", 3)).toContain("sublease-agreement");
    expect(first("qwertyuiop")).toEqual([]);
    expect(first("   ")).toEqual([]);
    expect(nearly("lease", "laese")).toBe(true);
    expect(nearly("lease", "release")).toBe(false);
    expect(akin("photographer", "photography")).toBe(true);
    expect(akin("contract", "contest")).toBe(false);
  });
});
