import { describe, expect, it } from "vitest";
import { parseXml, XmlError } from "./xml";

describe("parseXml", () => {
  it("reads attributes in either quotes, with spaces around the equals sign, and skips what isn't one", () => {
    const el = parseXml(`<w:p w:val="1" x='a &amp; b' stray c = "3" d=4 e="5"/>`);
    expect(el.attrs).toEqual({ "w:val": "1", x: "a & b", c: "3", e: "5" });
  });

  it("reads a tag that is one long word in time that grows with its length, not its square", () => {
    const started = performance.now();
    expect(parseXml(`<a b${"x".repeat(400_000)}/>`).attrs).toEqual({});
    expect(parseXml(`<a ${"b ".repeat(200_000)}c="1"/>`).attrs).toEqual({ c: "1" });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("refuses a document type", () => {
    expect(() => parseXml(`<!DOCTYPE a [<!ENTITY b "c">]><a/>`)).toThrow(XmlError);
  });
});
