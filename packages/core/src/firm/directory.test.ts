import { describe, expect, it } from "vitest";
import { parseBarAdmission, parseConsultation, parseDirectoryQuery, parseInterview, studentLine, termLabel, upcomingTerms } from "./directory";
import { EMPTY_MEMBER_PROFILE, parseMemberProfile, profileCopy } from "./member-profile";

const NOW = new Date("2026-12-22T12:00:00Z");

describe("directory search", () => {
  it("keeps the words that tell people apart and ignores choices not on the lists", () => {
    const q = parseDirectoryQuery({ q: "  Family lawyer in  Brooklyn who speaks Korean", area: "family", state: "ny", term: "winter-2027", page: "0" });
    expect(q).toMatchObject({ words: ["family", "brooklyn", "korean"], area: "family", state: "NY", term: null, page: 1 });
    expect(parseDirectoryQuery({ area: "magic", state: "ZZ", page: "3" })).toMatchObject({ area: null, state: null, page: 3, words: [] });
  });
});

describe("a search for a lawyer", () => {
  it("reads a sentence, holds to choices, and can be asked for the exact words", () => {
    const q = "divorce in Newark, New Jersey, speaks Korean";
    expect(parseDirectoryQuery({ q, meets: "video", fee: "flat", free: "1", language: "spanish" }, "lawyer")).toMatchObject({
      read: { area: "family", state: "NJ", language: "Korean" }, words: ["newark"], area: null, meets: "video", fee: "flat", free: true, language: "Spanish",
    });
    expect(parseDirectoryQuery({ q, area: "all" }, "lawyer")).toMatchObject({ read: null, everyArea: true, area: null });
    expect(parseDirectoryQuery({ q: "Elena Park" }, "lawyer")).toMatchObject({ read: null, words: ["elena", "park"] });
    // Students are searched for as typed.
    expect(parseDirectoryQuery({ q }).read).toBeNull();
  });
});

describe("students", () => {
  it("offers terms from the one under way", () => {
    expect(upcomingTerms(NOW).map((t) => t.id)).toEqual(["fall-2026", "spring-2027", "summer-2027", "fall-2027", "spring-2028", "summer-2028"]);
    expect(termLabel("summer-2027")).toBe("Summer 2027");
  });

  it("says who they are", () => {
    expect(studentLine("Kingsbridge Law School", "2l")).toBe("Second-year law student at Kingsbridge Law School");
    expect(studentLine("Kingsbridge Law School", "graduate")).toBe("Law graduate, Kingsbridge Law School");
    expect(studentLine(null, null)).toBe("Law student");
  });

  it("publish with a school, and their copy names no firm", () => {
    const base = { ...EMPTY_MEMBER_PROFILE, lawStudent: true, visibility: "public" as const };
    expect(parseMemberProfile(base)).toMatchObject({ ok: false, errors: { school: expect.any(String) } });
    const r = parseMemberProfile({ ...base, school: "Kingsbridge Law School", skills: ["Moot court", "moot court"], internTerm: "summer-2027" });
    if (!r.ok) throw new Error("refused");
    expect(r.profile.skills).toEqual(["Moot court"]);
    const copy = profileCopy(r.profile, { name: "Noah Reyes", title: "Attorney", email: "n@x.example" }, "Noah's workspace");
    expect(copy).toEqual({ kind: "student", name: "Noah Reyes", school: "Kingsbridge Law School", term: "summer-2027", skills: ["Moot court"] });
  });

  it("are never lawyers too", () => {
    const r = parseMemberProfile({ ...EMPTY_MEMBER_PROFILE, lawStudent: true, practicingLawyer: true });
    expect(r.ok && r.profile.lawStudent).toBe(false);
  });
});

describe("the forms", () => {
  it("check a consultation request", () => {
    expect(parseConsultation({ name: " Maya  Chen ", email: "Maya@X.example", phone: "", message: "Custody", others: "Theo Chen\n\ntheo chen\nStonecraft" })).toEqual({
      ok: true,
      value: { name: "Maya Chen", email: "maya@x.example", phone: null, message: "Custody", others: ["Theo Chen", "Stonecraft"] },
    });
    const bad = parseConsultation({ name: "", email: "nope", phone: "call me", message: " " });
    expect(!bad.ok && Object.keys(bad.errors).sort()).toEqual(["email", "message", "name", "phone"]);
  });

  it("put interview times in order and refuse past, missing or extra ones", () => {
    const t = (d: string) => `2027-01-${d}T15:00:00.000Z`;
    const r = parseInterview({ message: "Hi", times: [t("14"), "", t("12"), t("12")] }, NOW);
    expect(r.ok && r.value.times).toEqual([t("12"), t("14")]);
    for (const times of [[], ["2026-01-01T00:00:00Z"], ["soon"], [t("12"), t("13"), t("14"), t("15")]])
      expect(parseInterview({ message: "Hi", times }, NOW).ok).toBe(false);
  });

  it("check a bar admission", () => {
    expect(parseBarAdmission({ state: "NY", barNumber: " 5123456 ", admittedYear: "2014" }, NOW)).toEqual({ ok: true, value: { state: "NY", barNumber: "5123456", admittedYear: 2014 } });
    expect(parseBarAdmission({ state: "XX", barNumber: "--", admittedYear: "2031" }, NOW).ok).toBe(false);
  });
});
