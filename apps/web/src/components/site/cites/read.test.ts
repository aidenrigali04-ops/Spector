import { describe, expect, it } from "vitest";
import rows from "./books-data.json";
import { shelve } from "./books";
import { nameBefore, readBrief, type Cite } from "./read";

const shelves = shelve(rows as (string | number)[][]);
const read = (text: string) => readBrief(text, shelves);
/** The facts a check needs, without the offsets. */
const facts = (c: Cite) => ({ cite: `${c.volume} ${c.book?.abbr ?? c.abbr} ${c.page}`, name: c.name, court: c.court, year: c.year });
const one = (text: string) => {
  const all = read(text);
  expect(all, text).toHaveLength(1);
  return all[0]!;
};

describe("readBrief", () => {
  it("reads a citation as a brief writes it", () => {
    const text = "Tolling applies here. See Varghese v. China S. Airlines Co., 925 F.3d 1339, 1343-44 (11th Cir. 2019) (en banc).";
    const c = one(text);
    expect(facts(c)).toEqual({ cite: "925 F.3d 1339", name: "Varghese v. China S. Airlines Co.", court: "11th Cir.", year: 2019 });
    expect(c.pins).toEqual([1343, 1344]);
    expect(text.slice(c.nameStart, c.end)).toBe("Varghese v. China S. Airlines Co., 925 F.3d 1339, 1343-44 (11th Cir. 2019)");
  });

  it.each([
    ["410 U.S. 113", "410 U.S. 113"],
    ["410 U. S. 113", "410 U.S. 113"],
    ["410 US 113", "410 U.S. 113"],
    ["925 F. 3d 1339", "925 F.3d 1339"],
    ["925 F3d 1339", "925 F.3d 1339"],
    ["905 F.Supp.2d 121", "905 F. Supp. 2d 121"],
    ["905 F. Supp. 2d 121", "905 F. Supp. 2d 121"],
    ["714 Fed. Appx. 5", "714 F. App'x 5"],
    ["714 F. App’x 5", "714 F. App'x 5"],
    ["119 S.Ct. 662", "119 S. Ct. 662"],
    ["142 L.Ed.2d 576", "142 L. Ed. 2d 576"],
    ["50 Cal.App.4th 1", "50 Cal. App. 4th 1"],
    ["100 A.D.3d 12", "100 A.D.3d 12"],
    ["10 NY3d 100", "10 N.Y.3d 100"],
    ["925\n  F.3d\n1339", "925 F.3d 1339"],
    ["5 U.S. (1 Cranch) 137", "5 U.S. 137"],
  ])("knows %j however it's spaced or pointed", (typed, meant) => {
    expect(facts(one(`Roe v. Doe, ${typed} (1999)`)).cite).toBe(meant);
  });

  it("keeps the same case's other books together", () => {
    const c = one("Roe v. Wade, 410 U.S. 113, 153, 93 S. Ct. 705, 35 L. Ed. 2d 147 (1973).");
    expect(facts(c)).toEqual({ cite: "410 U.S. 113", name: "Roe v. Wade", court: "", year: 1973 });
    expect(c.pins).toEqual([153]);
    expect(c.also.map((p) => `${p.volume} ${p.book.abbr} ${p.page}`)).toEqual(["93 S. Ct. 705", "35 L. Ed. 2d 147"]);
  });

  it("splits a string of citations", () => {
    const all = read(
      "See Miller v. United Airlines, Inc., 174 F.3d 366, 371-72 (2d Cir. 1999); Zicherman v. Korean Air Lines Co., 516 F.3d 1237, 1254 (11th Cir. 2008); see also Petersen v. Iran Air, 905 F. Supp. 2d 121 (D.D.C. 2012).",
    );
    expect(all.map(facts)).toEqual([
      { cite: "174 F.3d 366", name: "Miller v. United Airlines, Inc.", court: "2d Cir.", year: 1999 },
      { cite: "516 F.3d 1237", name: "Zicherman v. Korean Air Lines Co.", court: "11th Cir.", year: 2008 },
      { cite: "905 F. Supp. 2d 121", name: "Petersen v. Iran Air", court: "D.D.C.", year: 2012 },
    ]);
  });

  it("takes a short form back to the citation it means", () => {
    const text =
      "Varghese v. China S. Airlines Co., 925 F.3d 1339 (11th Cir. 2019). Smith v. Jones, 925 F.3d 1000 (9th Cir. 2019). In Varghese, 925 F.3d at 1343, the court tolled it. Smith, 925 F.3d at 1010.";
    const all = read(text);
    expect(all.map((c) => [c.name, c.pins])).toEqual([
      ["Varghese v. China S. Airlines Co.", [1343]],
      ["Smith v. Jones", [1010]],
    ]);
    expect(all[0]!.again.map((p) => text.slice(p.start, p.end))).toEqual(["Varghese, 925 F.3d at 1343"]);
  });

  it("reads a short form that stands alone as a page inside a case", () => {
    expect(one("Varghese, 925 F.3d at 1343.")).toMatchObject({ name: "Varghese", page: 1343, short: true });
  });

  it("lists a case cited twice once", () => {
    const all = read("Roe v. Wade, 410 U.S. 113 (1973). Later, Roe v. Wade, 410 U.S. 113, 153 (1973).");
    expect(all).toHaveLength(1);
    expect(all[0]!.pins).toEqual([153]);
    expect(read("Roe v. Wade, 410 U.S. 113 (1973). Smith v. Jones, 410 U.S. 113 (1973).")).toHaveLength(2);
  });

  it("gives what came later on appeal the same name", () => {
    const all = read("Durden v. KLM, 100 F. Supp. 3d 5 (S.D.N.Y. 2015), aff'd, 800 F.3d 10 (2d Cir. 2016).");
    expect(all.map((c) => c.name)).toEqual(["Durden v. KLM", "Durden v. KLM"]);
  });

  it("reads California's, New York's and Texas's own styles", () => {
    expect(facts(one("(People v. Marsden (1970) 2 Cal.3d 118, 123.)"))).toEqual({ cite: "2 Cal. 3d 118", name: "People v. Marsden", court: "", year: 1970 });
    expect(facts(one("Smith v Jones, 10 NY3d 100, 105 [2008]"))).toEqual({ cite: "10 N.Y.3d 100", name: "Smith v Jones", court: "", year: 2008 });
    expect(facts(one("Roe v. Doe, 150 S.W.3d 200, 210 (Tex. App.—Austin 2004, no pet.)"))).toEqual({ cite: "150 S.W.3d 200", name: "Roe v. Doe", court: "Tex. App.—Austin", year: 2004 });
  });

  it("keeps California's bracketed books, and ranges and notes after a page", () => {
    const cal = one("(People v. Lang (1989) 49 Cal.3d 991, 1017 [264 Cal.Rptr. 386, 782 P.2d 627].)");
    expect(cal).toMatchObject({ name: "People v. Lang", year: 1989, pins: [1017] });
    expect(cal.also.map((p) => `${p.volume} ${p.book.abbr} ${p.page}`)).toEqual(["264 Cal. Rptr. 386", "782 P.2d 627"]);
  });

  it("keeps the pages of a case with that case, and only when it's named", () => {
    const back = one("Cty. of Riverside v. McLaughlin, 500 U.S. 44, 111 S.Ct. 1661 (1991). See Riverside, 500 U.S. at 51-52 & n.3, 111 S.Ct. 1661. Id. at 53, 111 S.Ct. 1661.");
    expect(back.pins).toEqual([51, 52]);
    // Whose page it is can only be guessed at without a name, so it isn't held against the case.
    const nameless = one("Cty. of Riverside v. McLaughlin, 500 U.S. 44 (1991). See 500 U.S. at 590.");
    expect(nameless.pins).toEqual([]);
    expect(nameless.again).toHaveLength(1);
    // Pages after the book beside it are that book's.
    expect(one("Air France v. Saks, 470 U.S. 392, 400, 105 S. Ct. 1338, 1343 (1985)").pins).toEqual([400]);
  });

  it("goes back to the case that starts nearest before the page", () => {
    const all = read("Roe v. Doe, 800 F.2d 10 (9th Cir. 1986); Poe v. Moe, 800 F.2d 200 (9th Cir. 1986). As noted, 800 F.2d at 15.");
    expect(all.map((c) => c.again.length)).toEqual([1, 0]);
  });

  it("doesn't take the next book's volume for a page", () => {
    expect(one("Koster v. American Lumbermens Mutual Casualty Co., 330 U.S. 518, 527, 67 S.Ct. [828,] 848 (1947)").pins).toEqual([527]);
  });

  it("reads New York's unpointed abbreviations when a name and a year are beside them", () => {
    expect(facts(one("(State v Lagat, 91 Haw 470 [1999])"))).toEqual({ cite: "91 Haw. 470", name: "State v Lagat", court: "", year: 1999 });
    expect(read("Order 91 Haw 470 today")).toEqual([]);
  });

  it("knows a database's number, a state's own number and a page that isn't out yet", () => {
    expect(one("Martinez v. Delta Airlines, Inc., 2019 WL 4639462, at *3 (Tex. App. Sept. 25, 2019)")).toMatchObject({ kind: "database", abbr: "WL", volume: 2019, page: 4639462, court: "Tex. App.", year: 2019, pins: [3] });
    expect(one("Roe v. Doe, 2015 U.S. Dist. LEXIS 12345 (D. Mass. Jan. 5, 2015)")).toMatchObject({ kind: "database", court: "D. Mass." });
    expect(one("Shaboon v. Egyptair, 2013 IL App (1st) 111279-U")).toMatchObject({ kind: "neutral", abbr: "IL App (1st)", page: 111279 });
    expect(one("State v. Roe, 2008-Ohio-4912")).toMatchObject({ kind: "neutral", abbr: "Ohio" });
    expect(one("Roe v. State, 2012 Ark. 5")).toMatchObject({ kind: "neutral" });
    expect(one("Roe v. Doe, 598 U.S. ___ (2023)")).toMatchObject({ kind: "unpaged", volume: 598, year: 2023 });
  });

  it("knows a publisher's looseleaf service, which numbers by thousands", () => {
    expect(one("Tokyo Marine & Fire Ins. Co. v. Bell Helicopter Textron, 17 Avi. Cas. (CCH) 17,321, 17,322 (S.D.Tex.1982)")).toMatchObject({ kind: "service", abbr: "Avi. Cas.", volume: 17, page: 17321, year: 1982 });
    expect(one("Roe v. Doe, 12 Zed. L. Rep. (CCH) ¶ 98,765 (S.D.N.Y. 1994)")).toMatchObject({ kind: "service", page: 98765 });
  });

  it("lists a book nobody prints only when it's plainly meant as a citation", () => {
    expect(one("Roe v. Doe, 123 Zed. Rptr. 456 (9th Cir. 2019)")).toMatchObject({ kind: "unknown", abbr: "Zed. Rptr." });
    expect(read("Ship 12 Blk. St. 40 boxes.")).toEqual([]);
  });

  it.each([
    "28 U.S.C. § 1331 and 29 C.F.R. 1910.12",
    "On 12 Nov. 2019 the parties met; by 5 Dec. 2019 they had settled.",
    "See 85 Fed. Reg. 12345 (2020) and 100 Harv. L. Rev. 55 (1986).",
    "There were 5 Day 3 passes and 12 Hill 40 climbers.",
    "Exhibit 5 Tab 12, Dkt. 44 at 6.",
    "Fed. R. Civ. P. 12(b)(6); Rule 11; Local Rule 7.1.",
    "The invoice listed 40 Boxes, 12 Crates and 3 Pallets at 5 each.",
    "",
  ])("finds no case in %j", (text) => {
    expect(read(text)).toEqual([]);
  });

  it("reads a long brief quickly", () => {
    const page = "The rule is settled. See Varghese v. China S. Airlines Co., 925 F.3d 1339, 1343 (11th Cir. 2019); 28 U.S.C. § 1331. Plaintiff filed on March 5, 2019, with 12 exhibits. ";
    // The time the processor spent on it, not the clock's: a machine busy with other tests takes longer to get round to it.
    const began = process.cpuUsage();
    expect(read(page.repeat(4000))).toHaveLength(1);
    expect(process.cpuUsage(began).user / 1000).toBeLessThan(4000);
  });
});

describe("nameBefore", () => {
  it.each([
    ["See Roe v. Wade, ", "Roe v. Wade"],
    ["In Brown v. Board of Education, ", "Brown v. Board of Education"],
    ["The Court in Roe v. Wade, ", "Roe v. Wade"],
    ["The rule is clear. Roe v. Wade, ", "Roe v. Wade"],
    ["As Justice Blackmun wrote in Roe v. Wade, ", "Roe v. Wade"],
    ["Id. Under Chevron U.S.A. Inc. v. Natural Res. Def. Council, Inc., ", "Chevron U.S.A. Inc. v. Natural Res. Def. Council, Inc."],
    ["See, e.g., The Florida Star v. B.J.F., ", "The Florida Star v. B.J.F."],
    ["(citing Zicherman v. Korean Air Lines Co., ", "Zicherman v. Korean Air Lines Co."],
    ["Accordingly, Ernst & Ernst v. Hochfelder, ", "Ernst & Ernst v. Hochfelder"],
    ["; El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng, ", "El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng"],
    ["In re Air Crash Disaster near New Orleans, ", "In re Air Crash Disaster near New Orleans"],
    ["The court decided this in In re Gault, ", "In re Gault"],
    ["United States ex rel. Accardi v. Shaughnessy, ", "United States ex rel. Accardi v. Shaughnessy"],
    ["In 1999, Smith v. Jones, ", "Smith v. Jones"],
    ["The Supreme Court in Lauritzen v. Larsen, ", "Lauritzen v. Larsen"],
    ["Milner v. Dep’t of Navy, _ U.S. _, ", "Milner v. Dep’t of Navy"],
    ["Whole Woman's Health v. Hellerstedt , --- U.S. ---- , ", "Whole Woman's Health v. Hellerstedt"],
    ["Burlington Northern Railroad v. Woods,, — U.S. -, -, ", "Burlington Northern Railroad v. Woods"],
    ["Garza v. Hargan, No. 17-5236, ", "Garza v. Hargan"],
    ["Spano v. Boeing Co., Case No. 3:06-cv-00743-DRH, ", "Spano v. Boeing Co."],
    ["Roe v. Doe, Nos. 12-1234 & 12-1240, ", "Roe v. Doe"],
    ["Smith v. Local Union No. 391, ", "Smith v. Local Union No. 391"],
    ["McLoughlin v. Commercial Airways (PTY) Ltd., ", "McLoughlin v. Commercial Airways (PTY) Ltd."],
    ["See In re Grand Jury (Attorney-Client Privilege), ", "In re Grand Jury (Attorney-Client Privilege)"],
    ["Renegotiation Bd. v.Grumman Aircraft Eng'g Corp., ", "Renegotiation Bd. v. Grumman Aircraft Eng'g Corp."],
    ["the Administrative Procedure Act, and the Endangered Species Act. Cooling Water Intake Structure Coal. v. EPA, ", "Cooling Water Intake Structure Coal. v. EPA"],
    ["That is the rule in this Court. Lauritzen v. Larsen, ", "Lauritzen v. Larsen"],
    ["The Second Circuit reads it that way. So does the First. Ocasio-Hernández v. Fortuño-Burset, ", "Ocasio-Hernández v. Fortuño-Burset"],
    ["He was not one of the Defendants. Haines v. Kerner, ", "Haines v. Kerner"],
  ])("reads the name in %j", (before, name) => {
    const found = nameBefore(before);
    expect(found?.name).toBe(name);
    expect(before.slice(found!.at).startsWith(name.slice(0, 8))).toBe(true);
  });

  it.each(["", "The Court has said so. ", "Roe v. Wade held otherwise in ", "Smith v. Jones (which the court rejected) at "])("finds none in %j", (before) => {
    expect(nameBefore(before)).toBeNull();
  });
});
