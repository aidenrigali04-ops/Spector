import { expect, it } from "vitest";
import { isProductionDeployment } from "./checks-server";
import { isOut, leftOfDay, releaseAt } from "./release";

const LIVE = { NODE_ENV: "production", VERCEL_ENV: "production" };
/** Half past eleven at night in New York, and already the 5th in London. */
const LATE = new Date("2027-01-05T04:30:00Z");

it("goes by New York's day on the live site, and shows only what's out", () => {
  expect(releaseAt(LATE, LIVE)).toEqual({ day: "2027-01-04", early: false });
  expect(releaseAt(new Date("2027-01-05T05:00:00Z"), LIVE).day).toBe("2027-01-05");
});

it("knows how long is left of New York's day, winter and summer", () => {
  expect(leftOfDay(LATE)).toBe(30 * 60);
  expect(leftOfDay(new Date("2027-01-05T05:00:00Z"))).toBe(86_400);
  expect(leftOfDay(new Date("2027-07-01T03:59:59Z"))).toBe(1);
});

it("shows everything on this computer and on a preview, so it can be read first", () => {
  for (const env of [{}, { NODE_ENV: "development" }, { NODE_ENV: "production", VERCEL_ENV: "preview" }]) expect(releaseAt(LATE, env).early).toBe(true);
});

it("shows the site as it will be on a chosen day, except on the live site", () => {
  const SPECTOR_RELEASE_DAY = "2027-03-01";
  expect(releaseAt(LATE, { SPECTOR_RELEASE_DAY })).toEqual({ day: "2027-03-01", early: false });
  expect(releaseAt(LATE, { ...LIVE, SPECTOR_RELEASE_DAY })).toEqual({ day: "2027-01-04", early: false });
  expect(releaseAt(LATE, { SPECTOR_RELEASE_DAY: "soon" }).early).toBe(true);
});

it("knows the live site as the rest of the app does", () => {
  for (const NODE_ENV of ["production", "development"])
    for (const VERCEL_ENV of ["production", "preview", undefined])
      for (const SPECTOR_ENV of ["production", "preview", undefined]) expect(releaseAt(LATE, { NODE_ENV, VERCEL_ENV, SPECTOR_ENV }).early).toBe(!isProductionDeployment({ NODE_ENV, VERCEL_ENV, SPECTOR_ENV }));
});

it("is out from its day on, and never without one", () => {
  const r = { day: "2027-01-04", early: false };
  expect([isOut("2027-01-04", r), isOut("2027-01-05", r), isOut(undefined, r)]).toEqual([true, false, false]);
  expect(isOut(undefined, { ...r, early: true })).toBe(true);
});
