import { describe, expect, it } from "vitest";
import { EMPTY_MEMBER_PROFILE, parseMemberProfile, placeLine, profileCopy, splitLanguages } from "./member-profile";

const lawyer = { ...EMPTY_MEMBER_PROFILE, practicingLawyer: true };

describe("parseMemberProfile", () => {
  it("tidies a profile and keeps the lists' own order", () => {
    const r = parseMemberProfile({
      ...lawyer,
      headline: "  Employment   lawyer ",
      bio: "\nTen years.\n\nAdvising employers.\n",
      practiceAreas: ["litigation", "employment"],
      languages: [" English", "spanish", "English"],
      consultFee: 0,
      consultMinutes: 30,
      feeModels: ["flat", "hourly", "barter"],
      meets: ["video", "office"],
      city: " Newark ",
      state: "NJ",
      visibility: "public",
      hidden: ["languages", "email"],
    });
    expect(r).toEqual({
      ok: true,
      profile: {
        practicingLawyer: true,
        lawStudent: false,
        school: "",
        schoolYear: null,
        internTerm: null,
        skills: [],
        openToRequests: true,
        headline: "Employment lawyer",
        bio: "Ten years.\n\nAdvising employers.",
        experience: [],
        practiceAreas: ["employment", "litigation"],
        consultFee: 0,
        consultMinutes: 30,
        feeModels: ["hourly", "flat"],
        contingencyCosts: null,
        contingencyBase: null,
        certifications: [],
        phone: "",
        street: "",
        meets: ["office", "video"],
        languages: ["English", "spanish"],
        city: "Newark",
        state: "NJ",
        visibility: "public",
        hidden: ["languages", "email"],
      },
    });
  });

  it("keeps what clients ask about to lawyers, within the limits", () => {
    const r = parseMemberProfile({ ...EMPTY_MEMBER_PROFILE, consultFee: 50, feeModels: ["flat"], meets: ["video"] });
    expect(r.ok && [r.profile.consultFee, r.profile.feeModels, r.profile.meets]).toEqual([null, [], []]);
    for (const consultFee of [-1, 12.5, 5001, "free"]) {
      const bad = parseMemberProfile({ ...lawyer, consultFee });
      expect(!bad.ok && bad.errors.consultFee).toMatch(/whole dollars/);
    }
  });

  it("keeps someone who isn't a practicing lawyer inside the firm", () => {
    const r = parseMemberProfile({ ...EMPTY_MEMBER_PROFILE, visibility: "link" });
    expect(!r.ok && r.errors.visibility).toMatch(/lawyer's or a law student's/);
  });

  it("reports every problem at once", () => {
    const r = parseMemberProfile({ ...lawyer, headline: "x".repeat(121), practiceAreas: ["astrology"], state: "ZZ", hidden: ["salary"], languages: Array(11).fill("Klingon") });
    expect(Object.keys(!r.ok ? r.errors : {}).sort()).toEqual(["headline", "hidden", "languages", "practiceAreas", "state"]);
  });
});

describe("profileCopy", () => {
  it("shows what isn't hidden, and the email only when shown", () => {
    const p = { ...lawyer, headline: "Employment lawyer", languages: ["English"], city: "Newark", state: "NJ", hidden: ["languages", "email"] as const };
    const person = { name: "Ari Lane", title: "Attorney", email: "ari@park.example" };
    expect(profileCopy({ ...p, hidden: [...p.hidden] }, person, "Park & Lane LLP")).toEqual({
      kind: "lawyer", name: "Ari Lane", title: "Attorney", firm: "Park & Lane LLP", headline: "Employment lawyer", city: "Newark", state: "NJ",
    });
    expect(profileCopy({ ...p, hidden: [] }, person, "Park & Lane LLP")).toMatchObject({ email: "ari@park.example", languages: ["English"] });
    const withPhoto = { ...person, photo: "5d0c2c1e-8f5a-4f39-9a37-2b3c4d5e6f70" };
    expect(profileCopy({ ...p, hidden: [] }, withPhoto, "Park & Lane LLP").photo).toBe(withPhoto.photo);
    expect(profileCopy({ ...p, hidden: ["photo"] }, withPhoto, "Park & Lane LLP").photo).toBeUndefined();
  });
});

describe("helpers", () => {
  it("splits typed languages", () => {
    expect(splitLanguages("English, Spanish; english\nKorean")).toEqual(["English", "Spanish", "Korean"]);
  });
  it("writes a place", () => {
    expect(placeLine("Newark", "NJ")).toBe("Newark, New Jersey");
    expect(placeLine(null, "NY")).toBe("New York");
    expect(placeLine("", null)).toBe("");
  });
});
