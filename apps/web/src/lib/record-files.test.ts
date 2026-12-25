import { RECORD_MAX_BYTES as DB_MAX, RECORD_TYPES } from "@spector/db";
import { describe, expect, it } from "vitest";
import { isShownAsTaken, RECORD_ACCEPT, RECORD_FILE_TYPES, RECORD_MAX_BYTES, recordFileName, recordKind, recordTypeOf, WORD_FILE } from "./record-files";

const bytes = (...b: (number | string)[]) => new Uint8Array(b.flatMap((x) => (typeof x === "number" ? [x] : [...x].map((c) => c.charCodeAt(0)))));
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0);
const OLE = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1);

describe("what kinds of files can be records", () => {
  it("are the ones the database takes", () => {
    expect(RECORD_FILE_TYPES).toEqual([...RECORD_TYPES]);
    expect(RECORD_MAX_BYTES).toBe(DB_MAX);
    expect(RECORD_FILE_TYPES.map(recordKind)).toEqual(["PDF", "Word file", "Photo", "Photo", "Scan"]);
    const shown = (over: { pageCount?: number | null; removedAt?: string } = {}) =>
      RECORD_FILE_TYPES.filter((type) => isShownAsTaken({ type, pageCount: 1, removedAt: null, ...over }));
    expect(shown()).toEqual(["image/jpeg", "image/png"]);
    // A long picture's pages are cut from it, and a removed one's original isn't handed out.
    expect(shown({ pageCount: 5 })).toEqual([]);
    expect(shown({ pageCount: null })).toEqual([]);
    expect(shown({ removedAt: "2026-12-25T10:00:00.000Z" })).toEqual([]);
    expect(RECORD_ACCEPT).toContain("image/jpeg");
    // A phone sends a HEIC photo as a JPEG only when it isn't asked for HEIC too.
    expect(RECORD_ACCEPT).not.toMatch(/hei|image\/\*/);
  });

  it.each([
    ["ER visit.pdf", bytes("%PDF-1.7"), "application/pdf"],
    // Some scanners write a line before it.
    ["scan", bytes("junk\r\n%PDF-1.4"), "application/pdf"],
    ["Lease.docx", ZIP, WORD_FILE],
    ["LEASE.DOCX", ZIP, WORD_FILE],
    ["IMG_2041.jpeg", bytes(0xff, 0xd8, 0xff, 0xe1), "image/jpeg"],
    ["fence.png", bytes(0x89, "PNG\r\n", 0x1a, "\n"), "image/png"],
    ["fax.tif", bytes("II", 0x2a, 0), "image/tiff"],
    ["fax.tiff", bytes("MM", 0, 0x2a), "image/tiff"],
    // Whatever the name says.
    ["photo.pdf", bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg"],
    ["photo.jpg", bytes(0xff, 0xd8, 0xff, 0xe1, "made from a file that began %PDF-1.7"), "image/jpeg"],
    ["damaged.pdf", bytes("not one"), "application/pdf"],
  ])("knows %s by how it begins", (name, start, type) => {
    expect(recordTypeOf(name, start)).toEqual({ type });
  });

  it.each([
    ["Lease.docx", OLE, "This Word file has a password. Remove it in Word, then add the file again."],
    ["Lease.doc", OLE, "This is an older kind of Word file. Open it in Word and save it as .docx, then add that."],
    ["Lease.docm", ZIP, "Open this file in Word and save it as a Word document (.docx), then add that."],
    ["IMG_2041.HEIC", bytes(0, 0, 0, 0x18, "ftypheic"), "This photo is in Apple's HEIC format. Save it as a JPEG, then add that."],
    ["records.zip", ZIP, "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Unzip this file, then add what's in it."],
    // A zip with PDFs in it as they are, and one that was named after what's in it.
    ["records.zip", bytes(...ZIP, "report.pdf%PDF-1.7"), "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Unzip this file, then add what's in it."],
    ["records.pdf", bytes(...ZIP, "report.pdf%PDF-1.7"), "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Unzip this file, then add what's in it."],
    ["bills.xlsx", ZIP, "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Save this file as a PDF, then add that."],
    ["mail.msg", OLE, "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Save this file as a PDF, then add that."],
    ["clip.mp4", bytes(0, 0, 0, 0x18, "ftypisom"), "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Save this file as a PDF, then add that."],
    ["notes.docx", bytes("plain words"), "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Save this file as a PDF, then add that."],
    ["notes", bytes(), "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added. Save this file as a PDF, then add that."],
  ])("says what to do with %s", (name, start, message) => {
    expect(recordTypeOf(name, start)).toEqual({ message });
  });
});

describe("the name a record is saved under", () => {
  it("is its own, with an ending that opens it", () => {
    expect(recordFileName("Lease.docx", WORD_FILE)).toBe("Lease.docx");
    expect(recordFileName("IMG_2041.JPEG", "image/jpeg")).toBe("IMG_2041.JPEG");
    expect(recordFileName("ER visit 3.3.2026", "application/pdf")).toBe("ER visit 3.3.2026.pdf");
    expect(recordFileName("photo.pdf", "image/jpeg")).toBe("photo.pdf.jpg");
    expect(recordFileName("Smith & Jones #2", "image/tiff")).toBe("Smith & Jones #2.tif");
  });
});
