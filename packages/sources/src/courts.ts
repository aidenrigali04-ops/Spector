import data from "../data/federal-courts.json";

export interface CourtInfo {
  name: string;
  federal: boolean;
  jurisdiction: string;
}

const federalCourts = new Map<string, string>(data.courts.map((c) => [c.id, c.name]));

/**
 * What a CourtListener court id is. Federal means a court in CourtListener's federal jurisdictions (the
 * Supreme Court, the circuits, district and bankruptcy courts and the special federal courts), taken from
 * `data/federal-courts.json` rather than guessed from the id's spelling: state courts such as `ind`, `md` and
 * `neb` end in the same letters as federal district and bankruptcy ids. An id not in that list is reported as
 * not federal, which is the cautious answer.
 */
export function courtInfo(courtId: string): CourtInfo {
  const name = federalCourts.get(courtId);
  if (name !== undefined) return { name, federal: true, jurisdiction: "federal" };
  return { name: courtId, federal: false, jurisdiction: "state or unknown" };
}
