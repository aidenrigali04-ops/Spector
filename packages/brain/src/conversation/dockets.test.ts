import { docketNumbersIn, MemoryCache, type CourtDockets, type DocketFound, type SourceDeps } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { userText } from "../providers/types";
import { findDockets } from "./dockets";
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
  it("says so when the list holds none, and is null when the list cannot answer", async () => {
    expect(await findDockets("1:20-cv-03010", deps(list([])))).toMatchObject({ dockets: [], asked: ["1:20-cv-03010"] });
    expect(await findDockets("1:20-cv-03010", deps({ search: async () => null }))).toBeNull();
    expect(await findDockets("1:20-cv-03010", deps({ search: async () => { throw new Error("down"); } }))).toBeNull();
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
