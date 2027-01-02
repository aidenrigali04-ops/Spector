import type { LawSection, LawText } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { dayInWords, hasSubsections, quotedFromSection, statuteChecks, subsectionStart } from "./statute";

const RELEASE = { corpus: "usc", release: "119-162not155", through: "2026-12-17" };
const section = (over: Partial<LawSection> = {}): LawSection => ({
  corpus: "usc",
  title: "42",
  section: "1983",
  heading: "Civil action for deprivation of rights",
  body: "Every person who, under color of any statute, ordinance, regulation, custom, or usage, of any State, subjects any citizen to the deprivation of any rights, privileges, or immunities secured by the Constitution and laws, shall be liable to the party injured in an action at law.",
  credit: "",
  status: "",
  chapter: "CHAPTER 21—CIVIL RIGHTS",
  titleName: "THE PUBLIC HEALTH AND WELFARE",
  ...over,
});
const TITLE_VII = section({
  section: "2000e-2",
  heading: "Unlawful employment practices",
  body: "(a) Employer practices It shall be an unlawful employment practice for an employer—\n(1) to fail or refuse to hire or to discharge any individual because of such individual’s race, color, religion, sex, or national origin; or\n(2) to limit, segregate, or classify his employees.\n(b) Employment agency practices It shall be an unlawful employment practice for an employment agency to fail or refuse to refer for employment any individual.",
});
const law = (sections: LawSection[] | null): LawText => ({
  section: async () => (sections === null ? null : { release: RELEASE, sections }),
  search: async () => null,
});
const cited = (text: string, quotedText: string | null = null) => ({ rawText: text, fullText: text, quotedText });
const by = async (text: string, sections: LawSection[] | null, quoted: string | null = null) => {
  const got = await statuteChecks(cited(text, quoted), law(sections));
  return got && Object.fromEntries(got.map((r) => [r.kind, r]));
};

describe("a United States Code citation", () => {
  it("passes what code can read of a section in force, and leaves support unjudged", async () => {
    const got = (await by("42 U.S.C. § 1983", [section()]))!;
    expect(Object.keys(got)).toHaveLength(6);
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "42 U.S.C. § 1983 is in the United States Code, current through Dec 17, 2026" });
    expect(got.existence!.evidenceText).toContain("Every person who, under color of any statute");
    expect(got.metadata).toMatchObject({ outcome: "pass", reason: 'It is headed "Civil action for deprivation of rights"' });
    expect(got.pin_cite!.outcome).toBe("not_applicable");
    expect(got.quote_fidelity!.outcome).toBe("not_applicable");
    expect(got.proposition_support).toMatchObject({ outcome: "out_of_coverage" });
    expect(got.treatment).toMatchObject({ outcome: "pass" });
    expect(got.treatment!.reason).toContain("Court decisions on the section are not checked");
  });

  it("fails a section the Code does not have", async () => {
    const got = (await by("42 U.S.C. § 1983z", []))!;
    expect(got.existence).toMatchObject({ outcome: "fail", reason: "No section 1983z in Title 42 of the United States Code, current through Dec 17, 2026" });
    expect(got.treatment!.outcome).toBe("not_applicable");
  });

  it("warns that a section was repealed, and does not compare words with it", async () => {
    const got = (await by("42 U.S.C. § 1984", [section({ section: "1984", heading: "Omitted", body: "", status: "repealed" })], "any words"))!;
    expect(got.existence!.outcome).toBe("pass");
    expect(got.treatment).toMatchObject({ outcome: "warn" });
    expect(got.treatment!.reason).toContain("42 U.S.C. § 1984 was repealed");
    expect(got.quote_fidelity!.outcome).toBe("uncertain");
  });

  it("checks the levels cited below the section", async () => {
    expect((await by("42 U.S.C. § 2000e-2(a)(1)", [TITLE_VII]))!.pin_cite).toMatchObject({ outcome: "pass", reason: "The section has a subsection (a)(1)" });
    expect((await by("42 U.S.C. § 2000e-2(b)(1)", [TITLE_VII]))!.pin_cite).toMatchObject({ outcome: "fail" });
    expect((await by("42 U.S.C. § 2000e-2(z)", [TITLE_VII]))!.pin_cite).toMatchObject({ outcome: "fail" });
  });

  it("passes words the section has and fails words it does not", async () => {
    expect((await by("42 U.S.C. § 1983", [section()], "“shall be liable to the party injured”"))!.quote_fidelity!.outcome).toBe("pass");
    expect((await by("42 U.S.C. § 1983", [section()], "shall be strictly liable to the party injured"))!.quote_fidelity!.outcome).toBe("warn");
  });

  it("reads a year after the section as a year, and the first section of a range", async () => {
    expect((await by("42 U.S.C. § 1983 (2018)", [section()]))!.pin_cite!.outcome).toBe("not_applicable");
    const asked: string[] = [];
    const ranged: LawText = {
      section: async (c) => {
        asked.push(c.section);
        return { release: RELEASE, sections: c.section === "1331" ? [section({ title: "28", section: "1331", heading: "Federal question" })] : [] };
      },
      search: async () => null,
    };
    const got = (await statuteChecks(cited("28 U.S.C. §§ 1331–1332"), ranged))!;
    expect(asked).toEqual(["1331-1332", "1331"]);
    // Without "§§" a hyphen is the number's own: a made-up section must not pass as the one before the hyphen.
    expect((await statuteChecks(cited("28 U.S.C. § 1331-9"), ranged))!.find((r) => r.kind === "existence")!.outcome).toBe("fail");
    expect(got.find((r) => r.kind === "existence")).toMatchObject({ outcome: "pass", reason: "28 U.S.C. § 1331 is in the United States Code, current through Dec 17, 2026" });
  });

  it("reads a regulation the same way, and names the Code of Federal Regulations", async () => {
    const reg = section({ corpus: "cfr", title: "29", section: "1604.11", heading: "Sexual harassment.", body: "(a) Harassment on the basis of sex is a violation of section 703 of title VII.\n(b) The Commission will look at the record as a whole." });
    const got = (await by("29 C.F.R. § 1604.11(a)", [reg], "Harassment on the basis of sex is a violation"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "29 C.F.R. § 1604.11 is in the Code of Federal Regulations, current through Dec 17, 2026" });
    expect(got.metadata!.reason).toBe('It is headed "Sexual harassment"');
    expect(got.pin_cite!.outcome).toBe("pass");
    expect(got.quote_fidelity!.outcome).toBe("pass");
    expect((await by("29 C.F.R. § 1604.11", [section({ corpus: "cfr", title: "29", section: "1604.11", heading: "[Reserved]", body: "", status: "reserved" })]))!.treatment!.reason).toContain("is reserved and has no text");
  });

  it("says when an amendment is printed beside the text in force", async () => {
    const got = (await by("42 U.S.C. § 1983", [section(), section({ body: "A later text." })]))!;
    expect(got.treatment).toMatchObject({ outcome: "warn" });
    expect(got.treatment!.reason).toContain("More than one text");
  });

  it("reads a court rule, in a rule's words", async () => {
    const rule = section({ corpus: "frcp", title: "rules", section: "12", heading: "Defenses and Objections", body: "(b) How to Present Defenses.\nA party may assert the following defenses by motion:\n(6) failure to state a claim upon which relief can be granted; and" });
    const got = (await by("Fed. R. Civ. P. 12(b)(6)", [rule], "failure to state a claim upon which relief can be granted"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "Fed. R. Civ. P. 12 is in the Federal Rules of Civil Procedure, current through Dec 17, 2026" });
    expect(got.pin_cite).toMatchObject({ outcome: "pass", reason: "The rule has a subdivision (b)(6)" });
    expect(got.quote_fidelity).toMatchObject({ outcome: "pass", reason: "The quoted words are in the rule" });
    expect(got.proposition_support!.reason).toBe("Whether the rule says what the sentence says isn't checked yet");
    expect((await by("Fed. R. Civ. P. 99", []))!.existence).toMatchObject({ outcome: "fail", reason: "No Rule 99 in the Federal Rules of Civil Procedure, current through Dec 17, 2026" });
    const gone = (await by("Fed. R. Civ. P. 74", [section({ corpus: "frcp", title: "rules", section: "74", heading: "[Abrogated]", body: "", status: "abrogated" })]))!;
    expect(gone.treatment!.reason).toContain("Fed. R. Civ. P. 74 was abrogated");
  });

  it("reads the levels and the number's own parentheses from the document, past where the extractor stopped", async () => {
    const asked: string[] = [];
    const law: LawText = {
      section: async (c) => {
        asked.push(`${c.corpus} ${c.title} ${c.section}`);
        return { release: RELEASE, sections: [section({ corpus: "cfr", title: "26", section: "1.401(k)-1", heading: "Certain cash or deferred arrangements.", body: "(a) General rules.\n(2) Rules applicable to cash or deferred arrangements generally." })] };
      },
      search: async () => null,
    };
    const got = (await statuteChecks({ rawText: "26 C.F.R. § 1.401", fullText: "26 C.F.R. § 1.401", quotedText: null, written: "26 C.F.R. § 1.401(k)-1(a)(2) (2024), and then more of the document" }, law))!;
    expect(asked).toEqual(["cfr 26 1.401(k)-1"]);
    expect(got.find((r) => r.kind === "pin_cite")).toMatchObject({ outcome: "pass", reason: "The section has a subsection (a)(2)" });
  });

  it("reads a California section, in California's words", async () => {
    const slapp = section({ corpus: "ca", title: "ccp", section: "425.16", heading: "", titleName: "Code of Civil Procedure", chapter: "ARTICLE 1. General Provisions", body: "(a) The Legislature finds and declares.\n(b) (1) A cause of action against a person arising from any act of that person in furtherance of the person’s right of petition or free speech shall be subject to a special motion to strike.\n(2) In making its determination, the court shall consider the pleadings." });
    const got = (await by("Code Civ. Proc., § 425.16, subd. (b)(1)", [slapp], "shall be subject to a special motion to strike"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "Cal. Civ. Proc. Code § 425.16 is in the California Code of Civil Procedure, current through Dec 17, 2026" });
    expect(got.metadata).toMatchObject({ outcome: "pass", reason: 'It is under "ARTICLE 1. General Provisions"' });
    expect(got.pin_cite).toMatchObject({ outcome: "pass", reason: "The section has a subdivision (b)(1)" });
    expect(got.quote_fidelity!.outcome).toBe("pass");
    expect((await by("Cal. Penal Code § 99999", []))!.existence).toMatchObject({ outcome: "fail", reason: "No section 99999 in the California Penal Code, current through Dec 17, 2026" });
  });

  it("reads a Texas section and says which text was read, and flags one its publisher notes is unconstitutional", async () => {
    const murder = section({ corpus: "tx", title: "pe", section: "19.02", heading: "MURDER", titleName: "Penal Code", chapter: "CHAPTER 19. CRIMINAL HOMICIDE", body: "(a) In this section:\n(1) \"Adequate cause\" means cause.\n(b) A person commits an offense if the person:\n(1) intentionally or knowingly causes the death of an individual;" });
    const got = (await by("Tex. Penal Code Ann. § 19.02(b)(1)", [murder], "intentionally or knowingly causes the death of an individual"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "Tex. Penal Code § 19.02 is in the Texas Penal Code as the Legislature publishes it online (not the official version), files of Dec 17, 2026" });
    expect(got.metadata!.reason).toBe('It is headed "MURDER"');
    expect(got.pin_cite).toMatchObject({ outcome: "pass", reason: "The section has a subsection (b)(1)" });
    expect(got.quote_fidelity!.outcome).toBe("pass");
    const struck = (await by("Tex. Penal Code § 21.06", [section({ corpus: "tx", title: "pe", section: "21.06", heading: "HOMOSEXUAL CONDUCT", body: "(a) A person commits an offense.", status: "unconstitutional" })], "A person commits an offense"))!;
    expect(struck.quote_fidelity!.outcome).toBe("pass");
    expect(struck.treatment).toMatchObject({ outcome: "warn" });
    expect(struck.treatment!.reason).toContain("Tex. Penal Code § 21.06 was declared unconstitutional, as its publisher notes");
    // Separate sections given one number: the one that holds the quotation is the one read.
    const card = section({ corpus: "tx", title: "pe", section: "32.56", heading: "FRAUDULENT USE OF GIFT CARD", body: "(a) A person commits an offense if the person uses a gift card." });
    const deed = section({ corpus: "tx", title: "pe", section: "32.56", heading: "FALSE DEED", body: "(a) A person commits an offense if the person files a false deed." });
    const two = (await by("Tex. Penal Code § 32.56(a)", [card, deed], "files a false deed"))!;
    expect(two.metadata!.reason).toBe('It is headed "FALSE DEED"');
    expect(two.quote_fidelity!.outcome).toBe("pass");
    expect(two.treatment!.reason).toContain("separate sections given one number");
    const noted = (await by("Tex. Code Crim. Proc. art. 44.02", [section({ corpus: "tx", title: "cr", section: "44.02", heading: "DEFENDANT MAY APPEAL", body: "A defendant has the right of appeal.", status: "noted", credit: "The proviso in this article was repealed. || Acts 1965." })]))!;
    expect(noted.treatment).toMatchObject({ outcome: "warn" });
    expect(noted.treatment!.reason).toContain("carries a note from its publisher: “The proviso in this article was repealed.”");
    expect((await by("Tex. Code Crim. Proc. art. 99.99", []))!.existence!.reason).toContain("No section 99.99 in the Texas Code of Criminal Procedure");
  });

  it("reads a Florida section, its levels each on a line, and says whose text it is", async () => {
    const body = "(1) SHORT TITLE.—This section may be cited as the Act.\n(2) LIMITS.—\n(a)\n1. An action founded on negligence must be begun within 2 years, as subsection (5) provides.\n2. An action on a contract within 5 years.\n(b) An action for libel within 2 years.\n(3) No other limit applies.";
    const limits = section({ corpus: "fl", title: "fs", section: "95.11", heading: "Limitations other than for the recovery of real property", titleName: "Florida Statutes", chapter: "CHAPTER 95. LIMITATIONS OF ACTIONS", body });
    const got = (await by("§ 95.11(2)(a)1., Fla. Stat.", [limits], "An action founded on negligence must be begun within 2 years"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "Fla. Stat. § 95.11 is in the Florida Statutes as the Legislature publishes them online, read Dec 17, 2026" });
    expect(got.pin_cite).toMatchObject({ outcome: "pass", reason: "The section has a subsection (2)(a)(1)" });
    expect(got.quote_fidelity!.outcome).toBe("pass");
    expect(got.treatment!.outcome).toBe("pass");
    expect((await by("Fla. Stat. § 95.11(2)(b)", [limits]))!.pin_cite!.outcome).toBe("pass");
    // A level named only in a cross-reference, or under another level, is not there.
    expect((await by("Fla. Stat. § 95.11(5)", [limits]))!.pin_cite!.outcome).toBe("fail");
    expect((await by("Fla. Stat. § 95.11(3)(a)", [limits]))!.pin_cite!.outcome).toBe("fail");
    // A level's form is its depth's: "3." under (2)(a) is not subsection (3), "b." is not paragraph (b), and a made-up "(2)(c)" is not the "c." line.
    const dui = "(1) A person is guilty.\n(2)\n(a)\n1. For a first conviction.\n2. For a second.\n3. For a third.\na. By a fine.\nb. By a term.\nc. By both.\n(b) Any person.\n(3) Any person who causes damage:\n(a) Commits a misdemeanor.\n(4) The court shall place the offender on probation.";
    const drive = section({ corpus: "fl", title: "fs", section: "316.193", heading: "Driving under the influence; penalties", body: dui });
    expect(subsectionStart(dui, ["3"], "lines")).toBe(dui.indexOf("(3) Any person who"));
    expect(subsectionStart(dui, ["2", "a", "3", "b"], "lines")).toBe(dui.indexOf("b. By a term"));
    expect(subsectionStart(dui, ["2", "b"], "lines")).toBe(dui.indexOf("(b) Any person."));
    expect((await by("Fla. Stat. § 316.193(2)(c)", [drive]))!.pin_cite!.outcome).toBe("fail");
    expect((await by("Fla. Stat. § 316.193(1)(a)", [drive]))!.pin_cite!.outcome).toBe("fail");
    expect((await by("Fla. Stat. § 316.193(2)(a)4.", [drive]))!.pin_cite!.outcome).toBe("fail");
    expect((await by("Fla. Stat. § 316.193(3)(a)", [drive]))!.pin_cite!.outcome).toBe("pass");
    expect((await by("Fla. Stat. § 95.99", []))!.existence!.reason).toBe("No section 95.99 in the Florida Statutes as the Legislature publishes them online, read Dec 17, 2026");
    const ended = section({ corpus: "fl", title: "fs", section: "290.001", heading: "Popular name", body: "It may be cited as the Act.", status: "repealed", credit: "Repealed December 31, 2015, by s. 11, ch. 2005-287. || s. 1, ch. 82-119." });
    expect((await by("section 290.001, Florida Statutes", [ended]))!.treatment).toMatchObject({ outcome: "warn" });
    expect((await by("section 290.001, Florida Statutes", [ended]))!.treatment!.reason).toContain("was repealed: “Repealed December 31, 2015, by s. 11, ch. 2005-287.”");
  });

  it("reads a New York section, finds a subdivision printed as a numbered line, and says the text is not official", async () => {
    const murder = section({ corpus: "ny", title: "pen", section: "125.25", heading: "Murder in the second degree", titleName: "Penal Law", chapter: "Article 125. Homicide", body: "A person is guilty of murder in the second degree when:\n1. With intent to cause the death of another person, he causes the death of such person; except that it is an affirmative defense that:\n(a) (i) The defendant acted under the influence of extreme emotional disturbance.\n(b) The defendant's conduct consisted of causing or aiding a suicide.\n2. Under circumstances evincing a depraved indifference to human life.\n3. Acting alone, he commits robbery." });
    const got = (await by("Penal Law § 125.25 (1) (a)", [murder], "acted under the influence of extreme emotional disturbance"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "N.Y. Penal Law § 125.25 is in the New York Penal Law as the State Senate publishes it online (not an official source), current through Dec 17, 2026" });
    expect(got.pin_cite).toMatchObject({ outcome: "pass", reason: "The section has a subdivision (1)(a)" });
    expect(got.quote_fidelity!.outcome).toBe("pass");
    expect((await by("N.Y. Penal Law § 125.25(2)(a)", [murder]))!.pin_cite).toMatchObject({ outcome: "fail", reason: "The section has no subdivision (2)(a) now" });
    expect((await by("N.Y. Penal Law § 125.25(4)", [murder]))!.pin_cite!.outcome).toBe("fail");
    const dismiss = section({ corpus: "ny", title: "cvp", section: "3211", heading: "Motion to dismiss", body: "(a) Motion to dismiss cause of action. A party may move on the ground that:\n1. a defense is founded upon documentary evidence; or\n7. the pleading fails to state a cause of action.\n(b) Motion to dismiss defense.\n(e) Number, time and waiver of objections." });
    expect((await by("CPLR 3211 (a) (7)", [dismiss]))!.pin_cite).toMatchObject({ outcome: "pass" });
    expect((await by("CPLR 3211 (b) (7)", [dismiss]))!.pin_cite).toMatchObject({ outcome: "fail" });
    expect((await by("N.Y. C.P.L.R. 3211(e)", [dismiss]))!.existence!.reason).toContain("N.Y. C.P.L.R. 3211 is in the New York Civil Practice Law and Rules");
    const old = section({ corpus: "ny", title: "abc", section: "15", heading: "Officers", body: "The old words.", status: "expired", credit: "Effective until July 18, 2027 || " });
    expect((await by("N.Y. Alco. Bev. Cont. Law § 15", [old]))!.treatment!.reason).toContain("has expired, as its publisher notes: “Effective until July 18, 2027”");
    expect((await by("N.Y. Penal Law § 999.99", []))!.existence!.reason).toContain("No section 999.99 in the New York Penal Law as the State Senate publishes it online");
    // A level ends at the next line of its own kind, not at a deeper "(5)"; a cross-reference is not the level; "PART B" is a level.
    const nested = "1. First.\n4. Fourth, see paragraphs (c) and (5) of subdivision 9:\n(b) Items:\n(5) Souvenir items.\n(c) The real one.\n5. Fifth.";
    expect(hasSubsections(nested, ["4", "c"], true)).toBe(true);
    expect(subsectionStart(nested, ["4", "c"], true)).toBe(nested.indexOf("(c) The real one"));
    expect(hasSubsections("PART A\n1. Old.\nPART B\n5. Disposition of property.\na. First.\nd. Factors.", ["B", "5", "d"], true)).toBe(true);
    // A "(5)" nested under an earlier subdivision is not subdivision 5.
    expect(hasSubsections("PART B\n1. Definitions:\nd. Separate property:\n(5) other property.\n5. Disposition of property.\nd. Factors.\n6. Maintenance.", ["B", "5", "d"], true)).toBe(true);
    expect(hasSubsections("1. Definitions:\nd. Separate property.\n6. Maintenance.\nd. Factors.", ["5", "d"], true)).toBe(false);
    // "VTL § 1192.2" is section 1192, subdivision 2.
    const dwi: LawText = { section: async (c) => ({ release: RELEASE, sections: c.section === "1192" ? [section({ corpus: "ny", title: "vat", section: "1192", heading: "Operating a motor vehicle while under the influence", body: "1. Driving while ability impaired.\n2. Driving while intoxicated; per se." })] : [] }), search: async () => null };
    const pointed = (await statuteChecks(cited("VTL § 1192.2"), dwi))!;
    expect(pointed.find((r) => r.kind === "existence")!.reason).toContain("N.Y. Veh. & Traf. Law § 1192 is in");
    expect(pointed.find((r) => r.kind === "pin_cite")).toMatchObject({ outcome: "pass", reason: "The section has a subdivision (2)" });
    // Only a numbered text reads a line that opens "1." as a level.
    expect(hasSubsections("Words.\n1. First.\n2. Second.", ["2"])).toBe(false);
    expect(hasSubsections("Words.\n1. First.\n2. Second.", ["2"], true)).toBe(true);
    expect(hasSubsections("1. First.\na. Inner.\n2. Second.", ["1", "a"], true)).toBe(true);
    expect(hasSubsections("1. First.\n2. Second.\na. Inner.", ["1", "a"], true)).toBe(false);
  });

  it("does not take a neighbouring citation for its own, or a level from under another level", async () => {
    const law: LawText = { section: async () => ({ release: RELEASE, sections: [section()] }), search: async () => null };
    expect(await statuteChecks({ rawText: "Ga. Code Ann. § 51-1-2", fullText: "Ga. Code Ann. § 51-1-2", quotedText: null, written: "Ga. Code Ann. § 51-1-2; see also Fed. R. Civ. P. 56(a)" }, law)).toBeNull();
    const body = "(a) Time to Serve.\n(1) In General.\n(b) How to Present Defenses.\n(6) failure to state a claim;\n(7) failure to join a party.\n(h) Waiving.\n(i) first;\n(ii) second.";
    expect(hasSubsections(body, ["a", "7"])).toBe(false);
    expect(hasSubsections(body, ["a", "1"])).toBe(true);
    expect(hasSubsections(body, ["b", "7"])).toBe(true);
    expect(hasSubsections(body, ["h", "ii"])).toBe(true);
    expect(hasSubsections(body, ["c"])).toBe(false);
  });

  it("answers nothing for a citation that is not to the Code, or when the Code can't be read", async () => {
    expect(await by("Ga. Code Ann. § 51-1-2", [section()])).toBeNull();
    expect(await by("42 U.S.C. § 1983", null)).toBeNull();
    expect(await statuteChecks(cited("42 U.S.C. § 1983"), { section: () => Promise.reject(new Error("down")), search: async () => null })).toBeNull();
  });
});

describe("words quoted from a section", () => {
  const body = section().body;
  it("match whatever the quotation marks, dashes, case or spacing", () => {
    expect(quotedFromSection("Every person who,  under color of any statute", body)).toBe(true);
    expect(quotedFromSection("“EVERY PERSON WHO, under color of any statute.”", body)).toBe(true);
  });
  it("allow words left out at an ellipsis, in order only", () => {
    expect(quotedFromSection("Every person who . . . subjects any citizen … shall be liable", body)).toBe(true);
    expect(quotedFromSection("shall be liable ... Every person who", body)).toBe(false);
  });
  it("allow a bracketed alteration", () => {
    expect(quotedFromSection("subjects [a] citizen to the deprivation of any rights", body)).toBe(true);
  });
  it("match nested quotation marks and words that cross two provisions", () => {
    expect(quotedFromSection("\"The term 'person' includes one or more individuals\"", "The term “person” includes one or more individuals, governments, and agencies.")).toBe(true);
    expect(quotedFromSection("for an employer—(1) to fail or refuse to hire", TITLE_VII.body)).toBe(true);
  });
  it("answer at once for many alterations that never match", () => {
    const text = "a x ".repeat(80_000);
    const began = Date.now();
    expect(quotedFromSection(`${"a [x] ".repeat(12)}zq`, text)).toBe(false);
    expect(Date.now() - began).toBeLessThan(2000);
  });
  it("fail a changed word and an empty quotation", () => {
    expect(quotedFromSection("subjects any resident to the deprivation", body)).toBe(false);
    expect(quotedFromSection("…", body)).toBe(false);
  });
});

describe("helpers", () => {
  it("find each level after the one before", () => {
    expect(hasSubsections(TITLE_VII.body, ["a", "2"])).toBe(true);
    expect(hasSubsections(TITLE_VII.body, ["b", "2"])).toBe(false);
  });
  it("write a day in words", () => {
    expect(dayInWords("2026-12-17")).toBe("Dec 17, 2026");
    expect(dayInWords("soon")).toBe("soon");
  });
});
