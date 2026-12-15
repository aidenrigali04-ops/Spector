import { zoneCity, zoneLabel } from "@spector/core";

/** Zones offered besides the firm's and the event's own: the US's, and the few a US firm's matters reach most. */
export const ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "Europe/London",
  "Europe/Paris",
  "Asia/Tokyo",
  "UTC",
];

/** A zone picker's options, the given zones first: "Chicago (CST)", or the label alone when it's the city. */
export function zoneOptions(day: string, first: string[]): { value: string; label: string }[] {
  return [...new Set([...first, ...ZONES])].map((z) => {
    const label = zoneLabel(day, z);
    return { value: z, label: zoneCity(z) === label ? label : `${zoneCity(z)} (${label})` };
  });
}
