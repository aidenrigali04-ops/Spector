import { describe, expect, it } from "vitest";
import { zip } from "../templates/word";
import { readWord } from "./word";

const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (...all: [kind: string, target: string][]) => `<?xml version="1.0"?><Relationships>${all.map(([kind, target], i) => `<Relationship Id="rId${i}" Type="${RELS}/${kind}" Target="${target}"/>`).join("")}</Relationships>`;
const document = (body: string) => `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`;
const p = (...runs: string[]) => `<w:p>${runs.join("")}</w:p>`;
const r = (text: string) => `<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const read = (files: Record<string, string>) => readWord(zip(files));

describe("readWord", () => {
  it("reads the paragraphs, across the runs Word cuts them into", async () => {
    const body = p(r("See "), r("Roe v. W"), r("ade, 410 U.S."), "<w:r><w:tab/><w:t>113 (1973).</w:t></w:r>") + p(r("A &amp; B &#8217;s &quot;point&quot;"), "<w:r><w:br/><w:t>next</w:t></w:r>", "<w:r><w:t>non</w:t><w:noBreakHyphen/><w:t>party</w:t></w:r>");
    expect(await read({ "word/document.xml": document(body) })).toBe("See Roe v. Wade, 410 U.S.\t113 (1973).\n\nA & B ’s \"point\"\nnextnon-party");
  });

  it("leaves out deletions, moves, second copies and field codes, and tab stops that aren't tabs", async () => {
    const body = p(
      '<w:pPr><w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs></w:pPr>',
      r("kept"),
      '<w:del w:id="1"><w:r><w:delText>gone</w:delText></w:r></w:del>',
      '<w:moveFrom w:id="2"><w:r><w:t>moved</w:t></w:r></w:moveFrom>',
      '<w:r><w:instrText> TA \\l "Roe v. Wade, 410 U.S. 113" </w:instrText></w:r>',
      "<w:r><mc:AlternateContent><mc:Choice><w:t> once</w:t></mc:Choice><mc:Fallback><w:t> twice</w:t></mc:Fallback></mc:AlternateContent></w:r>",
    );
    expect(await read({ "word/document.xml": document(body) })).toBe("kept once");
  });

  it("puts a footnote after the paragraph that points to it", async () => {
    const files = {
      "_rels/.rels": rels(["officeDocument", "/word/document2.xml"]),
      "word/document2.xml": document(p(r("The limit is tolled."), '<w:r><w:footnoteReference w:id="2"/></w:r>', r(" It is.")) + p(r("Next."))),
      "word/_rels/document2.xml.rels": rels(["styles", "styles.xml"], ["footnotes", "footnotes2.xml"]),
      "word/footnotes2.xml": `<w:footnotes><w:footnote w:type="separator" w:id="-1"><w:p/></w:footnote><w:footnote w:id="2">${p("<w:r><w:footnoteRef/></w:r>", r(" See Roe v. Wade, 410 U.S. 113 (1973)."))}</w:footnote></w:footnotes>`,
    };
    expect(await read(files)).toBe("The limit is tolled. It is.\n\nSee Roe v. Wade, 410 U.S. 113 (1973).\n\nNext.");
  });

  it("refuses anything else", async () => {
    await expect(read({ "xl/workbook.xml": "<workbook/>" })).rejects.toThrow();
    await expect(readWord(new TextEncoder().encode("%PDF-1.7 not a zip at all, just some text"))).rejects.toThrow();
  });
});
