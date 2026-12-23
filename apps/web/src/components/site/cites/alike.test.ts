import { describe, expect, it } from "vitest";
import { alike, spokenOf } from "./alike";

describe("alike", () => {
  // Each is a citation from a published opinion beside the name Harvard lists on that page.
  it.each([
    ["People v. Lee Kong", "People v. Kong"],
    ["Nesse v. Shaw Pittman", "Nesse v. Pittman"],
    ["Sharp v. Gov't of V.I.", "Sharp v. Government of the Virgin Islands"],
    ["Koster v. Lumbermens Mutual Casualty Co.", "Koster v. (American) Lumbermens Mutual Casualty Co."],
    ["Byrd v. Blue Ridge Rural Electric Corp.", "Byrd v. Blue Ridge Rural Electric Cooperative, Inc."],
    ["Friends For All Children v. Lockheed Aircraft Cory.", "Friends for All Children, Inc. v. Lockheed Aircraft Corp."],
    ["Calavo Growers of California v. Belgium", "Calavo Growers v. Belgium"],
    ["Boehringer-Mannheim Diagnostics v. Pan Am World Airways", "Boehringer-Mannheim Diagnostics, Inc. v. Pan American World Airways, Inc."],
    ["Cuevas v. Reading & Bates Drilling Co.", "Cuevas v. Reading & Bates Corp."],
    ["Sigalis v. Lido Maritime Co.-M/V ROYAL ODYSSEY", "Sigalas v. Lido Maritime, Inc."],
    ["Church of Scientology v. Dep't of the Army", "Church of Scientology v. United States Department of the Army"],
    ["Dep't of Justice v. Julian", "United States Department of Justice v. Julian"],
    ["Carter v. Dep't of Commerce", "Carter v. United States Department of Commerce"],
    ["Grand Cent. P'ship, Inc. v. Cuomo", "Grand Central Partnership, Inc. v. Cuomo"],
    ["Riverkeeper, Inc. v. EPA", "Riverkeeper, Inc. v. United States Environmental Protection Agency"],
    ["Cooling Water Intake Structure Coal. v. EPA", "Cooling Water Intake Structure Coal. v. U.S. Envtl. Prot. Agency"],
    ["Manning v. Princeton Consumer Disc.Co., Inc.", "Manning v. Princeton Consumer Discount Co."],
    ["Krys v. Lufthansa German Airlines", "Keys v. Lufthansa German Airlines"],
    ["Abramson v. Japan Airlines Co.", "Japan Air Lines Co. v. Abramson"],
    ["In re Subpoena Duces Tecum Issued to Commodity Futures Trading Comm’n (“In re CFTC Subpoena”)", "In re. Subpoena Duces Tecum Issued to Commodity Futures Trading Commission WD Energy Services Inc."],
  ])("%s is %s", (written, printed) => {
    expect(alike(written, printed)).toBe("same");
    expect(alike(printed, written)).toBe("same");
  });

  it.each([
    ["Simon v. G.D. Searle & Co.", "Debra A. v. G.D. Searle & Co."],
    ["Burns v. Holiday Travels, Inc.", "Bernhard v. Holiday Travels, Inc."],
    ["In re Air Crash Disaster Near New Orleans (Giacontieri)", "Giancontieri v. Pan American World Airways, Inc."],
    ["Smith v. United Airlines, Inc.", "Smith v. United States"],
    ["Smith v. Delta Co.", "Smith v. Jones Co."],
  ])("%s could be %s", (written, printed) => {
    expect(alike(written, printed)).toBe("part");
  });

  it.each([
    // Made up in Mata v. Avianca, beside what the page really prints.
    ["Varghese v. China S. Airlines Co.", "J.D. v. Azar"],
    ["Zicherman v. Korean Air Lines Co.", "Miccosukee Tribe of Indians v. United States"],
    ["Miller v. United Airlines, Inc.", "Greenleaf v. Garlock, Inc."],
    ["Petersen v. Iran Air", "United States v. ISS Marine Services, Inc."],
    // Shared by thousands of cases.
    ["United States v. Smith", "United States v. Garcia"],
    ["State v. Roe Industries", "State v. Doe Industries"],
    ["First National Bank v. Roe", "First National Bank v. Doe"],
    ["In re Estate of Miller", "In re Estate of Garcia"],
    ["United States v. Texas", "United States v. California"],
  ])("%s isn't %s", (written, printed) => {
    expect(alike(written, printed)).toBe("none");
  });
});

describe("spokenOf", () => {
  it("knows a case the sentence is about", () => {
    expect(spokenOf("The test is that of Hanna, ", "Hanna v. Plumer")).toBe(true);
    expect(spokenOf("We granted certiorari in the United States case, ", "United States v. Plumer")).toBe(false);
    expect(spokenOf("the plumer said, ", "Hanna v. Plumer")).toBe(false);
  });
});
