import { docketCaseAsked, docketNumbersIn, MemoryCache, type CourtDockets, type DocketFound, type SourceDeps } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { userText } from "../providers/types";
import { findDockets, nameFit, namesCourt, saysCourt } from "./dockets";
import { answerUserTurn, generalUserTurn } from "./prompt";
import { context } from "./test-support";

// Constructed dockets: no real case.
const docket = (over: Partial<DocketFound>): DocketFound => ({ id: 1, court: "xxd", courtName: "District Court, X.D. Example", courtCitation: "X.D. Ex.", docketNumber: "1:20-cv-03010", caseName: "Alder v. Birch", dateFiled: "2020-10-20", dateTerminated: null, dateLastFiling: "2026-12-01", judge: "Pat Example", natureOfSuit: "Contract", filingsUrl: "https://www.courtlistener.com/docket/1/alder-v-birch/", pacerUrl: "https://ecf.xxd.uscourts.gov/cgi-bin/DktRpt.pl?5", ...over });
const list = (dockets: DocketFound[], asked: string[] = []): CourtDockets => ({ search: async (q) => (asked.push(q.number ?? ""), { release: { snapshot: "2026-12-31" }, dockets, more: false }) });
const deps = (courtDockets?: CourtDockets): SourceDeps => ({ fetch: (async () => new Response("", { status: 404 })) as typeof fetch, cache: new MemoryCache(), ...(courtDockets ? { courtDockets } : {}) });

describe("docket numbers in a message", () => {
  it("reads a number written with its case type, or called a number", () => {
    expect(docketNumbersIn("Status of 1:20-cv-03010 in D.D.C.?")).toEqual(["1:20-cv-03010"]);
    expect(docketNumbersIn("see 20-cv-3010 (APM) and 2:19-bk-12345-ABC")).toEqual(["20-cv-3010", "2:19-bk-12345-ABC"]);
    expect(docketNumbersIn("Epic v. Apple, No. 21-16506 (9th Cir.)")).toEqual(["21-16506"]);
    expect(docketNumbersIn("docket number 22-11068, case no. 22-11068")).toEqual(["22-11068"]);
  });
  it("reads a pasted dash, a list of numbers, and the case type written last or first", () => {
    expect(docketNumbersIn("Case No. 22\u201111068 and No. 22\u2013451")).toEqual(["22-11068", "22-451"]);
    expect(docketNumbersIn("Nos. 21-16506, 21-16695")).toEqual(["21-16506", "21-16695"]);
    expect(docketNumbersIn("No. 20-1234-cv; No. CV 20-3010", 3)).toEqual(["20-1234-cv", "CV 20-3010"]);
  });
  it("takes no filing, law, exhibit or order number for one", () => {
    for (const t of ["ECF No. 45-2", "Dkt. No. 45-2", "Doc. No. 12-3", "Pub. L. No. 94-553", "H.R. Rep. No. 94-1476", "Interrogatory Nos. 12-15", "Exhibit No. 12-345", "Patent No. 10-123456", "General Order No. 21-03"]) expect(docketNumbersIn(t), t).toEqual([]);
  });
  it("takes no date, statute, page range or phone number for one", () => {
    expect(docketNumbersIn("On 12-20-2024 see 42 U.S.C. § 1983, pages 22-451, call 555-0100, 28-cv is nothing, section 16-003")).toEqual([]);
  });
});

describe("findDockets", () => {
  it("asks nothing when no number is written or there is no list", async () => {
    const asked: string[] = [];
    expect(await findDockets("What is summary judgment?", deps(list([], asked)))).toBeNull();
    expect(asked).toEqual([]);
    expect(await findDockets("1:20-cv-03010", deps())).toBeNull();
  });
  it("gives the case, and only the court the message names when it names one", async () => {
    const both = [docket({}), docket({ id: 2, court: "yyd", courtCitation: "Y.D. Ex.", caseName: "Cedar v. Dogwood" })];
    expect((await findDockets("1:20-cv-03010", deps(list(both))))?.dockets.map((d) => d.name)).toEqual(["Alder v. Birch", "Cedar v. Dogwood"]);
    const one = await findDockets("What happened in 1:20-cv-03010 (Y.D. Ex.)?", deps(list(both)));
    expect(one).toMatchObject({ snapshot: "2026-12-31", asked: ["1:20-cv-03010"], more: false });
    expect(one?.dockets).toEqual([{ number: "1:20-cv-03010", name: "Cedar v. Dogwood", court: "Y.D. Ex.", filed: "2020-10-20", closed: null, lastFiling: "2026-12-01", judge: "Pat Example", suit: "Contract", url: "https://www.courtlistener.com/docket/1/alder-v-birch/", pacerUrl: "https://ecf.xxd.uscourts.gov/cgi-bin/DktRpt.pl?5" }]);
  });
  it("knows a court by its citation as a whole, never by letters inside other words", () => {
    expect(namesCourt("Was 3:20-cv-01234 dismissed or closed?", "D. Or.")).toBe(false);
    expect(namesCourt("remind me", "D. Me.")).toBe(false);
    expect(namesCourt("pending in D. Or. now", "D. Or.")).toBe(true);
    expect(namesCourt("(S.D.N.Y. 2020)", "S.D.N.Y.")).toBe(true);
    expect(namesCourt("in the SDNY", "S.D.N.Y.")).toBe(true);
    expect(namesCourt("N.D.Cal.", "N.D. Cal.")).toBe(true);
    expect(namesCourt("the 9th Cir. appeal", "9th Cir.")).toBe(true);
    expect(namesCourt("SCOTUS", "SCOTUS")).toBe(false);
  });
  it("drops a number with no case type that finds nothing", async () => {
    expect(await findDockets("See No. 94-553.", deps(list([])))).toBeNull();
  });
  it("says so when the list holds none, and is null when the list cannot answer", async () => {
    expect(await findDockets("1:20-cv-03010", deps(list([])))).toMatchObject({ dockets: [], asked: ["1:20-cv-03010"] });
    expect(await findDockets("1:20-cv-03010", deps({ search: async () => null }))).toBeNull();
    expect(await findDockets("1:20-cv-03010", deps({ search: async () => { throw new Error("down"); } }))).toBeNull();
  });
});

describe("a case asked for by its name", () => {
  it("reads the case a docket question names, without the question's own words", () => {
    const read = (t: string) => docketCaseAsked(t)?.name ?? null;
    const reads: [string, string][] = [
      ["What is the docket number for Alder Corp. v. Birch LLC in S.D.N.Y.?", "Alder Corp v. Birch LLC"],
      ["Is United States v. Cedar Holdings, Inc. still pending?", "United States v. Cedar Holdings Inc"],
      ["Pull the docket for In re Dogwood Holdings bankruptcy", "In re Dogwood Holdings"],
      ["Status of the case Elm & Fir Co. v. Gum?", "Elm & Fir Co v. Gum"],
      // A court, a judge or a second sentence after the name is no part of it.
      ["who is the judge in Alder v. Birch, S.D.N.Y.?", "Alder v. Birch"],
      ["Who is the judge in Alder v. Birch, Ninth Circuit?", "Alder v. Birch"],
      ["Docket for Alder v. Birch SDNY", "Alder v. Birch"],
      ["Docket for Alder v. Birch, District of New Jersey", "Alder v. Birch"],
      ["Find the docket for Alder v. Birch. Thanks", "Alder v. Birch"],
      // The question's own words before the name go, in either case.
      ["Docket for Alder v. Birch in the Federal Circuit", "Alder v. Birch"],
      ["Was People v. Birch terminated?", "People v. Birch"],
      ["Judge in Alder v. Birch?", "Alder v. Birch"],
      // The government, however it is written.
      ["Who is the judge in U.S. v. Birch-Cedar?", "United States v. Birch-Cedar"],
      ["Docket for USA v. Birch", "United States v. Birch"],
      // Typed without capitals, or all in capitals.
      ["case number for alder v. birch", "alder v. birch"],
      ["the docket in alder v. birch", "alder v. birch"],
      ["docket for in re dogwood holdings", "In re dogwood holdings"],
      ["DOCKET FOR IN RE DOGWOOD CORP", "In re DOGWOOD CORP"],
      ["Docket for Alder V. Birch", "Alder v. Birch"],
      // A name that opens with a digit or a small letter.
      ["Docket for 3M Co. v. eBirch Inc.", "3M Co v. eBirch Inc"],
      ["Docket for Bank of Alder, N.A. v. State of Birch ex rel. Cedar", "Bank of Alder, N.A v. State of Birch ex rel. Cedar"],
    ];
    for (const [t, name] of reads) expect(read(t), t).toBe(name);
    expect(docketCaseAsked("Who is the judge in Alder vs. Birch of Ohio, filed in 2023?")).toMatchObject({ name: "Alder v. Birch of Ohio", written: expect.stringContaining("Alder vs. Birch of Ohio"), year: 2023 });
    // "of 2015" is a statute's year, not the case's.
    expect(docketCaseAsked("Docket for Alder v. Birch on the amendments of 2015")?.year).toBeUndefined();
    const not = [
      "What did Alder v. Birch hold about notice?",
      "Is summary judgment still pending a ruling?",
      "What is the status of the law after Alder v. Birch?",
      "Find the docket for my client",
      // Words about a docket in another sentence than the decision's name.
      "Under Alder v. Birch, is a complaint dismissed for want of notice? The motion is still pending.",
      "Is Alder v. Birch still good law? The status of the case matters to us.",
      "My client was assigned to a new division. Does Alder v. Birch protect her speech?",
    ];
    for (const t of not) expect(docketCaseAsked(t), t).toBeNull();
    // A very long paste is read in a moment.
    const began = Date.now();
    expect(docketCaseAsked(`docket ${"Alder ".repeat(40_000)}`)).toBeNull();
    expect(Date.now() - began).toBeLessThan(500);
  });
  it("knows a court said in words as well as cited", () => {
    const sd = { name: "District Court, S.D. New York", citation: "S.D.N.Y." };
    expect(saysCourt("in the Southern District of New York", sd)).toBe(true);
    expect(saysCourt("filed in SDNY", sd)).toBe(true);
    expect(saysCourt("in the Eastern District of New York", sd)).toBe(false);
    const idaho = { name: "District Court, D. Idaho", citation: "D. Idaho" };
    expect(saysCourt("in the District of Idaho", idaho)).toBe(true);
    const kansas = { name: "District Court, D. Kansas", citation: "D. Kan." };
    expect(saysCourt("in the Western District of Kansas City", kansas)).toBe(false);
    const ninth = { name: "Court of Appeals for the Ninth Circuit", citation: "9th Cir." };
    expect(saysCourt("on appeal to the Ninth Circuit", ninth)).toBe(true);
    expect(saysCourt("the 9th Circuit case", ninth)).toBe(true);
    expect(saysCourt("the Second Circuit", ninth)).toBe(false);
  });
  const courts = async () => [
    { id: "xxd", name: "District Court, X.D. Example", citation: "X.D. Ex.", jurisdiction: "FD" },
    { id: "xxb", name: "United States Bankruptcy Court, E.D. Example", citation: "Bankr. E.D. Ex.", jurisdiction: "FB" },
  ];
  it("looks the name up in the court and year the message names, then by the name alone", async () => {
    const asked: unknown[] = [];
    const found = docket({});
    const byName: CourtDockets = {
      courts,
      search: async (q) => (asked.push(q), { release: { snapshot: "2026-12-31" }, dockets: q.court || q.year ? [] : [found], more: false }),
    };
    const got = await findDockets("Who is the judge in Alder v. Birch in X.D. Ex., filed in 2020?", deps(byName));
    expect(asked).toEqual([
      { name: "Alder v. Birch", limit: 25, court: "xxd", year: 2020 },
      { name: "Alder v. Birch", limit: 25, court: "xxd" },
      { name: "Alder v. Birch", limit: 25 },
    ]);
    expect(got).toMatchObject({ by: "name", asked: ["Alder v. Birch"], snapshot: "2026-12-31", more: false });
    expect(got!.dockets[0]).toMatchObject({ number: "1:20-cv-03010", name: "Alder v. Birch" });
    // The bankruptcy court is meant only when the message says bankruptcy.
    asked.length = 0;
    await findDockets("Docket for In re Dogwood Holdings, bankruptcy in the Eastern District of Example", deps({ ...byName, search: async (q) => (asked.push(q), { release: { snapshot: "2026-12-31" }, dockets: [found], more: false }) }));
    expect(asked).toEqual([{ name: "In re Dogwood Holdings", limit: 25, court: "xxb" }]);
  });
  it("puts the case with its parties in the order asked first, and leaves out a copy with no filing day", async () => {
    const rows = [
      docket({ id: 1, caseName: "Birch v. Alder", docketNumber: "1:23-mc-00067" }),
      docket({ id: 2, caseName: "Alder Birch", docketNumber: "05-81047" }),
      docket({ id: 3, caseName: "ALDER CORP. v. BIRCH LLC", docketNumber: "1:20-cv-03010" }),
      docket({ id: 4, caseName: "Alder v. Birch", docketNumber: "Civil Action No. 2020-3010", dateFiled: null }),
    ];
    const got = await findDockets("What is the docket number for Alder v. Birch?", deps({ search: async () => ({ release: { snapshot: "2026-12-31" }, dockets: rows, more: false }) }));
    expect(got!.dockets.map((d) => d.number)).toEqual(["1:20-cv-03010", "1:23-mc-00067", "05-81047"]);
    expect([nameFit("In re Dogwood Holdings", "Dogwood Holdings, Inc."), nameFit("In re Dogwood Holdings", "Elm v. Dogwood Holdings")]).toEqual([2, 0]);
  });
  it("says so when no case carries the name, looks nothing up for a question on the law, and never throws", async () => {
    const none: CourtDockets = { search: async () => ({ release: { snapshot: "2026-12-31" }, dockets: [], more: false }) };
    expect(await findDockets("What is the docket number for Alder v. Birch?", deps(none))).toEqual({ snapshot: "2026-12-31", asked: ["Alder v. Birch"], by: "name", more: false, dockets: [] });
    let calls = 0;
    const counting: CourtDockets = { search: async () => (calls++, null) };
    expect(await findDockets("What did Alder v. Birch hold?", deps(counting))).toBeNull();
    expect(calls).toBe(0);
    expect(await findDockets("Docket for Alder v. Birch?", deps({ courts: () => Promise.reject(new Error("down")), search: () => Promise.reject(new Error("down")) }))).toBeNull();
  });
  it("tells the answer the match is by name", () => {
    const ctx = context({ dockets: { snapshot: "2026-12-31", asked: ["Alder v. Birch"], by: "name", more: true, dockets: [] } });
    const turn = generalUserTurn("Q?", ctx, "2027-01-01");
    expect(turn).toContain('asked="Alder v. Birch" found_by="the case\'s name" more="other cases carry this name too"');
    expect(turn).toContain("A case found by its name may be another case of the same name");
  });
});

describe("the answer's turn", () => {
  const ctx = context({ dockets: { snapshot: "2026-12-31", asked: ["1:20-cv-03010"], more: false, dockets: [{ number: "1:20-cv-03010", name: 'Alder "A" v. <Birch>', court: "X.D. Ex.", filed: "2020-10-20", closed: null, lastFiling: null, judge: "Pat Example", suit: "", url: "https://www.courtlistener.com/docket/1/a/", pacerUrl: null }] } });
  it("carries the case, escaped, with the list's date, in both kinds of answer", () => {
    for (const turn of [generalUserTurn("Q?", ctx, "2027-01-01"), userText(answerUserTurn("Q?", ctx, "2027-01-01"))]) {
      expect(turn).toContain('as_of="2026-12-31" asked="1:20-cv-03010"');
      expect(turn).toContain('<docket number="1:20-cv-03010" court="X.D. Ex." name="Alder &quot;A&quot; v. &lt;Birch>" filed="2020-10-20" judge="Pat Example" filings_url="https://www.courtlistener.com/docket/1/a/"/>');
      expect(turn).toContain("Never state a fact about a case's docket that is not in <dockets>");
    }
  });
  it("says nothing of dockets when none was looked up", () => expect(generalUserTurn("Q?", context(), "2027-01-01")).not.toContain("<dockets"));
});
