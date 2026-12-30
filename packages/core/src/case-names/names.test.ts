import { describe, expect, it } from "vitest";
import { anotherStatesCase, caseNamesMatch } from "./names";

const bothWays = (pairs: [string, string][]) => pairs.flatMap(([a, b]): [string, string][] => [[a, b], [b, a]]);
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

  it("initials closed up, with periods or without, on either side", () => {
    expect(
      wrong(
        [
          ...bothWays([
            ["J.C. Penney Co. v. Doe", "JC Penney Co. v. Doe"],
            ["J. C. Penney Co. v. Doe", "JC Penney Co. v. Doe"],
            ["K.C. Southern v. Doe", "KC Southern v. Doe"],
            ["A.P. Bell v. Doe", "AP Bell v. Doe"],
            ["Doe v. V.I.", "Doe v. VI"],
            ["B.E. & K. Constr. Co. v. NLRB", "BE & K Construction Co. v. NLRB"],
            ["L.A. Gear v. Doe", "LA Gear v. Doe"],
            ["LA Cnty. v. Rettele", "L.A. County v. Rettele"],
            ["In re S.F.", "In re S. F."],
          ]),
          ["J.C. Penney v. Doe", "JC Penney Co. v. Doe"],
          ["JC Penney v. Doe", "J.C. Penney Co. v. Doe"],
          ["J. C. Penney v. Doe", "JC Penney Co. v. Doe"],
          ["R.J. Reynolds v. Doe", "RJ Reynolds Tobacco v. Doe"],
          ["RJ Reynolds v. Doe", "R.J. Reynolds Tobacco Co. v. Doe"],
          ["RJ Reynolds v. Doe", "R. J. Reynolds Tobacco Co. v. Doe"],
          ["JCP v. Doe", "J. C. Penney Co. v. Doe"],
          ["J. Fulton v. Brown", "J. L. Fulton v. Brown"],
          ["In re J. Fulton", "In re J. L. Fulton"],
          ["In re Estate of J. Fulton", "In re Estate of J.L. Fulton"],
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
          ["Dartmouth Coll. v. Woodward", "Trustees of Dartmouth College v. Woodward"],
          ["State Univ. of N.Y. v. Fox", "Board of Trustees of the State University of New York v. Fox"],
          ["Bd. of Regents v. Roth", "Board of Regents of State Colleges v. Roth"],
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

  it("one of two or more initials is never a compass word", () => {
    expect(
      wrong(
        bothWays([
          ["Smith v. West", "Smith v. W.R. Grace & Co."],
          ["Smith v. West", "Smith v. W. R. Grace & Co."],
          ["Smith v. Western", "Smith v. W.W. Grainger, Inc."],
          ["East Co. v. Doe", "E. J. Gallo Co. v. Doe"],
          ["East Co. v. Doe", "E.J. Gallo Co. v. Doe"],
          ["South v. Doe", "S.B. South Co. v. Doe"],
          ["W. Co. v. Doe", "W.R. Grace & Co. v. Doe"],
        ]),
        false,
      ),
    ).toEqual([]);
  });

  it("initials keep their order, and the one that's given comes first", () => {
    expect(
      wrong(
        [
          ...bothWays([
            ["A.B. Smith v. Doe", "B.A. Smith v. Doe"],
            ["A. B. Smith v. Doe", "B. A. Smith v. Doe"],
            ["In re J.S. Smith", "In re S.J. Smith"],
            ["J.K. Smith v. Doe", "J.R. Smith v. Doe"],
          ]),
          ["L. Fulton v. Brown", "J.L. Fulton v. Brown"],
          ["J.L. Fulton v. Brown", "J. Fulton v. Brown"],
        ],
        false,
      ),
    ).toEqual([]);
  });

  it("a party that's only initials, or initials and a surname, isn't a place", () => {
    expect(
      wrong(
        bothWays([
          ["In re S.F.", "In re San Francisco"],
          ["In re L.A.", "In re Los Angeles County Litigation"],
          ["In re V.I.", "In re Virgin Islands"],
          ["In re L.A.", "In re Louisiana"],
          ["Estate of S.F. v. Doe", "San Francisco v. Doe"],
          ["Los Angeles v. Doe", "L.A. Smith v. Doe"],
          ["L.A. Gear v. Doe", "Louisiana Gear v. Doe"],
        ]),
        false,
      ),
    ).toEqual([]);
  });

  it("who runs an institution isn't enough to skip to a common word", () => {
    expect(
      wrong(
        [
          ["State v. Smith", "Board of Regents of State Colleges v. Smith"],
          ["Univ. v. Smith", "Regents of the University of California v. Smith"],
          ["California v. Smith", "Regents of the University of California v. Smith"],
          ["College v. Smith", "Trustees of Boston College v. Smith"],
          ["Univ. of Cal. v. Bakke", "Regents of the University of Michigan v. Bakke"],
          ["Fund v. Doe", "Trustees of the Carpenters Fund v. Doe"],
          ["Hospital v. Doe", "Board of Trustees of Hospital Employees Fund v. Doe"],
          ["Local v. Doe", "Trustees of Local 100 Pension Fund v. Doe"],
        ],
        false,
      ),
    ).toEqual([]);
  });

  it("a school whose name shares words with another's isn't that school, whoever runs it", () => {
    const others: [string, string][] = [
      ["University of California", "Trustees of the California State University"],
      ["Univ. of Cal.", "Trustees of the California State University"],
      ["University of Pennsylvania", "Trustees of Pennsylvania State University"],
      ["University of Washington", "Board of Regents of Washington State University"],
      ["University of Texas", "Board of Regents of Texas State University"],
      ["University of Texas", "Board of Regents of the University of North Texas"],
      ["University of Carolina", "Trustees of the University of South Carolina"],
      ["University of Alabama", "Board of Trustees of the University of South Alabama"],
      ["University of Florida", "Board of Trustees of the University of Central Florida"],
      ["University of Michigan", "Board of Trustees of Western Michigan University"],
      ["Univ. of Ill.", "Board of Trustees of Southern Illinois University"],
      // The same words in another order.
      ["University of Miami", "Trustees of Miami University"],
      ["University of Washington", "Trustees of Washington University"],
      ["Washington University", "Board of Regents of the University of Washington"],
      ["Boston University", "Trustees of Boston College"],
    ];
    const cases = others.map(([a, b]): [string, string] => [`${a} v. Smith`, `${b} v. Smith`]);
    expect(wrong([...cases, ...cases.map(([a, b]): [string, string] => [b, a])], false)).toEqual([]);
  });
});

describe("a state named in full, against a source that says only State", () => {
  it("is held to the court's state when its name says one", () => {
    const other = (brief: string, court: string, source = "State v. Smith") => anotherStatesCase(brief, source, court);
    expect(other("State of New York v. Smith", "Ohio Supreme Court")).toBe(true);
    expect(other("Smith v. State of New York", "Supreme Court of Ohio", "Smith v. State")).toBe(true);
    expect(other("State of Virginia v. Smith", "West Virginia Supreme Court of Appeals")).toBe(true);
    expect(other("State of West Virginia v. Smith", "West Virginia Supreme Court of Appeals")).toBe(false);
    expect(other("State of Ohio v. Smith", "Ohio Supreme Court")).toBe(false);
    // Nothing to hold it to: no state in the court's name, or two; a brief that says only State; a source that says which.
    expect(other("State of New York v. Smith", "Supreme Court")).toBe(false);
    expect(other("State of Ohio v. Smith", "New York Supreme Court, Washington County")).toBe(false);
    expect(other("State v. Smith", "Ohio Supreme Court")).toBe(false);
    expect(other("State of Ohio v. Smith", "Ohio Supreme Court", "State of Ohio v. Smith")).toBe(false);
  });
});
