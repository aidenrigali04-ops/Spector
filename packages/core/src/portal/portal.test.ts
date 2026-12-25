import { describe, expect, it } from "vitest";
import { asksWhatItCovers, checkWords, COMMON_REQUESTS, datesIn, dayRange, pageNumbers, REQUEST_EXAMPLE_MAX, REQUEST_WHAT_MAX, uploadChecks } from ".";

const page = (page_no: number, text = "", over = {}) => ({ page_no, text, blank: false, hard_to_read: false, ...over });
const FIRST_QUARTER = { from: "2026-01-01", to: "2026-03-31" };

describe("the dates in a file", () => {
  it.each([
    ["Pay date 3/14/2026", ["2026-03-14"]],
    ["01-05-26 to 01-18-26", ["2026-01-05", "2026-01-18"]],
    ["Born 7/4/85", ["1985-07-04"]],
    ["2026-02-28T10:00", ["2026-02-28"]],
    ["Statement of March 3, 2026, due Sept. 9th 2026", ["2026-03-03", "2026-09-09"]],
    ["14 March 2026", ["2026-03-14"]],
  ])("%s", (text, days) => {
    expect(datesIn(text).map((d) => d.from)).toEqual(days);
  });

  it("reads a month alone as all of it", () => {
    expect(datesIn("Statement for February 2028")).toEqual([{ from: "2028-02-01", to: "2028-02-29" }]);
  });

  it("isn't fooled by numbers that aren't dates", () => {
    expect(datesIn("SSN 555-12-2024, call 212-555-0142, invoice 13/40/2026, 2/30/2026, ratio 1/2/3/2026, may 1200, 1/1/0026")).toEqual([]);
  });
});

describe("what's looked at in a file", () => {
  it("is nothing, for clear pages with a date asked for", () => {
    expect(uploadChecks([page(1, "Pay period 12/29/2025 to 1/11/2026")], 1, FIRST_QUARTER)).toEqual([]);
    expect(uploadChecks([page(1, "Statement for March 2026")], 1, FIRST_QUARTER)).toEqual([]);
    expect(uploadChecks([page(1)], 1, null)).toEqual([]);
  });

  it("names the pages that can't be read, and dates that aren't the ones asked for", () => {
    const checks = uploadChecks([page(1, "Born 7/4/1985. Paid 2/28/2025"), page(2, "", { hard_to_read: true }), page(3, "", { blank: true })], 3, FIRST_QUARTER);
    expect(checks).toEqual([{ kind: "hard_to_read", pages: [2] }, { kind: "blank", pages: [3] }, { kind: "other_dates", latest: "2025-02-28" }]);
    expect(checks.map((c) => checkWords(c, "client", FIRST_QUARTER))).toEqual([
      "Page 2 looks too blurred, dark or faint to read.",
      "Page 3 looks blank.",
      "None of the dates in it are from January 1 to March 31, 2026. The latest is February 28, 2025.",
    ]);
    expect(asksWhatItCovers(checks)).toBe(true);
    expect(asksWhatItCovers(checks.slice(0, 2))).toBe(false);
  });

  it("asks what a photo covers, and tells only the firm what wasn't looked at", () => {
    const checks = uploadChecks([page(1)], 140, FIRST_QUARTER);
    expect(checks).toEqual([{ kind: "no_dates" }, { kind: "partly", pages: 1 }]);
    expect(checks.map((c) => checkWords(c, "client", FIRST_QUARTER))).toEqual([null, null]);
    expect(checks.every((c) => checkWords(c, "firm", FIRST_QUARTER))).toBe(true);
  });
});

it("says pages and dates as people do", () => {
  expect([[2], [1, 2], [3, 1, 2, 7], [1, 3, 5]].map(pageNumbers)).toEqual(["Page 2", "Pages 1 and 2", "Pages 1 to 3 and 7", "Pages 1, 3, and 5"]);
  expect([dayRange("2026-01-01", "2026-03-31"), dayRange("2025-12-01", "2026-01-31"), dayRange("2026-03-03", "2026-03-03")]).toEqual([
    "January 1 to March 31, 2026",
    "December 1, 2025 to January 31, 2026",
    "March 3, 2026",
  ]);
});

it("starts from things a request can hold", () => {
  for (const c of COMMON_REQUESTS) {
    expect(c.what.length).toBeLessThanOrEqual(REQUEST_WHAT_MAX);
    expect(c.example.length).toBeLessThanOrEqual(REQUEST_EXAMPLE_MAX);
  }
});
