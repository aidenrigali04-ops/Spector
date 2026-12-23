import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { leftOutNotice, slimWordFile } from "./word-file";

describe("a Word file as Upload sends it", () => {
  it("keeps the text parts and leaves the pictures behind", () => {
    const file = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8("<w:document/>"),
      "word/_rels/document.xml.rels": strToU8("<Relationships/>"),
      "word/media/image1.png": new Uint8Array(50_000).fill(7),
      "word/embeddings/sheet.xlsx": new Uint8Array(10_000).fill(3),
    });
    const slim = slimWordFile(file)!;
    expect(Object.keys(unzipSync(slim)).sort()).toEqual(["[Content_Types].xml", "word/_rels/document.xml.rels", "word/document.xml"]);
    expect(slim.byteLength).toBeLessThan(file.byteLength);
  });

  it("is null for what isn't a Word file", () => {
    expect(slimWordFile(strToU8("plain text"))).toBeNull();
    expect(slimWordFile(zipSync({ "notes.txt": strToU8("hi") }))).toBeNull();
  });

  it("says what the upload left out", () => {
    expect(leftOutNotice([])).toBe("Opened as a new document.");
    expect(leftOutNotice(["images", "comments"])).toBe("Opened as a new document. Its images and comments weren't brought in.");
    expect(leftOutNotice(["changes", "images", "equations", "comments"])).toBe(
      "Opened as a new document. Its images, equations and comments weren't brought in. Its tracked changes weren't applied: the text reads as it did before them.",
    );
  });
});
