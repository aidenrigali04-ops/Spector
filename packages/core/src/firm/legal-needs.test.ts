import { describe, expect, it } from "vitest";
import { consultLine, FEE_MEANS, readLegalNeed, SITUATIONS } from "./legal-needs";
import { FEE_MODELS, PRACTICE_AREAS } from "./profile";

describe("readLegalNeed", () => {
  it.each([
    ["My landlord won't return my deposit", "real_estate"],
    ["getting divorced", "family"],
    ["I was hurt at work", "personal_injury"],
    ["fired after I complained", "employment"],
    ["got a DUI last night", "criminal_defense"],
    ["my dad died without a will", "estate_planning"],
    ["letter from the IRS", "tax"],
    ["starting an LLC", "business"],
    ["I'm being sued", "litigation"],
    ["trademark my logo", "intellectual_property"],
    ["green card for my wife", "immigration"],
    ["debt collectors keep calling", "bankruptcy"],
  ])("reads %s", (q, area) => expect(readLegalNeed(q).area).toBe(area));

  it("takes out the state and the language, and keeps the rest", () => {
    expect(readLegalNeed("Divorce lawyer in Newark, New Jersey who speaks Korean")).toMatchObject({ area: "family", state: "NJ", language: "Korean", danger: false, rest: expect.stringContaining("newark") });
    expect(readLegalNeed("custody West Virginia").state).toBe("WV");
  });

  it("leaves a person's name alone", () => {
    for (const name of ["Elena Park", "Will Reed", "Grace Chargois", "Trent Wages-Lee".replace("Wages-", "")])
      expect(readLegalNeed(name)).toMatchObject({ area: null, state: null, language: null, rest: name.toLowerCase() });
  });

  it("notices when someone may be in danger, and not otherwise", () => {
    expect(readLegalNeed("my husband hits me").danger).toBe(true);
    expect(readLegalNeed("I need a restraining order")).toMatchObject({ danger: true, area: "family" });
    expect(readLegalNeed("divorce").danger).toBe(false);
  });
});

it("has a situation for every area and a meaning for every fee", () => {
  expect(SITUATIONS.map((s) => s.area).sort()).toEqual(PRACTICE_AREAS.map((p) => p.id).sort());
  expect(Object.keys(FEE_MEANS)).toEqual(FEE_MODELS.map((f) => f.id));
});

it("says what a first consultation costs", () => {
  expect([consultLine(0, 30), consultLine(1500, null), consultLine(null, 30)]).toEqual(["Free, 30 minutes", "$1,500", null]);
});
