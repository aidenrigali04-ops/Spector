import { expect, it } from "vitest";
import { trialDaysLeft } from "./trial";

it("counts a trial's days down from seven, and stops", () => {
  const began = "2026-12-23T15:00:00Z";
  const at = (iso: string) => trialDaysLeft(began, new Date(iso));
  expect(at("2026-12-23T15:00:00Z")).toBe(7);
  expect(at("2026-12-23T14:59:00Z")).toBe(7);
  expect(at("2026-12-24T15:00:01Z")).toBe(6);
  expect(at("2026-12-30T14:59:59Z")).toBe(1);
  expect(at("2026-12-30T15:00:00Z")).toBeNull();
  expect(trialDaysLeft(null, new Date())).toBeNull();
  // How Postgres writes a timestamp.
  expect(trialDaysLeft("2026-12-23 15:00:00.123456+00", new Date("2026-12-24T16:00:00Z"))).toBe(6);
});
