import { describe, expect, it } from "vitest";
import { ACRES, AS_DEEDED, deed, LOT } from "./lot";
import { closure, corners, read, sayBearing, sayFeet, suspects } from "./survey";

const lines = (text: string) => read(text).calls.map((c) => `${sayBearing(c.azimuth)} ${sayFeet(c.feet)}`);

describe("reading a legal description", () => {
  it("reads bearings however they're written", () => {
    const same = ["North 14° 20' 30\" East, 236.00 feet", "N14°20'30\"E 236'", "N. 14 degrees 20 minutes 30 seconds E., a distance of 236 ft.", "N 14-20-30 E 236.00 feet", "n 14º 20’ 30” e, two hundred thirty-six (236) feet"];
    for (const s of same) expect(lines(`thence ${s} to a pin`), s).toEqual(["N 14° 20′ 30″ E 236.00"]);
    expect(lines("thence S 45 W 100 feet; thence N 7.5° W 80 feet; thence S 9° 45' W 12 feet")).toEqual(["S 45° 00′ W 100.00", "N 7° 30′ W 80.00", "S 9° 45′ W 12.00"]);
    expect(lines("thence due North 100 feet; thence East, a distance of 50 feet; thence southerly 100 feet; thence West 50 feet")).toEqual(["Due north 100.00", "Due east 50.00", "Due south 100.00", "Due west 50.00"]);
  });
  it("reads the old measures", () => {
    expect(lines("thence N 10° E 12 rods; thence N 80° W 3 chains 25 links; thence S 1° E 40 poles")).toEqual(["N 10° 00′ E 198.00", "N 80° 00′ W 214.50", "S 1° 00′ E 660.00"]);
    // A vara is 33 1/3 inches in Texas, so 36 of them are 100 feet.
    expect(lines("thence S 30° E 36 varas")).toEqual(["S 30° 00′ E 100.00"]);
    expect(lines("thence N 5° E 12½ rods; thence N 6° E 12 1/2 rods; thence N 7° E 1,250.5 feet; thence N 8° E 40 feet 6 inches")).toEqual(["N 5° 00′ E 206.25", "N 6° 00′ E 206.25", "N 7° 00′ E 1,250.50", "N 8° 00′ E 40.50"]);
  });
  it("takes a curve by its chord", () => {
    expect(lines("thence along a curve to the right having a radius of 50.00 feet, an arc length of 78.54 feet, a chord bearing of N 45° E and a chord distance of 70.71 feet; thence S 10° E 20 feet")).toEqual(["N 45° 00′ E 70.71", "S 10° 00′ E 20.00"]);
    expect(lines("thence with a curve to the left, radius 50 feet, the chord of which is 70.71 feet and bears N 45° E, an arc distance of 78.54 feet")).toEqual(["N 45° 00′ E 70.71"]);
  });
  it("tells the way there from the boundary", () => {
    const r = read("Commencing at the southwest corner of Section 5; thence North 500 feet to the point of beginning; thence North 100 feet; thence East 100 feet; thence South 100 feet; thence West 100 feet to the point of beginning.");
    expect(r.ties.map((c) => c.feet)).toEqual([500]);
    expect(r.calls).toHaveLength(4);
    expect(closure(r.calls).closes).toBe(true);
  });
  it("marks what it couldn't read, and an end that gives no line", () => {
    const r = read("Beginning at an oak; thence N 10° E to a stone wall; thence N 80° E 100 feet; thence S 5° W 90 feet; thence to the point of beginning.");
    expect(r.unread).toHaveLength(1);
    expect(r.openEnd).toBe(true);
    expect(read("thence N 10° E 5 feet; thence S 80° E 9 feet; thence S 3° W 8 feet to the place of beginning").openEnd).toBe(false);
    expect(read("").calls).toEqual([]);
    expect(read("Lot 7 in Block 3 of Orchard Heights, 60 feet by 120 feet").calls).toEqual([]);
  });
  it("marks a line that follows a creek", () => {
    const text = "Beginning at a pin; thence N 10° E 90 feet; thence northwesterly along the creek, 300 feet more or less, to a stone; thence S 5° W 80 feet to the point of beginning.";
    expect(read(text).unread.map((u) => text.slice(...u))).toEqual(["thence northwesterly along the creek, 300 feet more or less, to a stone"]);
  });
  it("points at the words it read", () => {
    const text = "Beginning at a pin; thence North 14° 20' East, 236.00 feet to a pin";
    const [c] = read(text).calls;
    expect(text.slice(...c!.bearing)).toBe("North 14° 20' East");
    expect(text.slice(...c!.distance)).toBe("236.00 feet");
  });
});

const SQUARE = [0, 90, 180, 270].map((azimuth) => ({ azimuth, feet: 208.71 }));

describe("walking the boundary", () => {
  it("closes a square acre", () => {
    const c = closure(SQUARE);
    expect(c.closes).toBe(true);
    expect(c.acres).toBeCloseTo(1, 3);
    expect(corners(SQUARE)).toHaveLength(5);
    expect(suspects(SQUARE)).toEqual([]);
  });
  it("says how far it misses, and which lines would explain it", () => {
    const long = SQUARE.map((c, i) => (i === 1 ? { ...c, feet: 218.71 } : c));
    const c = closure(long);
    expect(c.closes).toBe(false);
    expect(c.miss).toBeCloseTo(10, 6);
    expect(sayBearing(c.home.azimuth)).toBe("Due west");
    // The second line is ten feet too long, or the fourth ten feet too short.
    expect(suspects(long).map((s) => [s.line, Math.round(s.feet! * 100) / 100])).toEqual([
      [1, 208.71],
      [3, 218.71],
    ]);
  });
  it("finds a line that runs the wrong way", () => {
    const lot = read("thence N 14° 20' E 236 feet; thence S 82° 05' E 128.50 feet; thence S 9° 45' W 240 feet").calls;
    const home = closure(lot).home;
    const whole = [...lot, home];
    expect(closure(whole).closes).toBe(true);
    const wrong = whole.map((c, i) => (i === 1 ? { ...c, azimuth: 82 + 5 / 60 } : c));
    const [s] = suspects(wrong);
    expect(s!.line).toBe(1);
    expect(sayBearing(s!.azimuth!)).toBe("S 82° 05′ E");
  });
});

describe("the sample lot", () => {
  it("closes, and its own deed reads back the same", () => {
    const text = deed(AS_DEEDED);
    const r = read(text);
    expect(r.unread).toEqual([]);
    expect(r.calls.map((c) => [sayBearing(c.azimuth), c.feet])).toEqual(LOT.map((l) => [sayBearing(l.azimuth), l.feet]));
    const c = closure(r.calls);
    expect(c.closes).toBe(true);
    expect(c.miss).toBeLessThan(0.01);
    expect(ACRES.toFixed(2)).toBe("1.11");
  });
});
