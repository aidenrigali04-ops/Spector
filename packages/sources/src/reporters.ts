import { CAP_REPORTER_SLUGS } from "./cap-reporters";

// CAP names a reporter by its abbreviation with periods, apostrophes, brackets and ampersands dropped
// and spaces turned into hyphens ("S. Ct." -> "s-ct", "F.3d" -> "f3d", "F. Supp. 2d" -> "f-supp-2d").
// Two reporters deviate; they are mapped explicitly.
const SPECIAL: Record<string, string> = {
  "ct-cl": "us-ct-cl",
  "mass-app-div": "mass-app-div-annual",
};

function candidates(reporter: string): string[] {
  const base = reporter
    .toLowerCase()
    .replace(/[.'’()&]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join("-");
  if (!base) return [];
  // Writers are inconsistent about the space before a series marker ("F. 3d", "F. Supp.2d").
  const joined = base.replace(/-(\d+(?:d|th))$/, "$1");
  const spaced = base.replace(/([a-z])(\d+(?:d|th))$/, "$1-$2");
  return [...new Set([base, joined, spaced].map((s) => SPECIAL[s] ?? s))];
}

/** Maps a reporter abbreviation ("U.S.", "F.3d") to its static.case.law slug, or null if CAP has none. */
export function capReporterSlug(reporter: string): string | null {
  return candidates(reporter).find((slug) => CAP_REPORTER_SLUGS.has(slug)) ?? null;
}

/** True when CAP publishes this reporter and the volume looks like a plain volume number. */
export function reporterIsInCap(reporter: string, volume: string): boolean {
  return capReporterSlug(reporter) !== null && /^\d+$/.test(volume.trim());
}
