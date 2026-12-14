import { describe, expect, it } from "vitest";
import {
  FEE_MODELS,
  FIRM_SIZES,
  NEW_MATTER_ACCESS,
  PRACTICE_AREAS,
  US_STATES,
  firmTimeZones,
  isTimeZone,
  parseFirmProfile,
  practiceChoices,
} from "./profile";

const FULL = {
  name: "  Marrow & Lisle LLP ",
  timezone: "America/New_York",
  size: "11_50",
  states: ["NY", "NJ", "NY"],
  practiceAreas: ["litigation", "business", "litigation"],
  feeModels: ["contingency", "hourly"],
  newMatterAccess: "team",
};

function errorsOf(raw: unknown) {
  const r = parseFirmProfile(raw);
  if (r.ok) throw new Error("expected errors");
  return r.errors;
}

describe("the firm profile's lists", () => {
  it("names five sizes, smallest first", () => {
    expect(FIRM_SIZES.map((s) => s.id)).toEqual(["solo", "2_10", "11_50", "51_200", "201_plus"]);
    expect(FIRM_SIZES[0]!.label).toBe("Just me");
  });

  it("lists the 50 states, DC and the five inhabited territories, by name", () => {
    expect(US_STATES).toHaveLength(56);
    expect(new Set(US_STATES.map((s) => s.code)).size).toBe(56);
    expect(US_STATES.map((s) => s.code)).toEqual(expect.arrayContaining(["DC", "PR", "GU", "VI", "AS", "MP"]));
    const names = US_STATES.map((s) => s.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("lists practice areas and fee models by id and label", () => {
    expect(PRACTICE_AREAS.find((p) => p.id === "family")?.label).toBe("Family law");
    expect(PRACTICE_AREAS).toHaveLength(12);
    expect(FEE_MODELS.map((f) => f.id)).toEqual(["hourly", "flat", "contingency", "retainer", "subscription"]);
    expect(NEW_MATTER_ACCESS).toEqual(["open", "team"]);
  });
});

describe("isTimeZone", () => {
  it("accepts the IANA names and UTC", () => {
    expect(isTimeZone("America/New_York")).toBe(true);
    expect(isTimeZone("Pacific/Honolulu")).toBe(true);
    expect(isTimeZone("UTC")).toBe(true);
  });

  it("refuses names off the list", () => {
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(isTimeZone("America/New York")).toBe(false);
    expect(isTimeZone("")).toBe(false);
  });
});

describe("firmTimeZones", () => {
  it("lists UTC first, then each zone this runtime knows that the database accepts", () => {
    const zones = firmTimeZones();
    expect(zones[0]).toBe("UTC");
    expect(zones).toContain("America/New_York");
    expect(new Set(zones).size).toBe(zones.length);
    // The firm row's check (20261209000100_firm_groundwork.sql), so a zone offered here always saves.
    expect(zones.every((tz) => /^[A-Za-z]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz))).toBe(true);
    expect(zones.every(isTimeZone)).toBe(true);
  });
});

describe("parseFirmProfile", () => {
  it("trims the name and keeps each list once, in the list's own order", () => {
    const r = parseFirmProfile(FULL);
    expect(r).toEqual({
      ok: true,
      profile: {
        name: "Marrow & Lisle LLP",
        timezone: "America/New_York",
        size: "11_50",
        // New Jersey sorts before New York by name.
        states: ["NJ", "NY"],
        practiceAreas: ["business", "litigation"],
        feeModels: ["hourly", "contingency"],
        newMatterAccess: "team",
      },
    });
  });

  it("allows no size and empty lists", () => {
    const r = parseFirmProfile({ ...FULL, size: null, states: [], practiceAreas: [], feeModels: [] });
    expect(r.ok && r.profile).toMatchObject({ size: null, states: [], practiceAreas: [], feeModels: [] });
  });

  it("asks for a name of at most 200 characters", () => {
    expect(errorsOf({ ...FULL, name: "   " }).name).toBe("Add the firm's name");
    expect(errorsOf({ ...FULL, name: "a".repeat(201) }).name).toBe("Keep the name to 200 characters");
    expect(parseFirmProfile({ ...FULL, name: "a".repeat(200) }).ok).toBe(true);
  });

  it("counts the name in characters, as the database does, not in UTF-16 units", () => {
    expect(parseFirmProfile({ ...FULL, name: "𝔐".repeat(200) }).ok).toBe(true);
    expect(errorsOf({ ...FULL, name: "𝔐".repeat(201) }).name).toBe("Keep the name to 200 characters");
  });

  it("refuses a time zone off the list", () => {
    expect(errorsOf({ ...FULL, timezone: "Mars/Olympus" }).timezone).toBe("Choose a time zone from the list");
    expect(errorsOf({ ...FULL, timezone: "America/New York" }).timezone).toBe("Choose a time zone from the list");
  });

  it("refuses values off each list", () => {
    expect(errorsOf({ ...FULL, size: "huge" }).size).toBe("Choose a size from the list");
    expect(errorsOf({ ...FULL, states: ["ZZ"] }).states).toBe("Choose states from the list");
    expect(errorsOf({ ...FULL, practiceAreas: ["astrology"] }).practiceAreas).toBe("Choose practice areas from the list");
    expect(errorsOf({ ...FULL, feeModels: ["barter"] }).feeModels).toBe("Choose fee models from the list");
    expect(errorsOf({ ...FULL, newMatterAccess: "walled" }).newMatterAccess).toBe("Choose who sees new matters");
  });

  it("reports every field's error at once", () => {
    const errors = errorsOf({ name: "", timezone: "nowhere", size: 3, states: "NY", practiceAreas: null, feeModels: [1], newMatterAccess: undefined });
    expect(Object.keys(errors).sort()).toEqual(
      ["feeModels", "name", "newMatterAccess", "practiceAreas", "size", "states", "timezone"].sort(),
    );
  });

  it("refuses something that isn't a profile at all", () => {
    expect(parseFirmProfile(null).ok).toBe(false);
    expect(parseFirmProfile("profile").ok).toBe(false);
  });
});

describe("practiceChoices", () => {
  it("adds the profile's practice areas to those in use, once each, alphabetically", () => {
    expect(practiceChoices(["Real estate", "Corporate"], ["litigation", "real_estate"])).toEqual(["Corporate", "Litigation", "Real estate"]);
  });

  it("keeps the spelling records already use when only the case differs", () => {
    expect(practiceChoices(["litigation"], ["litigation", "tax"])).toEqual(["litigation", "Tax"]);
  });

  it("keeps every spelling records use, so no record's own value drops out of its list", () => {
    const choices = practiceChoices(["litigation", "Litigation"], ["litigation"]);
    expect(choices).toHaveLength(2);
    expect(choices).toEqual(expect.arrayContaining(["litigation", "Litigation"]));
  });

  it("is the profile's areas alone for a firm with no records yet", () => {
    expect(practiceChoices([], ["family", "business"])).toEqual(["Business law", "Family law"]);
  });
});
