import { describe, expect, it } from "vitest";
import { jurisdictionFor, parseBarRows, parseOnboarding, suggestedFirmName, suggestedHeadline } from "./onboarding";
import { HEADLINE_MAX } from "./member-profile";
import { PRACTICE_AREAS } from "./profile";

const valid = {
  name: "  Robin   Vale ",
  role: "attorney",
  setup: "firm",
  firmName: "Vale & Ortiz LLP",
  size: "2_10",
  states: ["NY", "NJ"],
  practiceAreas: ["litigation", "employment"],
  answerLength: "short",
  citationStyle: "bluebook",
  timezone: "America/New_York",
};

describe("parseOnboarding", () => {
  it("takes a firm's answers, tidied, with the role's title and the first state as the jurisdiction", () => {
    const r = parseOnboarding(valid);
    expect(r).toEqual({
      ok: true,
      value: {
        name: "Robin Vale",
        role: "attorney",
        title: "Attorney",
        persona: "lawyer",
        practicingLawyer: true,
        school: null,
        schoolYear: null,
        firmName: "Vale & Ortiz LLP",
        size: "2_10",
        // The lists' own order, whatever order they were picked in.
        states: ["NJ", "NY"],
        practiceAreas: ["employment", "litigation"],
        answerLength: "short",
        citationStyle: "bluebook",
        jurisdiction: "New Jersey",
        timezone: "America/New_York",
        bars: [],
        internTerm: null,
        headline: null,
        bio: null,
        experience: [],
        certifications: [],
        skills: [],
        consultFee: null,
        consultMinutes: null,
        meets: [],
      },
    });
  });

  it("takes who certified someone from a lawyer only, and says when it's half answered", () => {
    const certifications = [{ field: " Civil trial  law ", by: "Hudson Board", year: 2016, approved: "aba" }, { field: "", by: "" }];
    const of = (role: string, certs: unknown = certifications) => parseOnboarding({ ...valid, role, school: "Rutgers", certifications: certs });
    const lawyer = of("attorney");
    expect(lawyer.ok && lawyer.value.certifications).toEqual([{ field: "Civil trial law", by: "Hudson Board", year: 2016, approved: "aba" }]);
    for (const role of ["paralegal", "student"]) {
      const other = of(role);
      expect(other.ok && other.value.certifications).toEqual([]);
    }
    const half = of("attorney", [{ field: "Civil trial law", by: "" }]);
    expect(half.ok ? {} : half.errors).toEqual({ certifications: "Say what each certificate is in, and who gave it" });
  });
  it("takes a page's words and experience from a lawyer or a student, and reports what's wrong with them", () => {
    const page = { bio: " One.\n\nTwo. ", experience: [{ title: " Housing  clinic ", place: "Rutgers", years: "", link: "x" }, { title: "", place: "" }], skills: "Research, research, Moot court" };
    const student = parseOnboarding({ ...valid, role: "student", school: "Eastmoor", setup: "solo", ...page });
    expect(student.ok && student.value).toMatchObject({ bio: "One.\n\nTwo.", experience: [{ title: "Housing clinic", place: "Rutgers" }], skills: ["Research", "Moot court"] });
    const lawyer = parseOnboarding({ ...valid, ...page });
    expect(lawyer.ok && lawyer.value).toMatchObject({ bio: "One.\n\nTwo.", experience: [{ title: "Housing clinic", place: "Rutgers" }], skills: [] });
    const staff = parseOnboarding({ ...valid, role: "paralegal", ...page });
    expect(staff.ok && staff.value).toMatchObject({ bio: null, experience: [], skills: [] });
    const errors = (over: object) => {
      const r = parseOnboarding({ ...valid, ...over });
      return r.ok ? {} : r.errors;
    };
    expect(errors({ experience: [{ place: "Rutgers" }] })).toEqual({ experience: "Give each one a title" });
    expect(errors({ experience: [{ title: "x".repeat(101) }] })).toEqual({ experience: "Keep each title to 100 characters" });
    expect(errors({ experience: Array(7).fill({ title: "x" }) })).toEqual({ experience: "List up to 6" });
    expect(errors({ bio: "x".repeat(2001) })).toHaveProperty("bio");
  });

  it("takes what clients ask first from a lawyer, and nobody else", () => {
    const page = { headline: " I help  people. ", consultFee: "0", consultMinutes: "30", meets: ["video", "office", "fax"], internTerm: "summer-2027" };
    const r = parseOnboarding({ ...valid, ...page });
    expect(r.ok && r.value).toMatchObject({ headline: "I help people.", consultFee: 0, consultMinutes: 30, internTerm: null });
    expect(r.ok && r.value.meets).toHaveLength(2);
    const staff = parseOnboarding({ ...valid, role: "paralegal", ...page });
    expect(staff.ok && staff.value).toMatchObject({ headline: null, consultFee: null, consultMinutes: null, meets: [] });
    const student = parseOnboarding({ ...valid, role: "student", school: "Eastmoor", setup: "solo", ...page });
    expect(student.ok && student.value).toMatchObject({ headline: "I help people.", consultFee: null, meets: [], internTerm: "summer-2027" });
    // A length with no price says nothing, and a price that isn't whole dollars is refused.
    const lengthOnly = parseOnboarding({ ...valid, consultMinutes: "30" });
    expect(lengthOnly.ok && lengthOnly.value.consultMinutes).toBeNull();
    const bad = parseOnboarding({ ...valid, consultFee: "12.50", headline: "x".repeat(121) });
    expect(!bad.ok && Object.keys(bad.errors).sort()).toEqual(["consultFee", "headline"]);
  });

  it("takes a lawyer's bar admissions, and nobody else's", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const bars = [{ state: "NY", barNumber: " 5123456 ", admittedYear: "2014" }, { state: "NJ", barNumber: "", admittedYear: "" }];
    const r = parseOnboarding({ ...valid, bars }, now);
    expect(r.ok && r.value.bars).toEqual([{ state: "NY", barNumber: "5123456", admittedYear: 2014 }]);
    const staff = parseOnboarding({ ...valid, role: "paralegal", bars }, now);
    expect(staff.ok && staff.value.bars).toEqual([]);
    expect(parseOnboarding({ ...valid, bars: [{ state: "NY", barNumber: "", admittedYear: "2031" }] }, now)).toMatchObject({ ok: false, errors: { bars: "Check your bar admissions" } });
    expect(parseOnboarding({ ...valid, bars: ["x", null] }, now)).toMatchObject({ ok: true });
  });

  it("checks the bar step's rows one by one", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const empty = { state: "NY", barNumber: "", admittedYear: "" };
    expect(parseBarRows([empty], now).ok).toBe(true);
    expect(parseBarRows([empty, { ...empty, state: "NJ" }], now, true).errors).toEqual([{ barNumber: "Add your bar number" }, {}]);
    expect(parseBarRows([empty, { ...empty, state: "NJ", barNumber: "77" }], now, true)).toMatchObject({ ok: true, bars: [{ state: "NJ" }] });
    expect(parseBarRows([{ ...empty, barNumber: "1" }, { ...empty, barNumber: "2" }], now).errors[1]).toEqual({ state: "You already added this state" });
  });

  it("starts research in the state they chose, if it is one of theirs", () => {
    const r = parseOnboarding({ ...valid, jurisdiction: "NY" });
    expect(r.ok && r.value.jurisdiction).toBe("New York");
    const other = parseOnboarding({ ...valid, jurisdiction: "CA" });
    expect(other.ok && other.value.jurisdiction).toBe("New Jersey");
  });

  it("makes a solo workspace size solo, whatever size was sent", () => {
    const r = parseOnboarding({ ...valid, setup: "solo", size: "201_plus" });
    expect(r.ok && r.value.size).toBe("solo");
  });

  it("gives a student no firm title", () => {
    const r = parseOnboarding({ ...valid, role: "student", school: " Kingsbridge  Law School ", schoolYear: "2l" });
    expect(r.ok && [r.value.title, r.value.persona, r.value.school, r.value.schoolYear]).toEqual([null, "student", "Kingsbridge Law School", "2l"]);
    expect(parseOnboarding({ ...valid, role: "student" })).toMatchObject({ ok: false, errors: { school: "Add your school" } });
  });

  it("reports every problem at once, and never saves 'joining'", () => {
    const r = parseOnboarding({ setup: "joining", states: ["ZZ"], practiceAreas: [] });
    expect(r.ok).toBe(false);
    expect(Object.keys(!r.ok ? r.errors : {}).sort()).toEqual(
      ["answerLength", "citationStyle", "firmName", "name", "practiceAreas", "role", "setup", "states"].sort(),
    );
  });

  it("asks a firm for its size and drops a time zone it doesn't know", () => {
    const r = parseOnboarding({ ...valid, size: "solo" });
    expect(!r.ok && r.errors.size).toBeTruthy();
    const tz = parseOnboarding({ ...valid, timezone: "Mars/Olympus" });
    expect(tz.ok && tz.value.timezone).toBeNull();
  });
});

describe("helpers", () => {
  it("suggests a solo practice's name, and nothing for a firm", () => {
    expect(suggestedFirmName(" Robin Vale ", "solo")).toBe("Robin Vale Law");
    expect(suggestedFirmName("Robin Vale", "firm")).toBe("");
  });

  it("names the first state", () => {
    expect(jurisdictionFor(["CA", "NY"])).toBe("California");
    expect(jurisdictionFor([])).toBeNull();
  });
});

describe("suggestedHeadline", () => {
  it("says what the first three areas help with, and always fits", () => {
    expect(suggestedHeadline([])).toBe("");
    expect(suggestedHeadline(["family"])).toBe("I help people with divorce and custody.");
    expect(suggestedHeadline(["estate_planning", "family"])).toBe("I help people with wills and trusts, and divorce and custody.");
    const longest = PRACTICE_AREAS.map((p) => p.id).sort((a, b) => suggestedHeadline([b]).length - suggestedHeadline([a]).length);
    expect(suggestedHeadline(longest).length).toBeLessThanOrEqual(HEADLINE_MAX);
  });
});
