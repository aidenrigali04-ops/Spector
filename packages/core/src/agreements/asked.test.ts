import { describe, expect, it } from "vitest";
import { kindPlaces, leftOut, saysOf, signingPlaces } from "./asked";
import { placeOfWords, placesInTitle, wordsAt } from "./plan";

const at = (request: string, words = request) => placeOfWords(request, words)!;

describe("words said to name the kind of agreement and whose it is", () => {
  const kept = (request: string, called: string, known: string[] = ["Marcus Hale"]) => kindPlaces(request, at(request), [called], known).map((s) => wordsAt(request, s));

  it("are kept when that's all they do", () => {
    expect(kept("An engagement letter for Marcus Hale", "Engagement letter")).toEqual(["An engagement letter for Marcus Hale"]);
    expect(kept("A nondisclosure agreement", "Mutual NDA")).toEqual(["A nondisclosure agreement"]);
    expect(kept("A letter for the harbor lease", "Engagement letter", ["Harbor lease indemnity dispute"])).toEqual(["A letter for the harbor lease"]);
  });

  it("are kept only as far as they do", () => {
    expect(kept("An engagement letter for Marcus Hale with a 10% late fee and no arbitration", "Engagement letter")).toEqual(["An engagement letter for Marcus Hale"]);
    expect(kept("A flat fee engagement letter for Marcus Hale governed by Oregon law", "Flat fee engagement letter")).toEqual(["A flat fee engagement letter for Marcus Hale"]);
    expect(kept("A flat fee agreement with a flat fee of $2,500", "Flat fee agreement")).toEqual(["A flat fee agreement"]);
    // The closest template isn't for a flat fee, so nothing says that yet.
    expect(kept("A flat fee engagement letter", "Engagement letter")).toEqual(["A", "engagement letter"]);
    // One word of the matter's name isn't the matter.
    expect(kept("indemnity", "Engagement letter", ["Harbor lease indemnity dispute"])).toEqual([]);
  });
});

describe("words said to be about who signs", () => {
  const signing = (request: string) => {
    const { shown, placed } = signingPlaces(request, at(request));
    return { shown: shown.map((s) => wordsAt(request, s)), placed: placed.map((s) => wordsAt(request, s)) };
  };

  it("are shown with the people beside them", () => {
    expect(signing("Both he and his wife sign it").shown).toEqual(["Both he and his wife sign it"]);
    expect(signing("Signed by Jordan Pike and Priya Shah").shown).toEqual(["Signed by Jordan Pike and Priya Shah"]);
    expect(signing("every page is initialed")).toEqual({ shown: ["every page is initialed"], placed: ["every page is initialed"] });
  });

  it("aren't a term said in the same breath", () => {
    expect(signing("Both sign, and the late fee is 5%")).toEqual({ shown: ["Both sign"], placed: ["Both sign"] });
    expect(signing("Both sign, and disputes go to arbitration").shown).toEqual(["Both sign"]);
    expect(signing("No arbitration, and both sign").shown).toEqual(["both sign"]);
    expect(signing("A signing bonus for the paralegal")).toEqual({ shown: [], placed: [] });
    expect(signing("the late fee is 5%")).toEqual({ shown: [], placed: [] });
  });

  it("are shown and still not placed when they set a figure", () => {
    expect(signing("Both sign within 5 days")).toEqual({ shown: ["Both sign within 5 days"], placed: [] });
    expect(signing("Both sign within five days").placed).toEqual([]);
  });
});

describe("what they want left out", () => {
  it("is each thing by the words that name it", () => {
    expect(leftOut("No arbitration")).toEqual({ things: [["arbitration"]], only: true });
    expect(leftOut("don't include a mandatory arbitration clause")).toEqual({ things: [["arbitration"]], only: true });
    expect(leftOut("No arbitration, mediation or class waivers")).toEqual({ things: [["arbitration"], ["mediation"], ["class", "waivers"]], only: true });
    expect(leftOut("No 2% late fee")).toEqual({ things: [["late", "fee"]], only: true });
    expect(leftOut("No interest in the first 30 days")).toEqual({ things: [["interest"]], only: true });
  });

  it("isn't all there is when they want something too", () => {
    expect(leftOut("Invoices due within 15 days, no extensions")).toEqual({ things: [["extensions"]], only: false });
    expect(leftOut("No arbitration, and he can end it at any time on notice")).toMatchObject({ only: false });
    expect(leftOut("Invoices are due no later than 15 days")).toEqual({ things: [], only: false });
    expect(leftOut("Costs not to exceed $500")).toEqual({ things: [], only: false });
  });

  it("is looked for as a section says it, or says there's none", () => {
    const says = (text: string, thing = ["arbitration"], title = "Disputes") => saysOf({ title, text }, thing);
    expect(says("Any dispute goes to binding arbitration.")).toBe("has");
    expect(says("An arbitrator decides any dispute.")).toBe("has");
    expect(says("Disputes are not subject to arbitration.")).toBe("denies");
    expect(says("Disputes go to court.")).toBeNull();
    // Both words, in one sentence.
    expect(says("We bill our fee monthly. Late filings are the client's.", ["late", "fee"])).toBeNull();
    // Its title says the rest of it.
    expect(says("The client pays filing fees, travel and experts.", ["travel", "costs"], "Costs")).toBe("has");
    expect(says("The client doesn't pay for travel.", ["travel", "costs"], "Costs")).toBe("denies");
    expect(says("The client pays filing fees.", ["travel", "costs"], "Costs")).toBeNull();
    expect(says("The courts of Marin County hear it.", ["arbitration"], "Arbitration")).toBe("has");
    expect(says("The parties waive arbitration.", ["arbitration"], "Arbitration")).toBe("denies");
  });
});

it("a title names a place only by a state, a county or court, or a name in capitals", () => {
  expect(placesInTitle("California consulting agreement", "a consulting agreement")).toEqual(["California"]);
  expect(placesInTitle("Multnomah County venue", "disputes go to court")).toEqual(["Multnomah"]);
  expect(placesInTitle("JAMS rules", "disputes")).toEqual(["JAMS"]);
  expect(placesInTitle("Governing Law And Venue", "where disputes go")).toEqual([]);
  expect(placesInTitle("Mutual NDA", "a nondisclosure agreement")).toEqual([]);
  expect(placesInTitle("Oregon law", "governed by oregon law")).toEqual([]);
});
