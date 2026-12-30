import { describe, expect, it } from "vitest";
import { caseNamesMatch } from "./names";

/** Each brief's name against the source's: the ones that don't answer `want`. */
const wrong = (pairs: [brief: string, source: string][], want: boolean) =>
  pairs.filter(([brief, source]) => caseNamesMatch(brief, source) !== want).map((p) => p.join(" | "));

describe("a real case's name, written another way", () => {
  it("a state named in full against a source that says only State, People or Commonwealth", () => {
    expect(
      wrong(
        [
          ["State of Ohio v. Smith", "State v. Smith"],
          ["People of the State of California v. Anderson", "People v. Anderson"],
          ["Commonwealth of Pennsylvania v. Edmunds", "Commonwealth v. Edmunds"],
          ["Smith v. State of New York", "Smith v. State"],
        ],
        true,
      ),
    ).toEqual([]);
  });

  it("initials with or without spaces between them", () => {
    expect(
      wrong(
        [
          ["Chevron U.S.A. Inc. v. NRDC", "Chevron U. S. A. Inc. v. Natural Resources Defense Council, Inc."],
          ["J.L. Fulton Co. v. Brown", "J. L. Fulton Co. v. Brown"],
          ["J. L. Fulton Co. v. Brown", "J.L. Fulton Co. v. Brown"],
          ["J. Fulton v. Brown", "J.L. Fulton v. Brown"],
          ["U.S. v. Nixon", "U. S. v. Nixon"],
          ["Norfolk & W. R. Co. v. Smith", "Norfolk & Western Railway Co. v. Smith"],
        ],
        true,
      ),
    ).toEqual([]);
  });

  it("railroads: R.R., Ry. and the old R. Co.", () => {
    expect(
      wrong(
        [
          ["Erie R.R. v. Tompkins", "Erie R. Co. v. Tompkins"],
          ["Erie R.R. Co. v. Tompkins", "Erie R. Co. v. Tompkins"],
          ["Palmer v. S. Ry. Co.", "Palmer v. Southern R. Co."],
          ["Erie R. Co. v. Tompkins", "Erie Railroad Co. v. Tompkins"],
        ],
        true,
      ),
    ).toEqual([]);
  });

  it("abbreviations that aren't their word's own letters, and places written as initials", () => {
    expect(
      wrong(
        [
          ["Smith Ltd. P'ship v. Jones", "Smith Limited Partnership v. Jones"],
          ["Pub. Emps.' Ret. Sys. v. Betts", "Public Employees Retirement System v. Betts"],
          ["L.A. Cnty. v. Rettele", "Los Angeles County v. Rettele"],
          ["S.F. Baseball Assocs. v. Doe", "San Francisco Baseball Associates v. Doe"],
          ["V.I. Hous. Auth. v. Doe", "Virgin Islands Housing Authority v. Doe"],
          ["La. Power v. Doe", "Louisiana Power v. Doe"],
        ],
        true,
      ),
    ).toEqual([]);
  });

  it("the part of a party's name it is known by", () => {
    expect(
      wrong(
        [
          ["Univ. of Cal. v. Bakke", "Regents of the University of California v. Bakke"],
          ["Univ. of Ala. v. Garrett", "Board of Trustees of the University of Alabama v. Garrett"],
          ["Wrigley v. FTC", "William Wrigley, Jr., Co. v. Federal Trade Commission"],
        ],
        true,
      ),
    ).toEqual([]);
  });
});

describe("another case's name", () => {
  it("still isn't this one's", () => {
    expect(
      wrong(
        [
          ["State of Ohio v. Smith", "State of Iowa v. Smith"],
          ["State of Ohio v. Smith", "State v. Jones"],
          ["State Farm v. Smith", "State v. Smith"],
          ["State Bank of Ohio v. Smith", "State v. Smith"],
          ["People Express v. Smith", "People v. Smith"],
          ["Commonwealth Edison v. Smith", "Commonwealth v. Smith"],
          ["Commonwealth of Pennsylvania v. Smith", "State v. Smith"],
          ["Smith v. J. K. Jones", "Smith v. J. R. Jones"],
          ["Smith v. J.K. Jones", "Smith v. J.R. Jones"],
          ["In re A.B.", "In re B.A."],
          ["L.A. Cnty. v. Rettele", "Louisiana County v. Rettele"],
          ["Erie R.R. v. Tompkins", "Erie Realty Co. v. Tompkins"],
          ["Erie R. Smith v. Tompkins", "Erie Railroad Co. v. Tompkins"],
          ["Univ. of Tex. v. Bakke", "Regents of the University of California v. Bakke"],
          ["William v. FTC", "Robert Wrigley, Jr., Co. v. Federal Trade Commission"],
          ["Barney v. Doe", "Smith Barney, Inc. v. Doe"],
        ],
        false,
      ),
    ).toEqual([]);
  });
});
