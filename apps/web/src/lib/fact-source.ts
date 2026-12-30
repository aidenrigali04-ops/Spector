import { printedMark } from "@spector/core";
import type { FactSource, PageReadingNow } from "@spector/db";
import { SOURCE_CORRECTED_NOTE, SOURCE_REMOVED_NOTE } from "./fact-sheet-copy";

/** A fact's passage in its matter's records, as the fact sheet shows it. Browser-safe. */
export interface FactRecordSource {
  /** The file's name and page: "Inspection.pdf, p. 2 (printed SMITH 000123)". */
  label: string;
  /** Opens the passage in the Records viewer; null when the reference isn't one of this matter's records. */
  href: string | null;
  /** A person typed in the page's text. */
  typed: boolean;
  /** What a reader should know before they rely on it: the record is gone, or the page has been corrected since. */
  note: string | null;
}

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PLACE = new RegExp(`^/matters/(${ID})/records/(${ID})\\?p=(\\d{1,4})&s=\\d+-\\d+&r=(\\d+)#passage$`);

export interface RecordPlace {
  fileId: string;
  pageNo: number;
  revision: number;
}

/** Where a fact's passage is, from its reference; null for any other source, and for one on another matter. */
export function recordPlace(source: FactSource | null, matterId: string): RecordPlace | null {
  const m = source?.kind === "record" ? PLACE.exec(source.ref) : null;
  return m && m[1] === matterId ? { fileId: m[2]!, pageNo: Number(m[3]), revision: Number(m[4]) } : null;
}

/** "Inspection.pdf, p. 2", as a version of a fact names its passage; the title alone for any other source. */
export function sourceName(source: FactSource, matterId: string): string {
  const place = recordPlace(source, matterId);
  return place ? `${source.title}, p. ${place.pageNo}` : source.title;
}

/** `page`: how the page reads now; null when the record is gone; undefined when that isn't known, which says nothing. */
export function factRecordSource(source: FactSource, matterId: string, page: PageReadingNow | null | undefined): FactRecordSource {
  const place = recordPlace(source, matterId);
  if (!place) return { label: source.title, href: null, typed: false, note: null };
  return {
    label: `${sourceName(source, matterId)}${printedMark(place.pageNo, page?.printedPage)}`,
    href: source.ref,
    typed: page?.quality === "typed",
    note: page === null ? SOURCE_REMOVED_NOTE : page && page.revision !== place.revision ? SOURCE_CORRECTED_NOTE : null,
  };
}
