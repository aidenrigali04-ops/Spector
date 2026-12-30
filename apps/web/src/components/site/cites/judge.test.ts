import { describe, expect, it } from "vitest";
import rows from "./books-data.json";
import { courtListener, holds, limitOf, shelve, volumesIn, yearsOf } from "./books";
import { federalCourt, judge, placeToOpen, plainText, wrongShelf, type PrintedCase, type VolumeList } from "./judge";
import { readBrief } from "./read";

const shelves = shelve(rows as (string | number)[][]);
const book = (abbr: string) => shelves.named(abbr)!;
const NOW = new Date("2026-12-23T12:00:00Z");
const printed = (first: number, last: number, name: string, year: number, court: string, full = "", also: string[] = []): PrintedCase => ({ first, last, name, full, year, court, also });

/* Real entries of Harvard's lists, a few from each volume. */
const VOLUMES: Record<string, VolumeList> = {
  "f3d/925": { complete: true, cases: [printed(1000, 1022, "Sierra Club, Inc. v. U.S. Fish & Wildlife Serv.", 2019, "9th Cir."), printed(1291, 1349, "J.D. v. Azar", 2019, "D.C. Cir.", "J.D., on behalf of herself and others similarly situated, et al., Appellees v. Alex Michael AZAR, II, Secretary, Health and Human Services, et al., Appellants"), printed(1349, 1384, "Last v. Case", 2019, "Fed. Cir.")] },
  "f-supp-2d/905": { complete: true, cases: [printed(121, 142, "United States v. ISS Marine Services, Inc.", 2012, "D.D.C.")] },
  "f2d/821": { complete: true, cases: [printed(1147, 1186, "Trivelloni-Lorenzi v. Pan American World Airways, Inc.", 1987, "5th Cir.", "In re AIR CRASH DISASTER NEAR NEW ORLEANS, LOUISIANA ON JULY 9, 1982. TRIVELLONI-LORENZI v. PAN AMERICAN WORLD AIRWAYS, INC.")] },
  "us/525": { complete: true, cases: [printed(155, 181, "El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng", 1999, "U.S.", "", ["119 S. Ct. 662", "142 L. Ed. 2d 576"])] },
  "us/470": { complete: true, cases: [printed(392, 408, "Air France v. Saks", 1985, "U.S."), printed(1059, 1059, "Kimberlin v. United States", 1985, "U.S."), printed(1059, 1059, "Irving v. Mississippi", 1985, "U.S."), printed(1059, 1059, "Japan Air Lines Co. v. Abramson", 1985, "U.S.", "Japan Air Lines Co., Ltd. v. Abramson")] },
  "f3d/119": { complete: true, cases: [printed(1515, 1530, "Keys v. Lufthansa German Airlines", 1997, "11th Cir.")] },
  // Made up: a state's name in full against a list that says only "State".
  "ne2d/550": {
    complete: true,
    cases: [printed(100, 110, "State v. Smith", 1990, "Ohio Ct. App.", "The STATE of Ohio, Appellee, v. SMITH, Appellant"), printed(300, 310, "Roe v. Doe", 1990, "Ohio Ct. App."), printed(400, 410, "State v. Jones", 1990, "N.Y. App. Div.")],
  },
  "f-supp/500": { complete: true, cases: [printed(100, 110, "State v. Smith", 1980, "N.D. Ohio")] },
  "a3d/100": { complete: true, cases: [printed(10, 20, "Roe v. Doe", 2014, "Pa.")] },
};

/** Reads a passage and judges its first citation, opening the volume above when there is one. */
function check(text: string, opened?: "missing" | "down") {
  const cite = readBrief(text, shelves)[0]!;
  const place = placeToOpen(cite);
  const finding = judge(cite, opened ?? (place ? (VOLUMES[`${place.book.slug}/${place.volume}`] ?? "missing") : undefined), NOW);
  return { mark: finding.mark, said: plainText(finding.said), notes: finding.notes.map(plainText), finding };
}

describe("judge, with the volume open", () => {
  it("ticks a case that is where the brief says", () => {
    expect(check("El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng, 525 U.S. 155, 161 (1999)")).toMatchObject({
      mark: "right",
      said: "It’s there: El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng (1999).",
      notes: [],
    });
  });

  it("says whose case is printed on the page when it's another's", () => {
    const got = check("Varghese v. China S. Airlines Co., 925 F.3d 1339 (11th Cir. 2019)");
    expect(got).toMatchObject({
      mark: "wrong",
      said: "Page 1339 is inside J.D. v. Azar (D.C. Cir. 2019), pages 1291 to 1349.",
      notes: ["Varghese v. China S. Airlines Co. isn’t on it."],
    });
    expect(got.finding.printed?.name).toBe("J.D. v. Azar");
    expect(got.finding.link?.href).toBe("https://www.courtlistener.com/c/F.3d/925/1339/");
  });

  it("allows for another name when a case does start there", () => {
    expect(check("Petersen v. Iran Air, 905 F. Supp. 2d 121 (D.D.C. 2012)")).toMatchObject({
      mark: "wrong",
      said: "Page 121 starts United States v. ISS Marine Services, Inc. (D.D.C. 2012).",
      notes: ["If that isn’t your case under another name, the citation is wrong."],
    });
  });

  it("knows a mass case by the name on its caption", () => {
    expect(check("In re Air Crash Disaster Near New Orleans, La., 821 F.2d 1147, 1165 (5th Cir. 1987)").mark).toBe("right");
  });

  it("asks about a state's case when the page prints another state's", () => {
    expect(check("State of New York v. Smith, 550 N.E.2d 100 (N.Y. App. Div. 1990)")).toMatchObject({
      mark: "ask",
      said: "Page 100 starts State v. Smith (Ohio Ct. App. 1990).",
      notes: ["Is that the case you mean?"],
    });
    expect(check("State of Ohio v. Jones, 550 N.E.2d 400 (Ohio Ct. App. 1990)").mark).toBe("ask");
    // Nor is another state's the one it means, further on in the volume.
    expect(check("State of New York v. Smith, 550 N.E.2d 300 (N.Y. App. Div. 1990)").said).toBe("Page 300 starts Roe v. Doe (Ohio Ct. App. 1990).");
  });

  it("ticks a state's case in that state's court, and in a federal court", () => {
    expect(check("State of Ohio v. Smith, 550 N.E.2d 100 (Ohio Ct. App. 1990)").mark).toBe("right");
    expect(check("State v. Smith, 550 N.E.2d 100 (Ohio Ct. App. 1990)").mark).toBe("right");
    expect(check("State of New York v. Jones, 550 N.E.2d 400 (N.Y. App. Div. 1990)").mark).toBe("right");
    expect(check("State of Ohio v. Smith, 550 N.E.2d 300 (Ohio Ct. App. 1990)").said).toBe("State v. Smith is in this volume, but it starts on page 100, not 300.");
    expect(check("State of New York v. Smith, 500 F. Supp. 100 (N.D. Ohio 1980)").mark).toBe("right");
  });

  it("finds the case elsewhere in the volume", () => {
    expect(check("Sierra Club, Inc. v. U.S. Fish & Wildlife Serv., 925 F.3d 1291 (9th Cir. 2019)")).toMatchObject({
      mark: "wrong",
      said: "Sierra Club, Inc. v. U.S. Fish & Wildlife Serv. is in this volume, but it starts on page 1000, not 1291.",
    });
  });

  it("corrects the first page, the year, the court, a page outside it and a parallel citation", () => {
    expect(check("J.D. v. Azar, 925 F.3d 1300 (D.C. Cir. 2019)")).toMatchObject({ mark: "fix", notes: ["It starts on page 1291, so cite 925 F.3d 1291."] });
    expect(check("J.D. v. Azar, 925 F.3d 1291 (D.C. Cir. 2018)")).toMatchObject({ mark: "fix", notes: ["Harvard’s copy dates it 2019, not 2018."], finding: { fixes: [{ what: "year", was: "2018", now: "2019" }] } });
    expect(check("J.D. v. Azar, 925 F.3d 1291 (9th Cir. 2019)")).toMatchObject({ mark: "fix", notes: ["The court was D.C. Cir., not 9th Cir."] });
    expect(check("J.D. v. Azar, 925 F.3d 1291, 1400 (D.C. Cir. 2019)")).toMatchObject({ mark: "fix", notes: ["Page 1400 is outside it: the case runs from 1291 to 1349."], finding: { fixes: [{ what: "pin", was: "1400", now: "" }] } });
    expect(check("El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng, 525 U.S. 155, 119 S. Ct. 626 (1999)")).toMatchObject({ mark: "fix", notes: ["Harvard’s copy lists 119 S. Ct. 662, not 119 S. Ct. 626."] });
  });

  it("leaves alone what Harvard's list gets wrong", () => {
    const list = (...cases: PrintedCase[]): VolumeList => ({ complete: true, cases });
    const said = (text: string, volume: VolumeList) => judge(readBrief(text, shelves)[0]!, volume, NOW).notes.map(plainText);
    // "L. Ed. 2d" written for the first series.
    expect(said("Brown v. Board of Education, 347 U.S. 483, 98 L. Ed. 873 (1954)", list(printed(483, 496, "Brown v. Board of Education", 1954, "U.S.", "", ["98 L. Ed. 2d 873"])))).toEqual([]);
    // A last page that stops short of the next case.
    expect(said("Roe v. Doe, 800 F.2d 10, 21 (9th Cir. 1986)", list(printed(10, 20, "Roe v. Doe", 1986, "9th Cir."), printed(22, 30, "Poe v. Moe", 1986, "9th Cir.")))).toEqual([]);
    expect(said("Roe v. Doe, 800 F.2d 10, 24 (9th Cir. 1986)", list(printed(10, 20, "Roe v. Doe", 1986, "9th Cir."), printed(22, 30, "Poe v. Moe", 1986, "9th Cir.")))).toEqual(["Page 24 is outside it: the case runs from 10 to 20."]);
    // Two cases that can't both start on page 178.
    expect(said("Coastal Steel Corp. v. Tilghman Wheelabrator Ltd., 709 F.2d 190 (3d Cir. 1983)", list(printed(178, 190, "Local 201 v. Shaker", 1983, "2d Cir."), printed(178, 213, "Coastal Steel Corp. v. Tilghman Wheelabrator Ltd.", 1983, "3d Cir.")))).toEqual([]);
    // A trial court's opinion filed under the court of appeals.
    expect(said("Roe v. Doe, 700 F. Supp. 10 (D.D.C. 1988)", list(printed(10, 20, "Roe v. Doe", 1988, "D.C. Cir.")))).toEqual([]);
  });

  it("doesn't correct the first page of a short form", () => {
    expect(check("Azar, 925 F.3d at 1300.")).toMatchObject({ mark: "right", notes: [] });
  });

  it("tells you whose page it is when the citation gives no name", () => {
    expect(check("925 F.3d 1291")).toMatchObject({ mark: "ask", said: "Page 1291 starts J.D. v. Azar (D.C. Cir. 2019).", notes: ["Is that the case you mean?"] });
  });

  it("says when the case that starts there is from another year", () => {
    expect(check("925 F.3d 1291 (2016)")).toMatchObject({ mark: "ask", notes: ["Harvard’s copy dates it 2019, not 2016.", "Is that the case you mean?"] });
  });

  it("says a page of orders is a page of orders, and finds a petition by either side", () => {
    expect(check("Abramson v. Japan Airlines Co., 739 F.2d 130 (3d Cir. 1984), cert. denied, 470 U.S. 1059 (1985)").finding.cite.name).toBe("Abramson v. Japan Airlines Co.");
    const denied = readBrief("Abramson v. Japan Airlines Co., 739 F.2d 130 (3d Cir. 1984), cert. denied, 470 U.S. 1059 (1985)", shelves)[1]!;
    const found = judge(denied, VOLUMES["us/470"], NOW);
    expect([found.mark, plainText(found.said)]).toEqual(["right", "It’s there, listed as Japan Air Lines Co. v. Abramson (1985)."]);
    expect(check("Roe v. Doe, 470 U.S. 1059 (1985)")).toMatchObject({ mark: "ask", said: "Page 1059 is a page of orders, not one case.", notes: ["We don’t find this name among those Harvard lists, so look at the page yourself."] });
    expect(check("We granted certiorari. 470 U.S. 1059 (1985)")).toMatchObject({ mark: "ask", notes: ["Look for the name there."] });
  });

  it("doesn't take a slip in the scanned name for another case", () => {
    expect(check("Krys v. Lufthansa German Airlines, 119 F.3d 1515 (11th Cir. 1997)")).toMatchObject({ mark: "right", said: "It’s there, listed as Keys v. Lufthansa German Airlines (11th Cir. 1997)." });
  });

  it("knows a page of orders from another year isn't the case", () => {
    expect(check("Roe v. Doe, 470 U.S. 1059 (2018)")).toMatchObject({ mark: "wrong", said: "Page 1059 is a page of orders from 1985, not a case from 2018.", finding: { list: "orders" } });
  });

  it("asks about the case on the page before looking elsewhere, and never turns the sides around", () => {
    // From a real opinion, which meant Hill v. United Airlines.
    const volume = { complete: true, cases: [printed(983, 990, "United States v. Hill", 1982, "E.D. Pa."), printed(1048, 1056, "Hill v. United Airlines", 1982, "D. Kan.")] };
    const said = (text: string) => plainText(judge(readBrief(text, shelves)[0]!, volume, NOW).said);
    expect(said("Hill v. United States, 550 F.Supp. 1048, 1053 (D.Kan.1982)")).toBe("Page 1048 starts Hill v. United Airlines (D. Kan. 1982).");
    expect(said("Hill v. United States, 550 F.Supp. 1100 (D.Kan.1982)")).toBe("Harvard’s copy of volume 550 has no case on page 1100.");
  });

  it("knows a publisher's service", () => {
    expect(check("Tokyo Marine & Fire Ins. Co. v. Bell Helicopter Textron, 17 Avi. Cas. (CCH) 17,321 (S.D. Tex. 1982)")).toMatchObject({ mark: "ask", said: "A publisher’s looseleaf service, not a court’s book. Look it up by name." });
  });

  it("only asks when one side of the name is the same and the other isn't", () => {
    expect(check("Azar v. Roe, 925 F.3d 1291 (D.C. Cir. 2019)")).toMatchObject({ mark: "ask", said: "Page 1291 starts J.D. v. Azar (D.C. Cir. 2019).", notes: ["Is that the case you mean?"] });
  });

  it("knows a case the sentence speaks of", () => {
    expect(check("The Secretary lost in Azar, 925 F.3d 1291 (D.C. Cir. 2019)").mark).toBe("right");
  });

  it("never says a later step isn't there on the strength of the earlier step's name", () => {
    const later = readBrief("Roe v. Doe, 100 F. Supp. 3d 5 (D.D.C. 2015), aff'd, 925 F.3d 1300 (D.C. Cir. 2019)", shelves)[1]!;
    expect(later).toMatchObject({ name: "Roe v. Doe", borrowed: true });
    expect(judge(later, VOLUMES["f3d/925"], NOW).mark).toBe("ask");
  });

  it("picks the case that starts on a page two cases share", () => {
    expect(check("925 F.3d 1349").said).toBe("Page 1349 starts Last v. Case (Fed. Cir. 2019).");
    expect(check("J.D. v. Azar, 925 F.3d 1291, 1349 (D.C. Cir. 2019)").mark).toBe("right");
  });

  it("calls a page wrong only far past the volume's end, because Harvard's lists miss a case now and then", () => {
    expect(check("Roe v. Doe, 925 F.3d 1500 (9th Cir. 2019)")).toMatchObject({ mark: "wrong", said: "Volume 925 ends around page 1384, so there is no page 1500." });
    expect(check("Roe v. Doe, 925 F.3d 1400 (9th Cir. 2019)")).toMatchObject({ mark: "ask", said: "Harvard’s copy of volume 925 has no case on page 1400.", notes: ["Look at the page yourself."] });
    expect(check("Roe v. Doe, 925 F.3d 999 (9th Cir. 2019)").mark).toBe("ask");
    // The regional reporters are only partly there.
    expect(check("Smith v. Jones, 100 A.3d 500 (Pa. 2014)")).toMatchObject({ mark: "ask", said: "Harvard has only some of the cases in this volume, and none for this page." });
  });

  it("opens the book beside it when only that one can be opened", () => {
    const got = check("El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng, 119 S. Ct. 662, 525 U.S. 155 (1999)");
    expect(got).toMatchObject({ mark: "right" });
    expect(got.finding.place).toMatchObject({ volume: 525, page: 155 });
  });
});

describe("judge, with the volume shut", () => {
  it("knows a volume that can't exist", () => {
    expect(check("Roe v. Doe, 1025 F.3d 12 (9th Cir. 2020)")).toMatchObject({ mark: "wrong", said: "F.3d stopped at volume 999, in 2021. There is no volume 1025." });
    expect(check("Roe v. Doe, 512 F.4th 12 (9th Cir. 2023)")).toMatchObject({ mark: "wrong", said: "There is no volume 512 of F.4th yet." });
  });

  it("offers a search for the name where there's nothing to open", () => {
    expect(check("Roe v. Doe, 1025 F.3d 12 (9th Cir. 2020)").finding.link).toEqual({ href: "https://www.courtlistener.com/?q=%22Roe%20v.%20Doe%22", label: "Search for the name" });
    expect(check("Roe v. Doe, 925 F.3d 1500 (9th Cir. 2019)").finding.link?.label).toBe("Search for the name");
    expect(check("1025 F.3d 12 (9th Cir. 2020)").finding.link).toBeNull();
    expect(check("Roe v. Doe, 12 F.4th 100 (1st Cir. 2021)").finding.link?.label).toBe("Open it on CourtListener");
  });

  it("knows a court the series doesn't print", () => {
    expect(check("Roe v. Doe, 12 F.4th 100 (S.D.N.Y. 2021)")).toMatchObject({ mark: "wrong", said: "F.4th prints only the courts of appeals. A trial court’s opinions are in F. Supp." });
    expect(check("Roe v. Doe, 600 F. Supp. 3d 10 (9th Cir. 2022)").mark).toBe("wrong");
    expect(check("Roe v. Doe, 300 A.3d 10 (Tex. App. 2023)")).toMatchObject({ mark: "wrong", said: "A.3d doesn’t cover that state. Its cases are in S.W.2d and S.W.3d." });
  });

  it("knows a year the volume can't be from", () => {
    expect(check("Roe v. Doe, 12 F.4th 100 (9th Cir. 2024)")).toMatchObject({ mark: "wrong", said: "Volume 12 of F.4th came out around 2021, so it can’t hold a case from 2024." });
  });

  it("otherwise asks you to open it, and says so when the library is down", () => {
    expect(check("Roe v. Doe, 12 F.4th 100 (9th Cir. 2021)")).toMatchObject({ mark: "ask", said: "We can’t open this volume here.", notes: ["The volume and the year fit, so look at the page yourself."] });
    expect(check("J.D. v. Azar, 925 F.3d 1291 (D.C. Cir. 2019)", "down")).toMatchObject({ mark: "ask", said: "The library didn’t answer just now.", notes: ["Try again, or look at the page yourself."] });
    expect(check("J.D. v. Azar, 925 F.3d 1291 (D.C. Cir. 2019)", "missing").mark).toBe("ask");
  });

  it("sends a database's number, a state's own number and a missing page to a search by name", () => {
    const wl = check("Martinez v. Delta Airlines, Inc., 2019 WL 4639462 (Tex. App. Sept. 25, 2019)");
    expect(wl).toMatchObject({ mark: "ask", said: "A Westlaw number, not a page in a book. Look it up by name, or open it in Westlaw." });
    expect(wl.finding.link?.href).toBe("https://www.courtlistener.com/?q=%22Martinez%20v.%20Delta%20Airlines%2C%20Inc.%22");
    expect(check("Roe v. Doe, 2013 IL App (1st) 111279-U").mark).toBe("ask");
    expect(check("Roe v. Doe, 598 U.S. ___ (2023)").mark).toBe("ask");
    expect(check("Roe v. Doe, 123 Zed. Rptr. 456 (9th Cir. 2019)").said).toBe("We don’t know a book written Zed. Rptr. Check the abbreviation.");
  });
});

describe("what a series prints", () => {
  it("reads one court however it's written", () => {
    expect(federalCourt("2d Cir.")).toEqual(federalCourt("2nd Cir."));
    expect(federalCourt("D.C. Cir.")).toEqual({ kind: "circuit", key: "dc" });
    expect(federalCourt("Bankr. S.D.N.Y.")).toEqual({ kind: "district", key: "sdny" });
    expect(federalCourt("D.D.C.")).toEqual({ kind: "district", key: "ddc" });
    expect(federalCourt("CA9")).toEqual(federalCourt("9th Cir."));
    expect(federalCourt("SDNY")).toEqual(federalCourt("S.D.N.Y."));
    expect(federalCourt("ND Cal.")).toEqual(federalCourt("N.D. Cal."));
    for (const state of ["Pa.", "D.C.", "Tex. App.", "N.D.", "S.D.", "Mass. App. Ct.", "", "La. App. 2d Cir.", "La.Ct.App. 1st Cir.", "N.D. Ct. App.", "Del.", "Conn. Cir. Ct.", "B.A.P. 9th Cir."]) expect(federalCourt(state), state).toBeNull();
  });

  it("never rules out a court it can't place", () => {
    for (const [abbr, court] of [["F.3d", "9th Cir."], ["F.2d", "S.D.N.Y."], ["F. Supp. 2d", "D. Mass."], ["A.3d", "D.C."], ["S.E.2d", "W. Va."], ["P.3d", "Cal. Ct. App."], ["U.S.", ""], ["F.3d", "Ct. Int’l Trade"], ["N.W.2d", "S.D."], ["Mass.", "9th Cir."], ["So. 2d", "La. App. 2d Cir."]] as const) {
      expect(wrongShelf(book(abbr), court), `${abbr} (${court})`).toBeNull();
    }
    expect(wrongShelf(book("So. 3d"), "Ga. Ct. App.")).toBe("So. 3d doesn’t cover that state. Its cases are in S.E.2d and S.E.3d.");
    expect(wrongShelf(book("S.W.3d"), "Miss.")).toBe("S.W.3d doesn’t cover that state. Its cases are in So. 2d and So. 3d.");
  });
});

describe("the shelf", () => {
  it("knows which volumes Harvard can open", () => {
    expect(holds(book("F.3d"), 925)).toBe(true);
    expect(holds(book("F.3d"), 936)).toBe(false);
    expect(holds(book("F. Supp."), 724)).toBe(false);
    expect(holds(book("F.4th"), 1)).toBe(false);
  });

  /* Volumes and years I can vouch for, most of them past the scans. None may be ruled out. */
  it.each([
    ["U.S.", 410, 1973], ["U.S.", 598, 2023], ["U.S.", 601, 2024], ["U.S.", 604, 2025], ["S. Ct.", 143, 2023], ["S. Ct.", 107, 1987], ["F.3d", 1, 1993], ["F.3d", 999, 2021], ["F.4th", 1, 2021], ["F.4th", 98, 2024], ["F.4th", 170, 2026], ["F. Supp. 3d", 678, 2023], ["F. Supp. 3d", 700, 2023], ["L. Ed. 2d", 147, 1999], ["A.3d", 320, 2024], ["S.W.3d", 690, 2024], ["P.3d", 550, 2024], ["N.E.3d", 230, 2024], ["So. 3d", 380, 2024], ["B.R.", 655, 2023], ["F.R.D.", 345, 2023], ["Cal. Rptr. 3d", 320, 2024],
  ] as const)("lets %s volume %i hold a case from %i", (abbr, volume, year) => {
    expect(volume).toBeLessThanOrEqual(limitOf(book(abbr), NOW) || Infinity);
    const years = yearsOf(book(abbr), volume);
    if (years) expect(year >= years.from && year <= years.to, JSON.stringify(years)).toBe(true);
  });

  it("knows which volumes hold a year's cases", () => {
    expect(volumesIn("F.2d", 1987)).toEqual([809, 836]);
    expect(volumesIn("S. Ct.", 1987)).toEqual([107, 108]);
    expect(volumesIn("F.3d", 1987)).toBeNull();
  });

  it("links a citation to CourtListener", () => {
    expect(courtListener("F. Supp. 2d", 905, 121)).toBe("https://www.courtlistener.com/c/F.%20Supp.%202d/905/121/");
  });
});
