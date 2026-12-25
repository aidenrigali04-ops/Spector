import { describe, expect, it } from "vitest";
import { bindingOf, oneRow, placeOf, plan, POOL, REACH, rowFor, standingAt } from "./wall-run";

const f3d = oneRow(rowFor("F.3d", 999, 925, 0));

describe("the wall", () => {
  it("stands a set's volumes in order, and nothing past its ends", () => {
    expect(standingAt(0, f3d)).toEqual({ abbr: "F.3d", binding: "reporter", volume: 925, year: 2019 });
    expect(standingAt(-3, f3d)?.volume).toBe(922);
    expect(standingAt(74, f3d)?.volume).toBe(999);
    expect(standingAt(75, f3d)).toBeNull();
    expect(standingAt(-925, f3d)).toBeNull();
  });

  it("just turns to a volume nearby", () => {
    const trip = plan({ wall: f3d, at: 0 }, "F.3d", 999, 930);
    expect(trip).toMatchObject({ to: 5, gap: null });
    expect(standingAt(5, trip.wall)?.volume).toBe(930);
  });

  it("brings another set round, keeping what's in view until it's out of it", () => {
    const trip = plan({ wall: f3d, at: 0 }, "U.S.", 0, 525);
    expect(standingAt(trip.to, trip.wall)).toMatchObject({ abbr: "U.S.", volume: 525, binding: "court" });
    for (let i = -REACH; i <= REACH; i++) {
      expect(standingAt(i, trip.wall), `at the start, place ${i}`).toEqual(standingAt(i, f3d));
      expect(standingAt(trip.to + i, trip.wall)?.abbr, `at the end, place ${i}`).toBe("U.S.");
    }
    expect(standingAt(trip.wall.seam, trip.wall)).toBeNull();
  });

  it("turns back for an earlier volume, and shows a set's first book with nothing before it", () => {
    const trip = plan({ wall: f3d, at: 0 }, "F.3d", 999, 2);
    expect(trip.to).toBeLessThan(0);
    expect(standingAt(trip.to, trip.wall)?.volume).toBe(2);
    expect(standingAt(trip.to - 1, trip.wall)?.volume).toBe(1);
    expect(standingAt(trip.to - 2, trip.wall)).toBeNull();
    for (let i = -REACH; i <= REACH; i++) expect(standingAt(i, trip.wall)).toEqual(standingAt(i, f3d));
  });

  it("stops past the last volume for one that was never printed", () => {
    const trip = plan({ wall: f3d, at: 0 }, "F.3d", 999, 1025);
    expect(trip.gap).toBe(trip.to);
    expect(standingAt(trip.to, trip.wall)).toBeNull();
    expect(standingAt(trip.to - 3, trip.wall)?.volume).toBe(999);
    // From there, back to a real one.
    expect(standingAt(plan({ wall: trip.wall, at: trip.to }, "F.3d", 999, 990).to, trip.wall)?.volume).toBe(990);
  });

  it("goes from trip to trip without a jump in what's in view", () => {
    let now = { wall: f3d, at: 0 };
    for (const [abbr, last, volume] of [["U.S.", 0, 525], ["U.S.", 0, 5], ["F. Supp. 2d", 999, 905], ["F.3d", 999, 1025], ["F.3d", 999, 1], ["Mass.", 0, 300], ["F.3d", 999, 925]] as const) {
      const trip = plan(now, abbr, last, volume);
      for (let i = -REACH; i <= REACH; i++) expect(standingAt(now.at + i, trip.wall), `${abbr} ${volume}, place ${i}`).toEqual(standingAt(now.at + i, now.wall));
      now = { wall: trip.wall, at: trip.to };
      expect(standingAt(now.at, now.wall)?.volume ?? "gap").toBe(volume > 999 ? "gap" : volume);
    }
  });

  it("keeps each book of the pool at one place while it's in sight", () => {
    for (let book = 0; book < POOL; book++) {
      const start = placeOf(book, 0);
      for (let at = 0; at < 12; at += 0.25) {
        const place = placeOf(book, at);
        if (Math.abs(start - at) <= REACH) expect(place).toBe(start);
        expect(Math.abs(place - at)).toBeLessThanOrEqual(POOL / 2 + 1);
      }
    }
    expect(new Set(Array.from({ length: POOL }, (_, book) => placeOf(book, 7.4))).size).toBe(POOL);
  });

  it("binds each family its own way", () => {
    expect(["F.3d", "F. App'x", "F. Supp. 2d", "U.S.", "S. Ct.", "L. Ed. 2d", "A.2d", "So. 3d", "P.", "N.Y.3d", "Pa.", "Alaska", "Cal. App. 4th"].map(bindingOf)).toEqual([
      "reporter", "reporter", "supplement", "court", "court", "court", "region", "region", "region", "state", "state", "state", "state",
    ]);
  });
});
