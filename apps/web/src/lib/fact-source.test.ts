import type { FactSource, PageReadingNow } from "@spector/db";
import { describe, expect, it } from "vitest";
import { SOURCE_CORRECTED_NOTE, SOURCE_REMOVED_NOTE } from "./fact-sheet-copy";
import { factRecordSource, recordPlace, sourceName } from "./fact-source";

const MATTER = "5eed0000-0000-4000-8000-00000000a001";
const FILE = "5eed0000-0000-4000-8000-00000000b001";
const ref = `/matters/${MATTER}/records/${FILE}?p=2&s=10-40&r=3#passage`;
const linked: FactSource = { kind: "record", ref, title: "Deed.pdf" };
const page = (over: Partial<PageReadingNow> = {}): PageReadingNow => ({ fileId: FILE, pageNo: 2, quality: "ok", revision: 3, printedPage: null, comparisons: [], ...over });

describe("a fact's passage", () => {
  it("is read from its reference, only a record's and only on this matter", () => {
    expect(recordPlace(linked, MATTER)).toEqual({ fileId: FILE, pageNo: 2, revision: 3 });
    for (const other of [
      null,
      { ...linked, kind: "chat" as const },
      { ...linked, ref: ref.replace(MATTER, FILE) },
      { ...linked, ref: `https://example.com${ref}` },
      { ...linked, ref: `${ref}x` },
      { ...linked, ref: "javascript:alert(1)" },
    ])
      expect(recordPlace(other, MATTER)).toBeNull();
    expect(factRecordSource({ ...linked, ref: "javascript:alert(1)" }, MATTER, page())).toEqual({ label: "Deed.pdf", href: null, typed: false, note: null });
  });

  it("names the file, its page and the number printed on it", () => {
    expect(sourceName(linked, MATTER)).toBe("Deed.pdf, p. 2");
    expect(sourceName({ kind: "chat", ref: "/chats/x", title: "A chat" }, MATTER)).toBe("A chat");
    expect(factRecordSource(linked, MATTER, page({ printedPage: "SMITH 000123", quality: "typed" }))).toEqual({
      label: "Deed.pdf, p. 2 (printed SMITH 000123)",
      href: ref,
      typed: true,
      note: null,
    });
  });

  it("says when the record is gone or the page was corrected, and nothing when that isn't known", () => {
    expect(factRecordSource(linked, MATTER, null).note).toBe(SOURCE_REMOVED_NOTE);
    expect(factRecordSource(linked, MATTER, page({ revision: 4 })).note).toBe(SOURCE_CORRECTED_NOTE);
    expect(factRecordSource(linked, MATTER, undefined)).toMatchObject({ label: "Deed.pdf, p. 2", href: ref, note: null });
  });
});
