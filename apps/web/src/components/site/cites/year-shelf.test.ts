import { describe, expect, it } from "vitest";
import { FIRST_YEAR, LAST_YEAR, shelvesOf } from "./year-shelf";

const years = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
const all = (year: number) => [...shelvesOf(year).federal, ...shelvesOf(year).state];
const find = (year: number, abbr: string) => all(year).find((set) => set.abbr === abbr);

describe("shelvesOf", () => {
  it("puts well-known cases in the year they were decided", () => {
    const holds = (year: number, abbr: string, volume: number) => {
      const set = find(year, abbr);
      return set !== undefined && set.from <= volume && volume <= set.to;
    };
    expect(holds(1954, "U.S.", 347)).toBe(true); // Brown v. Board of Education
    expect(holds(1973, "U.S.", 410)).toBe(true); // Roe v. Wade
    expect(holds(1987, "F.2d", 821)).toBe(true); // In re Air Crash Disaster Near New Orleans
    expect(holds(1992, "U.S.", 504)).toBe(true); // Quill v. North Dakota
    expect(holds(1999, "F.3d", 174)).toBe(true); // Greenleaf v. Garlock
    expect(holds(2012, "F. Supp. 2d", 905)).toBe(true); // United States v. ISS Marine Services
    expect(holds(2015, "U.S.", 576)).toBe(true); // Obergefell v. Hodges
    expect(holds(2018, "U.S.", 585)).toBe(true); // South Dakota v. Wayfair
  });

  it("dates volumes to within a year of the cases in them, state courts' too", () => {
    const cases: [year: number, abbr: string, volume: number][] = [
      [1945, "F.2d", 148], // United States v. Aluminum Co. of America
      [1948, "P.2d", 199], // Summers v. Tice
      [1951, "F. Supp.", 98], // Brown v. Board of Education, in the District of Kansas
      [1954, "S.E.2d", 84], // Lucy v. Zehmer
      [1957, "N.Y.S.2d", 163], // Bing v. Thunig
      [1960, "A.2d", 161], // Henningsen v. Bloomfield Motors
      [1963, "Cal. Rptr.", 27], // Greenman v. Yuba Power Products
      [1965, "N.W.2d", 133], // Hoffman v. Red Owl Stores
      [1973, "So. 2d", 280], // Hoffman v. Jones
      [1975, "N.E.2d", 328], // Donahue v. Rodd Electrotype
      [1976, "Cal. Rptr.", 131], // Tarasoff v. Regents
      [1984, "F. Supp.", 597], // In re Agent Orange
      [1985, "A.2d", 488], // Smith v. Van Gorkom
      [1988, "Cal. Rptr.", 245], // Brown v. Superior Court
      [2000, "Cal. Rptr. 2d", 99], // Armendariz v. Foundation Health
      [2003, "N.E.2d", 798], // Goodridge v. Department of Public Health
      [2004, "F.R.D.", 229], // Zubulake V
      [2010, "F. Supp. 2d", 704], // Perry v. Schwarzenegger
      [2018, "Cal. Rptr. 3d", 232], // Dynamex v. Superior Court
    ];
    const near = (year: number, abbr: string, volume: number) => [year - 1, year, year + 1].some((y) => all(y).some((s) => s.abbr === abbr && s.from <= volume && volume <= s.to));
    for (const [year, abbr, volume] of cases) expect(near(year, abbr, volume), `${volume} ${abbr}`).toBe(true);
  });

  it("has a shelf for every year, with sets that run forward", () => {
    for (const year of years) {
      const { federal, state, volumes } = shelvesOf(year);
      expect(federal.length).toBeGreaterThan(3);
      expect(state.length).toBeGreaterThan(5);
      expect(volumes).toBeGreaterThan(50);
      for (const set of all(year)) expect(set.to, `${set.abbr} in ${year}`).toBeGreaterThanOrEqual(set.from);
    }
  });

  it("never puts F.3d before 1993 or F.2d after it stopped", () => {
    expect(find(1992, "F.3d")).toBeUndefined();
    expect(find(1993, "F.3d")).toMatchObject({ from: 1 });
    expect(find(1994, "F.2d")).toBeUndefined();
  });
});
