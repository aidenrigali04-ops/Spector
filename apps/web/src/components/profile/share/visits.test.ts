import { describe, expect, it } from "vitest";
import { VISIT_DAYS, visitsOf, visitsWords } from "./visits";

const at = (day: string, kind: "card" | "signature" | "website" | "other" | "saved", times: number) => ({ day, kind, times });

describe("a page's last 30 days", () => {
  it("has every day in it, the oldest first, and leaves saves out of the opens", () => {
    const v = visitsOf([at("2026-12-24", "card", 2), at("2026-12-24", "other", 1), at("2026-12-24", "saved", 3), at("2026-11-25", "signature", 1)], 0, "2026-12-24");
    expect(v.days).toHaveLength(VISIT_DAYS);
    expect(v.days[0]).toEqual({ day: "2026-11-25", times: 1 });
    expect(v.days.at(-1)).toEqual({ day: "2026-12-24", times: 3 });
    expect(v).toMatchObject({ opened: 4, saved: 3, from: { card: 2, signature: 1, website: 0, other: 1 } });
  });

  it("crosses a clock change without losing a day", () => {
    const days = visitsOf([], 0, "2027-03-20").days.map((d) => d.day);
    expect(new Set(days).size).toBe(VISIT_DAYS);
    expect(days).toContain("2027-03-14");
  });

  it("is said in words", () => {
    const words = (rows: Parameters<typeof visitsOf>[0], asked = 0) => visitsWords(visitsOf(rows, asked, "2026-12-24"));
    expect(words([])).toEqual({ lead: "Nobody has opened your page in the last 30 days.", rest: "Send someone the link, or put it on your card and in your emails." });
    expect(words([at("2026-12-24", "other", 1)])).toEqual({ lead: "Opened once in the last 30 days.", rest: "" });
    expect(words([at("2026-12-24", "card", 2)])).toEqual({ lead: "Opened twice in the last 30 days.", rest: "That’s 2 from your business card." });
    expect(words([at("2026-12-24", "card", 1200), at("2026-12-23", "website", 1), at("2026-12-22", "other", 4), at("2026-12-22", "saved", 1)], 2)).toEqual({
      lead: "Opened 1,205 times in the last 30 days.",
      rest: "That’s 1,200 from your business card, 1 from the badge on your website and 4 some other way. Your contact details were saved once. You got 2 requests.",
    });
  });
});
