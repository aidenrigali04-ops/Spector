import { describe, expect, it } from "vitest";
import { AD_RULES_READ, adNotes, adStates, certificationLines, certifiedBy, closingLines, feeMeans, firmAdNotes, firmClosingLines, keepLongest, STATE_AD_RULES, stateNames, tellsResults } from "./ad-rules";
import { EMPTY_FIRM_PAGE, type FirmPage } from "./firm-page";
import { EMPTY_MEMBER_PROFILE, parseCertifications, parseMemberProfile, profileCopy, type MemberProfile } from "./member-profile";
import { US_STATES } from "./profile";

/** A lawyer whose page can be reached, so only what's under test is left to say. */
const page = (p: Partial<MemberProfile> = {}): MemberProfile => ({
  ...EMPTY_MEMBER_PROFILE,
  practicingLawyer: true,
  phone: "(212) 555-0142",
  street: "400 Madison Avenue",
  city: "New York",
  ...p,
});
const ids = (p: Partial<MemberProfile>, ...states: string[]) => adNotes(page(p), states).map((n) => n.id);

describe("the states' rules", () => {
  it("are for real states, and were read on a day we can name", () => {
    const codes = US_STATES.map((s) => s.code);
    expect(Object.keys(STATE_AD_RULES).filter((s) => !codes.includes(s))).toEqual([]);
    expect(AD_RULES_READ).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("follow where someone is admitted and works, but not a claim that was turned down", () => {
    expect(adStates([{ state: "OH", status: "verified" }, { state: "IN", status: "rejected" }, { state: "KY", status: "pending" }], "OH")).toEqual(["OH", "KY"]);
    expect(stateNames(["OH", "IN", "AL"])).toBe("Ohio, Indiana and Alabama");
    expect(keepLongest(["NY", "NJ", "ID"])).toMatchObject({ name: "New Jersey", years: 3 });
    expect(keepLongest(["NY"])).toBeNull();
  });
});

describe("what a lawyer is told to look at", () => {
  it("says nothing about an ordinary page", () => {
    const plain = [
      "Employment lawyer for growing companies",
      "I do my best for every client, and your best interests come first.",
      "Cross-examined the other side’s expert witnesses in a class action certified in 2019.",
      "I drafted personal guarantees for lenders and leading cases on the point.",
      "Leading a trial team of six. The best way to reach me is by phone.",
      "You can call me before you sign anything.",
      "I am not board certified.",
    ];
    for (const bio of plain) expect(ids({ bio }, "OH", "SC", "FL", "CA", "NV"), bio).toEqual([]);
  });

  it.each([
    ["I specialize in family law.", "This word needs a certificate under Ohio’s Rule 7.4.", "I focus on family law."],
    ["Our firm specializes in wills.", "This word needs a certificate under Ohio’s Rule 7.4.", "Our firm focuses on wills."],
  ])("knows “specialist” needs a certificate in Ohio, and offers other words: %s", (bio, says, text) => {
    expect(adNotes(page({ bio }), ["OH"])).toEqual([expect.objectContaining({ id: "specialist", field: "bio", says, fix: expect.objectContaining({ text }) })]);
  });

  it("keeps to what each state asks about that word", () => {
    const bio = "A specialist in divorce.";
    expect(ids({ bio }, "NY", "CA", "GA", "MA", "ND")).toEqual([]);
    expect(adNotes(page({ bio }), ["PA"])[0]!.says).toBe("Use this only if you can prove it, under Pennsylvania’s Rule 7.2. Pennsylvania also wants it to say you aren’t certified.");
    expect(adNotes(page({ bio }), ["MN"])[0]!.says).toContain("Board of Legal Certification");
    // Only some of them name the word "expert".
    expect(ids({ bio: "An expert in divorce." }, "OH")).toEqual([]);
    expect(ids({ bio: "An expert in divorce." }, "SC")).toEqual(["specialist"]);
    expect(adNotes(page({ bio }), ["OH", "IN", "NC"])[0]!.says).toBe("This word needs a certificate under Ohio’s Rule 7.4, Indiana’s Rule 7.4 and others.");
  });

  it("won't let “board certified” out without a name behind it", () => {
    for (const bio of ["Board certified in civil trial law.", "A certified family law specialist.", "Certified in elder law."]) {
      expect(adNotes(page({ bio }), ["NY"]), bio).toEqual([expect.objectContaining({ id: "certified", must: true })]);
      expect(ids({ bio, certifications: [{ field: "Civil trial law", by: "National Board of Trial Advocacy", approved: "aba" }] }, "NY"), bio).toEqual([]);
    }
  });

  it("catches a promise, a comparison and a fee without its costs", () => {
    for (const bio of ["We guarantee results.", "I have never lost a case.", "Success guaranteed.", "A 98% success rate.", "I guarantee I’ll win.", "We guarantee that you will be paid."])
      expect(ids({ bio }), bio).toEqual(["promise"]);
    // How they work is theirs to promise.
    for (const bio of ["I guarantee I’ll return your call the same day.", "We guarantee that we will answer within a day."]) expect(ids({ bio }), bio).toEqual([]);
    for (const bio of ["The best divorce lawyer in Ohio.", "One of the top trial lawyers in Texas.", "Second to none.", "New York’s #1 injury firm."]) expect(ids({ bio }), bio).toEqual(["comparison"]);
    for (const bio of ["No fee unless we win.", "No win, no fee.", "You pay nothing unless you recover."]) expect(ids({ bio }), bio).toEqual(["fee"]);
    expect(ids({ bio: "No fee unless we win.", feeModels: ["contingency"], contingencyCosts: "client" }, "TX")).toEqual([]);
    expect(ids({ headline: "The best divorce lawyer", hidden: ["headline"] })).toEqual([]);
  });

  it("asks who pays the costs only where a state does, and only of a contingent fee", () => {
    expect(ids({ feeModels: ["contingency"] }, "TX")).toEqual(["costs"]);
    expect(ids({ feeModels: ["contingency"] }, "NY")).toEqual([]);
    expect(ids({ feeModels: ["hourly"] }, "TX")).toEqual([]);
    expect(adNotes(page({ feeModels: ["contingency"] }), ["CA"])[0]!.says).toBe("Say who pays the costs if a case is lost. California’s Business and Professions Code § 6157.2 asks for it.");
  });

  it("asks for the address, phone or town a state wants, once", () => {
    const none = { phone: "", street: "", city: "" };
    expect(adNotes(page(none), ["OH"]).map((n) => n.says)).toEqual(["Add your office’s address. Ohio’s Rule 7.2 asks for it."]);
    expect(adNotes(page(none), ["NY"])[0]!.says).toBe("Add a phone number, an email address or your office’s address. New York’s Rule 7.1 asks for it.");
    expect(adNotes(page({ ...none, city: "Austin" }), ["TX"])).toEqual([]);
    expect(ids({ ...none, city: "Austin", hidden: ["location"] }, "TX")).toEqual(["reach"]);
    expect(ids(none, "NY", "OH", "TX")).toEqual(["reach"]);
    expect(ids({ ...none, hidden: [] }, "NY")).toEqual([]);
    // Pennsylvania wants both the town and a way to reach them.
    expect(ids({ ...none, city: "Erie" }, "PA")).toEqual(["reach"]);
    expect(ids(none, "NJ", "UT")).toEqual([]);
  });

  it("points out what single states say about certificates, awards and sums", () => {
    const certifications: MemberProfile["certifications"] = [{ field: "Family law", by: "A board", approved: "state" }];
    expect(adNotes(page({ certifications }), ["TX"])[0]!.says).toBe("Texas’s Rule 7.02 counts only certificates from the Texas Board of Legal Specialization or an organization it accredits.");
    expect(adNotes(page({ certifications }), ["WV"])[0]!.says).toContain("doesn’t let a lawyer be called a certified specialist");
    expect(ids({ bio: "Named to Super Lawyers in 2025." }, "CA")).toEqual(["award"]);
    expect(ids({ bio: "Named to Best Lawyers in America." }, "NY")).toEqual([]);
    expect(ids({ experience: [{ title: "Injury trial", detail: "A $2.4 million verdict." }] }, "NV")).toEqual(["amount"]);
    expect(ids({ bio: "Consultations are $200 an hour." }, "NV")).toEqual([]);
  });

  it("leaves a student's page alone, and says which entry it means", () => {
    expect(adNotes({ ...EMPTY_MEMBER_PROFILE, lawStudent: true, bio: "The best attorney you’ll meet, guaranteed results." }, ["OH"])).toEqual([]);
    expect(adNotes(page({ experience: [{ title: "Clerk" }, { title: "Trial lawyer", detail: "I specialize in appeals." }] }), ["OH"])).toEqual([expect.objectContaining({ id: "specialist", entry: 1, fix: undefined })]);
  });
});

describe("what a firm is told to look at", () => {
  const firm = (p: Partial<FirmPage> = {}): FirmPage => ({ ...EMPTY_FIRM_PAGE, phone: "(201) 555-0133", street: "30 Montgomery Street", city: "Jersey City", state: "NJ", ...p });
  const about = (text: string, ...states: string[]) => firmAdNotes(firm({ about: text }), states).map((n) => n.id);

  it("says nothing about an ordinary page, wherever its lawyers are admitted", () => {
    const plain = firm({ headline: "Family law for Brooklyn and Queens", about: "We’re three lawyers who handle divorce, custody and support. We answer calls the same day." });
    expect(firmAdNotes(plain, US_STATES.map((s) => s.code))).toEqual([]);
  });

  it("reads the same words a lawyer’s page is read for, and nothing holds it back", () => {
    const notes = firmAdNotes(firm({ headline: "The best injury firm in New Jersey", about: "We guarantee results. No fee unless we win." }), ["NJ"]);
    expect(notes.map((n) => [n.field, n.id])).toEqual([
      ["headline", "comparison"],
      ["about", "promise"],
      ["about", "fee"],
    ]);
    expect(notes.every((n) => !("must" in n))).toBe(true);
    expect(notes[2]!.says).toBe("Say who pays the costs if the case is lost, beside this.");
    expect(about("No fee unless we win. If we don’t, you still pay the costs, like filing fees.", "NJ")).toEqual([]);
  });

  it("asks which lawyer is certified, and by whom", () => {
    const [note] = firmAdNotes(firm({ about: "Our board certified trial lawyers handle injury cases." }), ["NJ"]);
    expect(note).toMatchObject({ id: "certified", field: "about", says: "Name the lawyer who is, and who certified them. Nearly every state asks for it." });
    expect(note).not.toHaveProperty("must");
    expect(about("Maya Moran is certified as a civil trial attorney by the Supreme Court of New Jersey.", "NJ")).toEqual([]);
  });

  it("asks once for the address or phone a state wants", () => {
    const states = US_STATES.map((s) => s.code);
    const asks = (p: Partial<FirmPage>, only = states) => firmAdNotes(firm(p), only).map((n) => [n.id, n.field, /^Add [^.]+/.exec(n.says)![0]]);
    expect(asks({ phone: "", street: "", city: "" })).toEqual([["reach", "street", "Add your office’s address"]]);
    expect(asks({ city: "" })).toEqual([["reach", "city", "Add your office’s address"]]);
    expect(asks({ city: "" }, ["TX"])).toEqual([["reach", "city", "Add the town your office is in"]]);
    expect(asks({ phone: "", street: "" }, ["NY"])).toEqual([["reach", "phone", "Add a phone number or your office’s address"]]);
    expect(asks({ street: "" }, ["NY"])).toEqual([]);
  });

  it("puts at the foot what the page’s own words call for", () => {
    expect(firmClosingLines({ headline: null, about: null }, ["NY"])).toEqual([]);
    expect(firmClosingLines({ headline: "Trial lawyers", about: "We won a $2 million verdict." }, ["NY"])).toEqual([expect.stringContaining("Past results")]);
    expect(firmClosingLines({ headline: "Named to Super Lawyers", about: null }, ["NJ"])).toEqual(["No aspect of this advertisement has been approved by the Supreme Court of New Jersey."]);
    expect(firmClosingLines({ headline: null, about: null }, ["MO"])).toHaveLength(1);
  });
});

describe("what a page says by itself", () => {
  const copy = (p: Partial<MemberProfile>) => profileCopy(page(p), { name: "Elena Park", title: null, email: "e@park.example" }, "Park & Osei");

  it("explains a contingent fee, with the costs or a nudge to ask", () => {
    expect(feeMeans("hourly", {})).toBe("You pay for the time they spend.");
    expect(feeMeans("contingency", {})).toBe("Their fee is a share of what you recover. Ask who pays the costs, like filing fees and experts, if you lose.");
    expect(feeMeans("contingency", { contingencyCosts: "client", contingencyBase: "before" }, ["NV"])).toBe(
      "Their fee is a share of what you recover, worked out before the case’s costs come off. If you lose, there’s no fee, but you still pay the costs, like filing fees and experts. You may have to pay the other side’s fees and costs.",
    );
  });

  it("adds a state's own sentences only for that state", () => {
    expect(closingLines(copy({}), ["NY"])).toEqual([]);
    expect(closingLines(copy({}), ["MO"])).toEqual(["The choice of a lawyer is an important decision and should not be based solely upon advertisements."]);
    expect(closingLines(copy({ bio: "Named to Super Lawyers." }), ["NJ", "IL"])).toHaveLength(2);
    expect(closingLines(copy({ bio: "I won a $90,000 verdict." }), ["NY"])).toEqual([expect.stringContaining("Past results")]);
    expect(tellsResults(copy({ bio: "I help tenants." }))).toBe(false);
    const cert = { field: "Trial law", by: "NBTA", approved: "aba" } as const;
    expect(certificationLines([cert], ["RI", "ND"])).toHaveLength(1);
    expect(certificationLines([{ ...cert, approved: "none" }], ["RI", "ND"])).toHaveLength(2);
    expect(certificationLines([], ["RI", "ND", "IL"])).toEqual([]);
    expect(["National Board of Trial Advocacy", "The Supreme Court of New Jersey", "NBTA"].map((by) => certifiedBy({ by }))).toEqual([
      "Certified by the National Board of Trial Advocacy",
      "Certified by the Supreme Court of New Jersey",
      "Certified by NBTA",
    ]);
  });
});

describe("the new fields", () => {
  it("keep a certificate that says what and who, and drop an empty one", () => {
    const now = new Date("2026-12-24T12:00:00Z");
    expect(parseCertifications([{ field: " Elder  law ", by: "NELF", year: "2019", approved: "aba" }, { field: "", by: "" }], now)).toEqual({ ok: true, value: [{ field: "Elder law", by: "NELF", year: 2019, approved: "aba" }] });
    expect(parseCertifications([{ field: "Elder law", by: "" }], now).ok).toBe(false);
    expect(parseCertifications([{ field: "Elder law", by: "NELF", year: 2031 }], now).ok).toBe(false);
    expect(parseCertifications(Array.from({ length: 5 }, () => ({ field: "a", by: "b" })), now).ok).toBe(false);
  });

  it("belong to lawyers, and the costs to a contingent fee", () => {
    const raw = { ...page({ feeModels: ["hourly"], contingencyCosts: "firm", certifications: [{ field: "Tax", by: "Bar", approved: "state" }] }) };
    const hourly = parseMemberProfile(raw);
    expect(hourly.ok && hourly.profile.contingencyCosts).toBeNull();
    const student = parseMemberProfile({ ...raw, practicingLawyer: false, lawStudent: true });
    expect(student.ok && [student.profile.phone, student.profile.street, student.profile.certifications]).toEqual(["", "", []]);
    const bad = parseMemberProfile({ ...raw, phone: "call me" });
    expect(!bad.ok && bad.errors.phone).toBeTruthy();
    expect(profileCopy(page({ hidden: ["location"] }), { name: "E", title: null, email: "" }, "F")).not.toHaveProperty("street");
  });
});
