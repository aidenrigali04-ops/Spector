import "server-only";
import rows from "./books-data.json";
import { shelve } from "./books";
import { judge, placeToOpen, type Finding, type PrintedCase, type VolumeList } from "./judge";
import { readBrief } from "./read";

/*
 * What the page shows before anyone types: a citation and a passage, checked here on the server by the same code the
 * visitor's browser runs. Varghese, Zicherman and Miller are three of the citations a chatbot made up in Mata v.
 * Avianca, Inc., 678 F. Supp. 3d 443 (S.D.N.Y. 2023); the court's order says what each page really prints. The other
 * three are real, one with its year off by one. The sentences around them were written for this page.
 */
export const MATA_ORDER = "https://www.nhd.uscourts.gov/sites/default/files/pdf/Mata-v-Avianca-sanctions-order.PDF";
export const SAMPLE_CITE = "Varghese v. China S. Airlines Co., 925 F.3d 1339 (11th Cir. 2019)";

export const SAMPLE_BRIEF = `The claim is timely. The Convention’s two-year limit is tolled while a carrier is in bankruptcy. Varghese v. China S. Airlines Co., 925 F.3d 1339, 1343 (11th Cir. 2019); Zicherman v. Korean Air Lines Co., 516 F.3d 1237, 1254 (11th Cir. 2008). A passenger may rely on the longer state limit instead. Miller v. United Airlines, Inc., 174 F.3d 366, 371 (2d Cir. 1999).

For an injury on an international flight, the Convention is the only way to recover. El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng, 525 U.S. 155, 161 (1999). Whether there was an accident turns on what a traveler would expect. Moore v. British Airways PLC, 32 F.4th 110 (1st Cir. 2022). And before a court sends a case abroad, it weighs the private and the public interests. In re Air Crash Disaster Near New Orleans, La., 821 F.2d 1147, 1165 (5th Cir. 1986).`;

const printed = (first: number, last: number, name: string, court: string, year: number, full = ""): PrintedCase => ({ first, last, name, full, court, year, also: [] });
/** The entries of Harvard's lists these citations land on, as read on 2026-12-23. */
const LISTS: Record<string, VolumeList> = {
  "f3d/925": { complete: true, cases: [printed(1291, 1349, "J.D. v. Azar", "D.C. Cir.", 2019)] },
  "f3d/516": { complete: true, cases: [printed(1235, 1266, "Miccosukee Tribe of Indians v. United States", "11th Cir.", 2008)] },
  "f3d/174": { complete: true, cases: [printed(352, 368, "Greenleaf v. Garlock, Inc.", "3d Cir.", 1999)] },
  "us/525": { complete: true, cases: [printed(155, 181, "El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng", "U.S.", 1999)] },
  "f2d/821": { complete: true, cases: [printed(1147, 1186, "Trivelloni-Lorenzi v. Pan American World Airways, Inc.", "5th Cir.", 1987, "In re AIR CRASH DISASTER NEAR NEW ORLEANS, LOUISIANA ON JULY 9, 1982")] },
};

const shelves = shelve(rows as (string | number)[][]);

export function sampleFindings(text: string): Finding[] {
  return readBrief(text, shelves).map((cite) => {
    const place = placeToOpen(cite);
    return judge(cite, place ? LISTS[`${place.book.slug}/${place.volume}`] : undefined, new Date("2026-12-23T00:00:00Z"));
  });
}
