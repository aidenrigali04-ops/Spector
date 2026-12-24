import { describe, expect, it } from "vitest";
import rows from "./books-data.json";
import { shelve } from "./books";
import { judge, type PrintedCase, type VolumeList } from "./judge";
import { byWord, headName, pagesFor, seriesTitle } from "./pages";
import { readBrief } from "./read";

const shelves = shelve(rows as (string | number)[][]);
const printed = (first: number, last: number, name: string, court: string, year: number): PrintedCase => ({ first, last, name, full: "", court, year, also: [] });
const open = (text: string, ...cases: PrintedCase[]) => pagesFor(judge(readBrief(text, shelves)[0]!, { complete: true, cases } satisfies VolumeList, new Date("2026-12-23T00:00:00Z")));
const azar = printed(1291, 1349, "J.D. v. Azar", "D.C. Cir.", 2019);

describe("pagesFor", () => {
  it("opens a West volume to the page asked for, with the even page on the left", () => {
    expect(open("Varghese v. China S. Airlines Co., 925 F.3d 1339 (11th Cir. 2019)", azar)).toMatchObject({
      left: 1338,
      right: 1339,
      side: "right",
      leftHead: "925 FEDERAL REPORTER, 3d SERIES",
      rightHead: "J.D. v. AZAR",
      citeAs: "Cite as 925 F.3d 1291 (D.C. Cir. 2019)",
      columns: 2,
      starts: false,
      pen: "Not Varghese",
    });
    expect(open("J.D. v. Azar, 925 F.3d 1291, 1300 (D.C. Cir. 2019)", azar)).toMatchObject({ left: 1290, right: 1291, starts: true, pen: "There it is" });
  });

  it("heads the U.S. Reports the way they are", () => {
    const pages = open("El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng, 525 U.S. 155 (1999)", printed(155, 181, "El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng", "U.S.", 1999));
    expect(pages).toMatchObject({ leftHead: "EL AL ISRAEL AIRLINES, LTD. v. TSUI YUAN TSENG", rightHead: "Cite as: 525 U. S. 155 (1999)", citeAs: "", columns: 1 });
  });

  it("draws a page of orders as one, whether or not the case is on it", () => {
    const denied = printed(1059, 1059, "Japan Air Lines Co. v. Abramson", "U.S.", 1985);
    expect(open("Japan Air Lines Co. v. Abramson, 470 U.S. 1059 (1985)", denied)).toMatchObject({ leftHead: "OCTOBER TERM", rightHead: "ORDERS", starts: false, pen: "There it is" });
    expect(open("Roe v. Doe, 470 U.S. 1059 (1985)", denied)).toMatchObject({ rightHead: "ORDERS", pen: "Look here" });
    expect(open("Roe v. Doe, 470 U.S. 1059 (2018)", denied)).toMatchObject({ rightHead: "ORDERS", pen: "Not Roe" });
  });

  it("writes the correction, or a question, in pen", () => {
    expect(open("J.D. v. Azar, 925 F.3d 1291 (D.C. Cir. 2018)", azar)?.pen).toBe("2019");
    expect(open("J.D. v. Azar, 925 F.3d 1291, 1400 (D.C. Cir. 2019)", azar)?.pen).toBe("Nearly");
    expect(open("925 F.3d 1291", azar)?.pen).toBe("This one?");
    expect(open("Roe v. Doe, 925 F.3d 9000 (D.C. Cir. 2019)", azar)).toMatchObject({ printed: false, pen: "Nothing here" });
  });

  it("opens nothing when there's nothing to show", () => {
    expect(open("Roe v. Doe, 925 F.3d 1355 (D.C. Cir. 2019)", azar)).toBeNull();
    expect(open("Roe v. Doe, 2019 WL 4639462 (D. Mass. 2019)")).toBeNull();
  });
});

describe("a running head", () => {
  it("names the series and the case", () => {
    expect(seriesTitle("F. Supp. 2d", "Federal Supplement")).toBe("FEDERAL SUPPLEMENT, 2d SERIES");
    expect(headName("Roe v. Doe")).toBe("ROE v. DOE");
  });

  it("finds the word that says which case it is", () => {
    expect(byWord("Varghese v. China S. Airlines Co.")).toBe("Varghese");
    expect(byWord("United States v. Smith")).toBe("Smith");
    expect(byWord("First National Bank v. City of Akron")).toBe("Akron");
    expect(byWord("In re Gault")).toBe("Gault");
    expect(byWord("In re Air Crash Disaster Near New Orleans, La.")).toBe("");
    expect(byWord("State v. Doe Industries")).toBe("Doe");
  });
});
