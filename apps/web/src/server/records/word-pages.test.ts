import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { cut, field, level, list, num, numbered, p, PAGE_BREAK, picture, r, table, tracked, TURN, wordFile, type WordParts } from "./word-file";
import { formatNumber } from "./word-numbers";
import { readWordPages } from "./word-pages";

const read = (parts: WordParts | string) => readWordPages(wordFile(typeof parts === "string" ? { body: parts } : parts));
/** The one page's text. */
const text = (parts: WordParts | string) => {
  const pages = read(parts);
  expect(pages).toHaveLength(1);
  return pages[0]!.text;
};
/** The one page's text, and what the file holds besides it. */
const both = (parts: WordParts | string) => {
  const pages = read(parts);
  expect(pages).toHaveLength(1);
  return [pages[0]!.text, pages[0]!.unshown];
};

describe("what a page says", () => {
  it("has each paragraph on a line, with a blank line where Word leaves space", () => {
    expect(
      text({
        styles: '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:pPr><w:spacing w:after="160"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Tight"><w:pPr><w:spacing w:after="0"/></w:pPr></w:style>',
        body: p("Hale &amp; Ortiz LLP", '<w:pStyle w:val="Tight"/>') + p("12 Quarry Road", '<w:pStyle w:val="Tight"/>') + p("") + p("Dear Ms. Bell:") + p("We write about the lease."),
      }),
    ).toBe("Hale & Ortiz LLP\n12 Quarry Road\n\nDear Ms. Bell:\n\nWe write about the lease.");
  });

  it("puts a paragraph's runs together as they stand, tabs and line breaks too", () => {
    expect(text(p(`${r("The ")}${r("Seller", "<w:b/>")}${r(" pays\u00a0$5,000.")}<w:r><w:tab/><w:t>Now</w:t><w:br/><w:t>or</w:t><w:noBreakHyphen/><w:softHyphen/><w:t>later</w:t></w:r>`))).toBe(
      "The Seller pays $5,000.\tNow\nor-later",
    );
  });

  it("writes in capitals what Word prints in capitals", () => {
    const styles = '<w:style w:type="paragraph" w:styleId="Head"><w:rPr><w:caps/></w:rPr></w:style><w:style w:type="character" w:styleId="Loud"><w:rPr><w:caps/></w:rPr></w:style>';
    expect(text({ styles, body: p(`${r("Governing law")} ${r(" (Texas)", '<w:caps w:val="0"/>')}`, '<w:pStyle w:val="Head"/>') })).toBe("GOVERNING LAW (Texas)");
    // All caps on all caps is none, as Word has it.
    expect(text({ styles, body: p(r("Governing law", '<w:rStyle w:val="Loud"/>'), '<w:pStyle w:val="Head"/>') })).toBe("Governing law");
  });

  it("shows what a field shows, never its code", () => {
    expect(text(p(`${r("See ")}${field("REF _Ref1 \\h", "Section 4.2")}${r(".")}`))).toBe("See Section 4.2.");
    expect(text(p('<w:fldSimple w:instr=" DOCPROPERTY Client "><w:r><w:t>Bellhaven Marine</w:t></w:r></w:fldSimple>'))).toBe("Bellhaven Marine");
    // A field inside another's code is part of the code.
    const inner = field("MERGEFIELD State", "TX");
    expect(
      text(p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> IF </w:instrText></w:r>${inner}<w:r><w:instrText> = "TX" "Texas" "Other" </w:instrText><w:tab/></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("Texas")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`)),
    ).toBe("Texas");
    expect(text(p('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>MACROBUTTON NoMacro [Client name]</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'))).toBe("[Client name]");
  });

  it("loses nothing after a field that was never finished", () => {
    expect(text(p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> TOC </w:instrText></w:r>`) + p("The Tenant pays the rent.") + p(field("REF a", "Article II")))).toBe(
      "The Tenant pays the rent.\nArticle II",
    );
  });

  it("shows boxes ticked and empty, whatever the file keeps them in", () => {
    const box = (checked: string) =>
      `<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox>${checked}</w:checkBox></w:ffData></w:fldChar></w:r><w:r><w:instrText> FORMCHECKBOX </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    expect(text(p(`${box("<w:checked/>")}${r(" Yes ")}${box('<w:default w:val="0"/>')}${r(" No")}`))).toBe("☒ Yes ☐ No");
    expect(text(p(`<w:r><w:sym w:font="Wingdings" w:char="F0FE"/></w:r>${r(" Married ")}<w:r><w:sym w:font="Wingdings" w:char="F0A8"/></w:r>${r(" Single")}`))).toBe("☑ Married ☐ Single");
    // The letter "þ" set in Wingdings is a ticked box.
    expect(text(p(`${r("þ", '<w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/>')}${r(" Paid")}`))).toBe("☑ Paid");
    expect(text(p('<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="1"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:t>☒</w:t></w:r></w:sdtContent></w:sdt>'))).toBe("☒");
    const drop = '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:result w:val="1"/><w:listEntry w:val="Texas"/><w:listEntry w:val="Ohio"/></w:ddList></w:ffData></w:fldChar></w:r><w:r><w:instrText> FORMDROPDOWN </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
    expect(text(p(drop))).toBe("Ohio");
  });

  it("keeps the signs lawyers use", () => {
    expect(text(p('<w:r><w:sym w:font="Times New Roman" w:char="00A7"/><w:t xml:space="preserve"> 1983 </w:t><w:sym w:font="Symbol" w:char="F0B3"/><w:t xml:space="preserve"> $75,000</w:t></w:r>'))).toBe("§ 1983 ≥ $75,000");
  });

  it("keeps an emoji, which newer Word writes in an element of its own", () => {
    const emoji = (char: string, font = "Segoe UI Emoji") =>
      `<w:r><mc:AlternateContent><mc:Choice Requires="w16se"><w16se:symEx w16se:font="${font}" w16se:char="${char}"/></mc:Choice><mc:Fallback><w:t>?</w:t></mc:Fallback></mc:AlternateContent></w:r>`;
    expect(text(p(r("Do we have a deal? ") + emoji("1F44D")) + p(emoji("1F44E")))).toBe("Do we have a deal? 👍\n👎");
    expect(text(p(emoji("F0FE", "Wingdings") + r(" Paid")))).toBe("☑ Paid");
    expect(read(p(r("Signed ") + emoji("")))[0]).toMatchObject({ text: "Signed [Symbol]", qualityReason: "Has a symbol Spector doesn't know. Open the original to see it." });
  });

  it("keeps a raised figure apart from the number or word before it", () => {
    const up = (words: string) => r(words, '<w:vertAlign w:val="superscript"/>');
    expect(text(p(r("At 5") + up("1") + r("/2 percent, $500") + up("1") + r(" on 900 m") + up("2") + r(" by May 3") + up("rd")))).toBe("At 5 1/2 percent, $500¹ on 900 m² by May 3rd");
  });

  it("reads a paragraph on from one whose end is hidden, as Word runs a heading into its text", () => {
    const separator = "<w:rPr><w:vanish/><w:specVanish/></w:rPr>";
    expect(
      text({
        numbering: list(1, level(0, "Section 1.0%1")) + num(1, 1),
        body: p("Certain Terms.", `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>${separator}`) + p("  As used here, these terms have these meanings.") + p("Next."),
      }),
    ).toBe("Section 1.01 Certain Terms.  As used here, these terms have these meanings.\nNext.");
    expect(text(p("T", '<w:framePr w:dropCap="drop"/>') + p("his Lease is made today."))).toBe("This Lease is made today.");
  });

  it("doesn't count a paragraph that's hidden whole", () => {
    const own = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
    expect(
      both({
        numbering: list(1, level(0, "%1.")) + num(1, 1),
        body: p("One.", own) + p(r("Ask the client.", "<w:vanish/>"), `${own}<w:rPr><w:vanish/></w:rPr>`) + p("Two.", own),
      }),
    ).toEqual(["1. One.\n2. Two.", "Hidden text before “Two.”: “Ask the client.”"]);
    // One that shows words in a box is counted.
    const boxed = `<w:r><w:pict><v:shape><v:textbox><w:txbxContent>${p("RECEIVED")}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
    expect(text({ numbering: list(1, level(0, "%1.")) + num(1, 1), body: p(boxed, `${own}<w:rPr><w:vanish/></w:rPr>`) + p("Two.", own) })).toBe("1. 2. Two.\nRECEIVED");
  });

  it("puts a text box after its paragraph, once, though the file has it twice", () => {
    const box = `<w:txbxContent>${p("RECEIVED")}${p("Mar 3, 2026")}</w:txbxContent>`;
    expect(
      text(
        p(
          `${r("Exhibit A")}<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx>${box}</wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox>${box}</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>${r(" to the Lease")}`,
        ) + p("Next."),
      ),
    ).toBe("Exhibit A to the Lease\nRECEIVED\nMar 3, 2026\nNext.");
  });
});

describe("the numbers Word prints", () => {
  const legal = list(
    1,
    level(0, "ARTICLE %1", "upperRoman") + level(1, "Section %1.%2", "decimalZero", "<w:isLgl/>") + level(2, "(%3)", "lowerLetter") + level(3, "(%4)", "lowerRoman"),
  );

  it("counts each level under the one above", () => {
    expect(
      text({
        numbering: legal + num(1, 1),
        body: [
          numbered("Definitions", 1, 0),
          numbered("Terms.", 1, 1),
          numbered("first", 1, 2),
          numbered("inside", 1, 3),
          numbered("second", 1, 2),
          numbered("Use.", 1, 1),
          numbered("again", 1, 2),
          numbered("Rent", 1, 0),
          numbered("When due.", 1, 1),
        ].join(""),
      }).split("\n"),
    ).toEqual(["ARTICLE I Definitions", "Section 1.01 Terms.", "(a) first", "(i) inside", "(b) second", "Section 1.02 Use.", "(a) again", "ARTICLE II Rent", "Section 2.01 When due."]);
  });

  it("keeps a number's zeros, or its silence, where the other levels' are written 1, 2, 3", () => {
    const zeros = '<mc:AlternateContent><mc:Choice Requires="w14"><w:numFmt w:val="custom" w:format="001, 002, 003, ..."/></mc:Choice><mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>';
    const levels = level(0, "Part %1", "upperLetter") + `<w:lvl w:ilvl="1"><w:start w:val="1"/>${zeros}<w:isLgl/><w:lvlText w:val="%1.%2"/></w:lvl>` + level(2, "%1.%2%3:", "none", "<w:isLgl/>");
    expect(text({ numbering: list(1, levels) + num(1, 1), body: numbered("Rent", 1, 0) + numbered("Due.", 1, 1) + numbered("Late.", 1, 2) })).toBe("Part A Rent\n1.001 Due.\n1.001: Late.");
  });

  it("goes on across lists that share a definition, unless one starts again", () => {
    const again = '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>';
    const at5 = '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride>';
    expect(
      text({
        numbering: list(1, level(0, "%1.")) + num(1, 1) + num(2, 1) + num(3, 1, again) + num(4, 1, at5),
        body: [numbered("a", 1), numbered("b", 1), numbered("c", 2), numbered("d", 3), numbered("e", 3), numbered("f", 4)].join(""),
      }).split("\n"),
    ).toEqual(["1. a", "2. b", "3. c", "1. d", "2. e", "5. f"]);
  });

  it("starts a level again only after the level the file names", () => {
    const levels = level(0, "%1.") + level(1, "%2)", "decimal", '<w:lvlRestart w:val="0"/>');
    expect(
      text({ numbering: list(1, levels) + num(1, 1), body: [numbered("a", 1), numbered("x", 1, 1), numbered("b", 1), numbered("y", 1, 1)].join("") }).split("\n"),
    ).toEqual(["1. a", "1) x", "2. b", "2) y"]);
  });

  it("numbers by style: the level that is the style's, through the styles it's based on", () => {
    expect(
      text({
        styles: [
          '<w:style w:type="paragraph" w:styleId="H1"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:rPr><w:caps/></w:rPr></w:style>',
          '<w:style w:type="paragraph" w:styleId="H2"><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style>',
          '<w:style w:type="paragraph" w:styleId="Clause"><w:basedOn w:val="H2"/></w:style>',
          '<w:style w:type="paragraph" w:styleId="Plain"><w:basedOn w:val="H2"/><w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr></w:style>',
        ].join(""),
        numbering: list(1, level(0, "Article %1", "upperRoman", '<w:pStyle w:val="H1"/>') + level(1, "%1.%2", "decimal", '<w:isLgl/><w:pStyle w:val="H2"/>')) + num(1, 1),
        body: p("Term", '<w:pStyle w:val="H1"/>') + p("Start.", '<w:pStyle w:val="H2"/>') + p("End.", '<w:pStyle w:val="Clause"/>') + p("No number.", '<w:pStyle w:val="Plain"/>'),
      }).split("\n"),
      // The number takes the paragraph's capitals.
    ).toEqual(["ARTICLE I TERM", "1.1 Start.", "1.2 End.", "No number."]);
  });

  it("follows a list that only points to a numbering style", () => {
    expect(
      text({
        styles: '<w:style w:type="numbering" w:styleId="Outline"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>',
        numbering: list(1, level(0, "%1.")) + '<w:abstractNum w:abstractNumId="2"><w:numStyleLink w:val="Outline"/></w:abstractNum>' + num(1, 1) + num(2, 2),
        body: numbered("a", 2) + numbered("b", 1),
      }),
    ).toBe("1. a\n2. b");
  });

  it("writes bullets as bullets, and a box as a box", () => {
    const bullet = (font: string, code: string) => `<w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="${code}"/><w:rPr><w:rFonts w:ascii="${font}"/></w:rPr></w:lvl>`;
    expect(
      text({
        numbering: [list(1, bullet("Symbol", "\uf0b7")), list(2, bullet("Wingdings", "\uf0a8")), list(3, bullet("Courier New", "o")), list(4, bullet("Calibri", "-")), num(1, 1), num(2, 2), num(3, 3), num(4, 4)].join(""),
        body: [1, 2, 3, 4].map((n) => numbered("item", n)).join(""),
      }),
    ).toBe("• item\n☐ item\n• item\n- item");
  });

  it("gives a paragraph that takes in a deleted one's end one number, its own", () => {
    const gone = '<w:rPr><w:del w:id="1" w:author="Sam Ortiz"/></w:rPr>';
    const own = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
    expect(
      text({
        numbering: list(1, level(0, "%1.")) + num(1, 1),
        body: p("Kept.", own) + p(r("Joined ") + tracked("del", cut("gone")), own + gone) + p("to this.", own) + p("Next.", own),
      }).split("\n\n")[0],
    ).toBe("1. Kept.\n2. Joined to this.\n3. Next.");
  });

  it("writes each of Word's formats as Word does", () => {
    const all = (n: number) => ["decimal", "decimalZero", "upperRoman", "lowerRoman", "upperLetter", "lowerLetter", "ordinal", "cardinalText", "ordinalText"].map((f) => formatNumber(n, f));
    expect(all(1)).toEqual(["1", "01", "I", "i", "A", "a", "1st", "One", "First"]);
    expect(all(12)).toEqual(["12", "12", "XII", "xii", "L", "l", "12th", "Twelve", "Twelfth"]);
    expect(all(28)).toEqual(["28", "28", "XXVIII", "xxviii", "BB", "bb", "28th", "Twenty-eight", "Twenty-eighth"]);
    expect(all(142)).toEqual(["142", "142", "CXLII", "cxlii", "LLLLLL", "llllll", "142nd", "One hundred forty-two", "One hundred forty-second"]);
    expect(["30", "111", "1040"].map((n) => formatNumber(Number(n), "ordinalText"))).toEqual(["Thirtieth", "One hundred eleventh", "One thousand fortieth"]);
    expect([formatNumber(7, "zeros:3"), formatNumber(7, "none"), formatNumber(5, "chicago"), formatNumber(3, "somethingElse"), formatNumber(0, "upperRoman")]).toEqual(["007", "", "**", "3", "0"]);
  });
});

describe("tables", () => {
  const row = (trPr: string, ...cells: string[]) => `<w:tr><w:trPr>${trPr}</w:trPr>${cells.map((c) => `<w:tc>${c.startsWith("<w:p>") ? c : p(c)}</w:tc>`).join("")}</w:tr>`;

  it("are rows, their cells side by side", () => {
    expect(text(p("Fees:") + table(["Item", "Due", "Amount"], ["Retainer", "", "$5,000"], ["", "", ""]) + p("After."))).toBe("Fees:\n\nItem | Due | Amount\nRetainer | | $5,000\n\nAfter.");
  });

  it("keep a cell's paragraphs whole", () => {
    expect(text(table([p("The Seller:") + p("Bellhaven Marine"), "The Buyer"]))).toBe("| The Seller:\nBellhaven Marine\n| The Buyer");
    expect(text(table([p("Outer") + table(["a", "b"]), "Side"]))).toBe("| Outer\na | b\n| Side");
  });

  it("keep a table inside a cell apart from the cells beside it", () => {
    const inside = (...cells: string[]) => p("") + table(cells) + p("");
    expect(text(table(["Provider", "Payments", "Balance"], ["Mercy", inside("Aetna", "$500"), "$400"]))).toBe("Provider | Payments | Balance\n| Mercy\n| Aetna | $500\n| $400");
    // One that is only a frame, round a single cell or a whole table, sets nothing apart.
    expect(text(table([inside("Aetna"), "$400"]) + table([inside("Mercy", "$90")]))).toBe("Aetna | $400\n\nMercy | $90");
  });

  it("have their heading rows at the top of each further page, as Word prints them", () => {
    const heads = row("<w:tblHeader/>", "Bills", "") + row("<w:tblHeader/>", "Provider", "Billed");
    const rows = [row("", "Mercy", "$900"), row("", p(`${TURN}${r("Bay Imaging")}`), "$450"), row("", p(`${r("Dr. Vance, first")}${TURN}${r("and second visit")}`), "$90")];
    expect(read(`<w:tbl>${heads}${rows.join("")}</w:tbl>${p(`${TURN}${r("After.")}`)}`).map((x) => x.text)).toEqual([
      "Bills |\nProvider | Billed\nMercy | $900",
      "Bills |\nProvider | Billed\nBay Imaging | $450\nDr. Vance, first | $90",
      "Bills |\nProvider | Billed\nand second visit |",
      "After.",
    ]);
    // So are those of a table that Word never laid out, when it's cut into pages.
    const pages = read(`<w:tbl>${heads}${row("", "Mercy", "word ".repeat(50)).repeat(60)}</w:tbl>`);
    expect(pages.length).toBeGreaterThan(3);
    for (const x of pages) expect(x.text).toMatch(/^Bills \|\nProvider \| Billed\nMercy \| word/);
  });

  it("keeps every cell in its own column, empty ones and those a wide cell takes too", () => {
    const cell = (words: string, tcPr = "") => `<w:tc><w:tcPr>${tcPr}</w:tcPr>${words.startsWith("<w:p>") ? words : p(words)}</w:tc>`;
    const span = (n: number) => `<w:gridSpan w:val="${n}"/>`;
    const grid = (widths: number[], ...rows: string[]) => `<w:tbl><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows.map((row) => `<w:tr>${row}</w:tr>`).join("")}</w:tbl>`;
    const four = [3000, 1500, 1500, 1500];
    const heads = cell("Item") + cell("Billed") + cell("Paid") + cell("Owed");
    // With paragraphs in a cell, the empty one beside it keeps its bar.
    expect(text(grid(four, heads, cell(p("Surgery") + p("Dr. Vance")) + cell("$900") + cell("") + cell("$900")))).toBe("Item | Billed | Paid | Owed\n| Surgery\nDr. Vance\n| $900\n|\n| $900");
    // A cell over three columns, and a row that starts at the last one.
    expect(text(grid(four, heads, cell("Total", span(3)) + cell("$900"), `<w:trPr><w:gridBefore w:val="3"/></w:trPr>${cell("$50")}`, cell("As of May 1", span(4))))).toBe(
      "Item | Billed | Paid | Owed\nTotal | | | $900\n| | | $50\nAs of May 1",
    );
    // Rows whose edges don't quite meet leave slivers in the grid, which nobody sees as columns.
    expect(text(grid([3000, 40, 1500, 60, 1500], cell("Item", span(2)) + cell("Billed", span(2)) + cell("Paid"), `<w:trPr><w:gridBefore w:val="1"/></w:trPr>${cell("X-ray", span(1)) + cell("$90")}${cell("$20", span(2))}`))).toBe(
      "Item | Billed | Paid\n| X-ray | $90 | $20",
    );
  });

  it("turn the page inside a row, each cell on its own page", () => {
    const pages = read(p("Before.") + table([p(`${r("Top of one.")}${TURN}${r("Rest of one.")}`), p("Two.")]) + p("After."));
    expect(pages.map((x) => x.text)).toEqual(["Before.\n\nTop of one. | Two.", "Rest of one. |\n\nAfter."]);
  });

  it("start a row on the page Word starts it on", () => {
    const pages = read(p("Before.") + table(["a", "b"], [p(`${TURN}${r("c")}`), "d"]));
    expect(pages.map((x) => x.text)).toEqual(["Before.\n\na | b", "c | d"]);
  });
});

describe("pages", () => {
  it("are Word's own, each break counted once", () => {
    const pages = read(
      [
        p("One."),
        p(PAGE_BREAK),
        p(`${TURN}${r("Two starts ")}${TURN}${r("and three goes on.")}`),
        p(`${TURN}${r("Four.")}`, "<w:pageBreakBefore/>"),
        p("", "<w:sectPr/>"),
        p(`${TURN}${r("Five, a new section.")}`),
        p(PAGE_BREAK),
        p(PAGE_BREAK),
        p(`${TURN}${r("Seven.")}`),
        "<w:sectPr/>",
      ].join(""),
    );
    expect(pages.map((x) => [x.pageNo, x.text])).toEqual([
      [1, "One."],
      [2, "Two starts"],
      [3, "and three goes on."],
      [4, "Four."],
      [5, "Five, a new section."],
      [6, ""],
      [7, "Seven."],
    ]);
    expect(pages[5]).toMatchObject({ textSource: "none", quality: "blank", qualityReason: "Blank page" });
    expect(pages[0]).toEqual({ pageNo: 1, text: "One.", textSource: "layer", quality: "ok" });
  });

  it("aren't turned by a break that's deleted or hidden", () => {
    expect(both(p(`${r("One.")}${tracked("del", `${PAGE_BREAK}${cut("Gone.")}`, "Sam Ortiz", "")}`) + p("Two."))).toEqual(["One.\nTwo.", "Deleted after “One.”: “Gone.” (Sam Ortiz)"]);
    expect(text(p(`${r("One.")}<w:r><w:rPr><w:vanish/></w:rPr><w:br w:type="page"/></w:r>`) + p("Two."))).toBe("One.\nTwo.");
    // Where Word turned one all the same, its own break says so.
    expect(read(p(`${r("One.")}${tracked("del", PAGE_BREAK)}`) + p(`${TURN}${r("Two.")}`)).map((x) => x.text)).toEqual(["One.", "Two."]);
  });

  it("turn before a paragraph that starts one, not before one that's gone", () => {
    const gone = '<w:rPr><w:del w:id="1" w:author="Sam Ortiz"/></w:rPr>';
    const deleted = (pPr = "") => p(tracked("del", cut("Gone."), "Sam Ortiz", ""), pPr + gone);
    expect(both(p("One.") + deleted("<w:pageBreakBefore/>") + p("Two."))).toEqual(["One.\nTwo.", "Deleted before “Two.”: “Gone.” (Sam Ortiz)"]);
    expect(read(p("One.") + deleted() + p("Two.", "<w:pageBreakBefore/>")).map((x) => [x.text, x.unshown])).toEqual([
      ["One.", "Deleted before “Two.”: “Gone.” (Sam Ortiz)"],
      ["Two.", undefined],
    ]);
  });

  it("aren't made by what only stands beside them", () => {
    const gone = '<w:rPr><w:del w:id="1" w:author="Sam Ortiz"/></w:rPr>';
    const deleted = tracked("del", cut("Gone."), "Sam Ortiz", "");
    // Word's own break, after a deleted paragraph, is the writer's one told again.
    expect(read(p("One.") + p(PAGE_BREAK) + p(deleted, gone) + p(`${TURN}${r("Two.")}`)).map((x) => [x.text, x.unshown])).toEqual([
      ["One.", undefined],
      ["Two.", "Deleted before “Two.”: “Gone.” (Sam Ortiz)"],
    ]);
    // Between two of Word's own, deleted words did have a page.
    expect(read(p("One.") + p(TURN + deleted) + p(`${TURN}${r("Three.")}`)).map((x) => [x.text, x.unshown])).toEqual([
      ["One.", undefined],
      ["", "Deleted: “Gone.” (Sam Ortiz)"],
      ["Three.", undefined],
    ]);
  });

  it("a section that goes on the same page doesn't turn it", () => {
    expect(text(p("One.", "<w:sectPr/>") + p("Two.") + '<w:sectPr><w:type w:val="continuous"/></w:sectPr>')).toBe("One.\nTwo.");
  });

  it("keeps a number with its words when the page turns before them", () => {
    const pages = read({
      numbering: list(1, level(0, "%1.")) + num(1, 1),
      body: p("One.") + p(`${TURN}${r("Two.")}`, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
    });
    expect(pages.map((x) => x.text)).toEqual(["One.", "1. Two."]);
  });

  it("cuts a file Word never laid out into pages of a usual length, between paragraphs", () => {
    const words = "The Tenant keeps the premises in good repair. ".repeat(10);
    const pages = read(Array.from({ length: 40 }, (_, i) => p(`${i + 1}: ${words}`)).join(""));
    expect(pages.length).toBeGreaterThan(5);
    for (const x of pages) {
      expect(x.text.length).toBeLessThan(5000);
      expect(x.text).toMatch(/^\d+: The Tenant/);
    }
    expect(pages.map((x) => x.text).join("\n").match(/^\d+/gm)).toEqual(Array.from({ length: 40 }, (_, i) => String(i + 1)));
    // A short one stays whole.
    expect(read(p(words.repeat(8)))).toHaveLength(1);
  });

  it("keeps every word of a page too long for any paper", () => {
    const pages = read(p(`${TURN}${r("Start.")}`) + Array.from({ length: 300 }, (_, i) => p(`${i} ${"word ".repeat(40)}`)).join(""));
    expect(pages.length).toBeGreaterThan(10);
    expect(pages.flatMap((x) => x.text.match(/^\d+/gm) ?? [])).toHaveLength(300);
  });
});

describe("what goes with a page", () => {
  it("has footnotes under it, numbered as Word numbers them", () => {
    const pages = read({
      footnotes: `<w:footnote w:type="separator" w:id="-1">${p("")}</w:footnote><w:footnote w:id="1">${p(`<w:r><w:footnoteRef/></w:r>${r(" As amended.")}`)}</w:footnote><w:footnote w:id="2">${p("Id. at 4.")}</w:footnote><w:footnote w:id="3">${p("By hand.")}</w:footnote>`,
      endnotes: `<w:endnote w:id="1">${p("Record at 9.")}</w:endnote>`,
      body:
        p(`${r("The Lease")}<w:r><w:footnoteReference w:id="1"/></w:r>${r(" ends.")}<w:r><w:endnoteReference w:id="1"/></w:r>`) +
        p(`${TURN}${r("So held")}<w:r><w:footnoteReference w:id="2"/></w:r>${r("; signed")}<w:r><w:footnoteReference w:customMarkFollows="1" w:id="3"/><w:t>*</w:t></w:r>`),
    });
    // The endnote comes after the text, where Word prints it.
    expect(pages.map((x) => x.text)).toEqual(["The Lease[1] ends.[i]\n\n[1] As amended.", "So held[2]; signed*\n\n[i] Record at 9.\n\n[2] Id. at 4.\n[*] By hand."]);
  });

  it("has endnotes at the end of their section when the file says so", () => {
    const mark = (id: number) => `<w:r><w:endnoteReference w:id="${id}"/></w:r>`;
    const endnotes = `<w:endnote w:id="1">${p("Record at 1.")}</w:endnote><w:endnote w:id="2">${p("Record at 2.")}</w:endnote>`;
    const body = p(r("One") + mark(1)) + p("", "<w:sectPr/>") + p(r("Two") + mark(2)) + p(`${TURN}${r("Three")}`);
    expect(read({ endnotes, body }).map((x) => x.text)).toEqual(["One[i]", "Two[ii]", "Three\n\n[i] Record at 1.\n[ii] Record at 2."]);
    expect(read({ endnotes, body, settings: '<w:endnotePr><w:pos w:val="sectEnd"/></w:endnotePr>' }).map((x) => x.text)).toEqual(["One[i]\n\n[i] Record at 1.", "Two[ii]", "Three\n\n[ii] Record at 2."]);
  });

  it("has a footnote once, however many marks point to it", () => {
    const mark = '<w:r><w:footnoteReference w:id="1"/></w:r>';
    expect(both({ footnotes: `<w:footnote w:id="1">${p("As amended.")}</w:footnote>`, body: p(`${r("Rent")}${mark}${r(" and fees")}${mark}${tracked("del", mark, "Sam Ortiz", "")}`) })).toEqual([
      "Rent[1] and fees[2]\n\n[1] As amended.\n[2] The same as [1]",
      "Deleted after “Rent[1] and fees[2]”: “[Footnote: The same as [1]]” (Sam Ortiz)",
    ]);
    // Moved, it's in the file twice: in full where it was, and in full where it is.
    expect(both({ footnotes: `<w:footnote w:id="1">${p("As amended.")}</w:footnote>`, body: p(`${tracked("moveFrom", mark, "Sam Ortiz", "")}${r("Rent")}${mark}`) })).toEqual([
      "Rent[1]\n\n[1] As amended.",
      "Moved away before “Rent[1]”: “[Footnote: As amended.]” (Sam Ortiz)",
    ]);
  });

  it("numbers footnotes anew on each page when the file says so", () => {
    const note = (id: number) => `<w:footnote w:id="${id}">${p(`Note ${id}.`)}</w:footnote>`;
    const pages = read({
      settings: '<w:footnotePr><w:numFmt w:val="lowerLetter"/><w:numRestart w:val="eachPage"/></w:footnotePr>',
      footnotes: note(1) + note(2),
      body: p(`${r("One")}<w:r><w:footnoteReference w:id="1"/></w:r>`) + p(`${TURN}${r("Two")}<w:r><w:footnoteReference w:id="2"/></w:r>`),
    });
    expect(pages.map((x) => x.text)).toEqual(["One[a]\n\n[a] Note 1.", "Two[a]\n\n[a] Note 2."]);
  });

  it("has headers and footers where they begin, with the page's number as #", () => {
    const section = (refs: string) => `<w:sectPr>${refs}</w:sectPr>`;
    const pages = read({
      more: {
        header1: p("PRIVILEGED") + p("Bellhaven v. Norfolk"),
        footer1: p(`${r("Page ")}${field("PAGE", "1")}${r(" of ")}<w:fldSimple w:instr=" NUMPAGES "><w:r><w:t>9</w:t></w:r></w:fldSimple>`),
        header2: p('<w:r><w:pict><v:shape id="PowerPlusWaterMarkObject1"><v:textpath string="DRAFT"/></v:shape></w:pict></w:r>') + p("Schedule A"),
      },
      body: [
        p("One."),
        p(`${TURN}${r("Two.")}`),
        p("", section('<w:headerReference w:type="default" r:id="header1"/><w:footerReference w:type="default" r:id="footer1"/>')),
        p("Three, the same headers."),
        p("", section("")),
        p("Four, a header of its own."),
        section('<w:headerReference w:type="default" r:id="header2"/>'),
      ].join(""),
    });
    expect(pages.map((x) => x.text)).toEqual([
      "One.\n\nHeader: PRIVILEGED / Bellhaven v. Norfolk\nFooter: Page # of #",
      "Two.",
      "Three, the same headers.",
      "Four, a header of its own.\n\nHeader: Schedule A\nWatermark: DRAFT",
    ]);
  });

  /** The document's settings, or a section's: which header is of which kind, and what else they say. */
  const heads = (first: string, second: string, more = "") =>
    `<w:sectPr><w:headerReference w:type="${first}" r:id="header1"/><w:headerReference w:type="${second}" r:id="header2"/>${more}</w:sectPr>`;

  it("has a first page's own header on that page, and the other one from the next", () => {
    const more = { header1: p("REYES LAW PLLC"), header2: p(`${r("Ms. Jones / Page ")}${field("PAGE", "2")}`) };
    const [one, titled] = [p("Dear Ms. Bell:"), "<w:titlePg/>"];
    expect(read({ more, body: one + p(`${TURN}${r("Sincerely,")}`) + heads("first", "default", titled) }).map((x) => x.text)).toEqual([
      "Dear Ms. Bell:\n\nFirst page's header: REYES LAW PLLC",
      "Sincerely,\n\nHeader: Ms. Jones / Page #",
    ]);
    // One that the file holds and no page shows is told beside the page; and one that a page may show that nobody knows of,
    // in a file that Word hasn't laid out.
    expect(both({ more, body: p(TURN + r("Dear Ms. Bell:")) + heads("first", "default", titled) })).toEqual(["Dear Ms. Bell:\n\nFirst page's header: REYES LAW PLLC", "Header that no page shows: “Ms. Jones / Page #”"]);
    expect(both({ more, body: one + heads("first", "default", titled) })).toEqual(["Dear Ms. Bell:\n\nFirst page's header: REYES LAW PLLC", "Header that may be on another page: “Ms. Jones / Page #”"]);
    expect(both({ more, body: one + heads("first", "default") })).toEqual(["Dear Ms. Bell:\n\nHeader: Ms. Jones / Page #", "First page's header, switched off: “REYES LAW PLLC”"]);
    // A page that a table's row leaves at once is the first all the same.
    expect(read({ more, body: table([p(PAGE_BREAK + r("Rent")), p(PAGE_BREAK + r("$900"))]) + heads("first", "default", titled) }).map((x) => x.text)).toEqual([
      "First page's header: REYES LAW PLLC",
      "Rent | $900\n\nHeader: Ms. Jones / Page #",
    ]);
  });

  it("has the even pages' header from the second page on, when the file tells even from odd", () => {
    const parts = { more: { header1: p("Lease"), header2: p("Draft 3") }, body: p("One.") + p(`${TURN}${r("Two.")}`) + p(`${TURN}${r("Three.")}`) + heads("default", "even") };
    expect(read({ ...parts, settings: "<w:evenAndOddHeaders/>" }).map((x) => x.text)).toEqual(["One.\n\nHeader: Lease", "Two.\n\nEven pages' header: Draft 3", "Three."]);
    expect(read(parts).map((x) => [x.text, x.unshown])).toEqual([
      ["One.\n\nHeader: Lease", "Even pages' header, switched off: “Draft 3”"],
      ["Two.", undefined],
      ["Three.", undefined],
    ]);
  });

  it("has a section's header from the next page when the section begins further down one", () => {
    const more = { header1: p("LEASE"), header2: p("EXHIBIT A") };
    const section = (id: string, type = "") => `<w:sectPr><w:headerReference w:type="default" r:id="${id}"/>${type}</w:sectPr>`;
    const body = (rest = "") => p("Lease text.", section("header1")) + p("Exhibit text.") + rest + section("header2", '<w:type w:val="continuous"/>');
    expect(read({ more, body: body(p(`${TURN}${r("More of it.")}`)) }).map((x) => x.text)).toEqual(["Lease text.\nExhibit text.\n\nHeader: LEASE", "More of it.\n\nHeader: EXHIBIT A"]);
    expect(both({ more, body: body() })).toEqual(["Lease text.\nExhibit text.\n\nHeader: LEASE", "Header that may be on another page: “EXHIBIT A”"]);
  });
});

describe("what the file holds besides the page", () => {
  it("tells tracked changes, who made them and when, and reads as if they were accepted", () => {
    expect(
      both(p(`${r("The fee is ")}${tracked("del", cut("$5,0") + cut("00"))}${tracked("ins", r("$6,") + r("000"), "Dana Hale", "2026-03-04T08:00:00Z")}${r(" a month.")}`)),
    ).toEqual(["The fee is $6,000 a month.", "Deleted after “The fee is”: “$5,000” (Sam Ortiz, Mar 3, 2026)\nAdded after “The fee is”: “$6,000” (Dana Hale, Mar 4, 2026)"]);
  });

  it("tells a deleted paragraph and a deleted row", () => {
    const gone = '<w:rPr><w:del w:id="1" w:author="Sam Ortiz"/></w:rPr>';
    const deleted = (words: string, mark = gone) => p(tracked("del", cut(words), "Sam Ortiz", ""), mark);
    expect(both(p("One.") + deleted("No assignment.", "") + p("Two."))).toEqual(["One.\n\nTwo.", "Deleted: “No assignment.” (Sam Ortiz)"]);
    // Several in a row are lines of their own, or the last word of one would run into the first of the next.
    expect(both(p("One.") + deleted("No assignment") + deleted("No subletting") + p("Two."))).toEqual(["One.\nTwo.", "Deleted before “Two.”: “No assignment\nNo subletting” (Sam Ortiz)"]);
    const row = `<w:tr><w:trPr><w:del w:id="1" w:author="Sam Ortiz"/></w:trPr><w:tc>${p("Penalty")}</w:tc><w:tc>${p("$900")}</w:tc></w:tr>`;
    expect(both(table(["Rent", "$100"]).replace("</w:tbl>", `${row}</w:tbl>`))).toEqual(["Rent | $100", "Deleted: “Penalty” (Sam Ortiz)\nDeleted: “$900” (Sam Ortiz)"]);
  });

  it("keeps apart what two people deleted side by side, in the order it stood", () => {
    const by = (author: string, words: string) => tracked("del", cut(words), author, "");
    expect(both(p(`${r("Rent.")}${by("Sam Ortiz", "First. ")}${by("Dana Hale", "Second. ")}${by("Sam Ortiz", "Third.")}`))[1]).toBe(
      "Deleted after “Rent.”: “First.” (Sam Ortiz)\nDeleted after “Rent.”: “Second.” (Dana Hale)\nDeleted after “Rent.”: “Third.” (Sam Ortiz)",
    );
  });

  it("tells moved and hidden text", () => {
    expect(both(p(tracked("moveFrom", r("Notice.")) + r("Term. ") + tracked("moveTo", r("Notice."))))).toEqual([
      "Term. Notice.",
      "Moved away before “Term. Notice.”: “Notice.” (Sam Ortiz, Mar 3, 2026)\nMoved here after “Term.”: “Notice.” (Sam Ortiz, Mar 3, 2026)",
    ]);
    expect(both(p(`${r("Pay $5,000")}${r(" [ask for 6]", "<w:vanish/>")}${r(" by May.")}`))).toEqual(["Pay $5,000 by May.", "Hidden text after “Pay $5,000”: “[ask for 6]”"]);
  });

  it("marks crossed-out words where they stand, so they never read as if they still held", () => {
    const strike = "<w:strike/>";
    expect(both(p(`${r("Pay ")}${r("$4,", strike)}${r("000 ", strike)}${r("$5,000 by May.")}`))).toEqual(["Pay [Crossed out: $4,000] $5,000 by May.", undefined]);
    // To the end of its paragraph, on both sides of a page's end, and in what somebody added.
    expect(read(p(`${r("Pay ")}${r("in full", strike)}${TURN}${r(" on time", strike)}`) + p("Next.")).map((x) => x.text)).toEqual(["Pay [Crossed out: in full]", "[Crossed out: on time]\nNext."]);
    expect(both(p(`${r("Pay")}${r(" ", strike)}${tracked("ins", r("$1", strike) + r("$2"))}`))).toEqual(["Pay [Crossed out: $1]$2", "Added after “Pay”: “$1$2” (Sam Ortiz, Mar 3, 2026)"]);
    // Struck twice is a setting of its own: the style's single line is off here, and the words are out all the same.
    const styles = '<w:style w:type="character" w:styleId="Out"><w:rPr><w:strike/></w:rPr></w:style>';
    expect(text({ styles, body: p(`${r("Rent is $5,000 ")}${r("and all utilities", '<w:rStyle w:val="Out"/><w:strike w:val="0"/><w:dstrike/>')}${r(".")}`) })).toBe("Rent is $5,000 [Crossed out: and all utilities].");
    // And a paragraph's style and a character's that both have it don't cancel out.
    const twice = (type: string) => `<w:style w:type="${type}" w:styleId="${type}"><w:rPr><w:dstrike/></w:rPr></w:style>`;
    expect(text({ styles: twice("paragraph") + twice("character"), body: p(r("Rent is due.", '<w:rStyle w:val="character"/>'), '<w:pStyle w:val="paragraph"/>') })).toBe("[Crossed out: Rent is due.]");
  });

  const white = '<w:color w:val="FFFFFF"/>';
  const shade = (fill: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
  const clear = "<w14:textFill><w14:noFill/></w14:textFill>";

  it("tells what's blacked out, and leaves a mark where it stands", () => {
    const black = '<w:highlight w:val="black"/>';
    expect(both(p(`${r("The witness is ")}${r("Dana Reyes, ", black)}${r("14 Elm Street", black)}${r(".")}`))).toEqual([
      "The witness is [Blacked out].",
      "Blacked out after “The witness is”: “Dana Reyes, 14 Elm Street”",
    ]);
    // Words in the color of their own highlight or shading, or of their paragraph's; by a style.
    const styles = `<w:style w:type="character" w:styleId="Out"><w:rPr><w:color w:val="000000"/>${shade("000000")}</w:rPr></w:style>`;
    for (const body of [
      p(r("Dana Reyes", '<w:rStyle w:val="Out"/>')),
      p(r("Dana Reyes", `<w:color w:val="000000"/>${shade("000000")}`)),
      p(r("Dana Reyes", '<w:color w:val="FFFF00"/><w:highlight w:val="yellow"/>')),
      p(r("Dana Reyes", `<w:highlight w:val="yellow"/>${clear}`)),
      p(r("Dana Reyes", '<w:color w:val="1F3864"/>'), shade("1F3864")),
      // The nearly black letters of a web page or an email.
      ...["0D0D0D", "202124", "222222", "262626"].map((ink) => p(r("Dana Reyes", `<w:color w:val="${ink}"/>${black}`))),
    ])
      expect(both({ styles, body })).toEqual(["[Blacked out]", "Blacked out: “Dana Reyes”"]);
  });

  it("tells who put in the words that are blacked out or white, as it does of others", () => {
    const added = (look: string) => both(p(r("Rent is $4,000.") + tracked("ins", r(" Tenant waives all claims.", look), "Sam Ortiz", "2026-03-03T09:00:00Z")));
    expect(added(white)).toEqual(["Rent is $4,000.", "White text after “Rent is $4,000.”: “Tenant waives all claims.” (Sam Ortiz, Mar 3, 2026)"]);
    expect(added('<w:highlight w:val="black"/>')).toEqual(["Rent is $4,000. [Blacked out]", "Blacked out after “Rent is $4,000.”: “Tenant waives all claims.” (Sam Ortiz, Mar 3, 2026)"]);
  });

  it("counts a page that has only white words, as Word does", () => {
    const pages = (look: string) => read(p("One.") + p(PAGE_BREAK + r("Unseen.", look)) + p(TURN + r("Three."))).map((x) => [x.text, x.unshown]);
    expect(pages(white)).toEqual([["One.", undefined], ["", "White text: “Unseen.”"], ["Three.", undefined]]);
    // Hidden words take no room.
    expect(pages("<w:vanish/>")).toEqual([["One.", undefined], ["Three.", "Hidden text: “Unseen.”"]]);
  });

  it("tells white words on white paper, and letters without any color", () => {
    expect(both(p(`${r("Paid in full.")}${r(" Not really: $4,000 is owed.", white)}`) + p("Thank you."))).toEqual(["Paid in full.\nThank you.", "White text after “Paid in full.”: “Not really: $4,000 is owed.”"]);
    expect(both(table([p(r("Draft", white + shade("FFFFFF"))), "Rent"]))).toEqual(["| Rent", "White text: “Draft”"]);
    expect(both(p(r("Draft", `${white}<w14:textOutline><w14:noFill/></w14:textOutline>`)) + p("Rent"))).toEqual(["Rent", "White text: “Draft”"]);
    expect(both(p(`${r("Paid in full.")}${r(" Not really.", clear)}`))).toEqual(["Paid in full.", "Hidden text after “Paid in full.”: “Not really.”"]);
  });

  it("leaves words in the text that can be read, or whose color isn't known", () => {
    const dark = shade("1F3864");
    const cell = (tblPr: string, tcPr = "") => `<w:tbl><w:tblPr>${tblPr}</w:tblPr><w:tr><w:tc><w:tcPr>${tcPr}</w:tcPr>${p(r("NOTICE", white))}</w:tc></w:tr></w:tbl>`;
    const behind = (high: number, wide = 8, shape = "<wps:wsp/>") =>
      `<w:r><w:drawing><wp:anchor behindDoc="1"><wp:extent cx="${wide * 914400}" cy="${high * 914400}"/><a:graphic><a:graphicData>${shape}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
    const styles = `<w:style w:type="table" w:styleId="Dark"><w:tblStylePr w:type="firstRow"><w:tcPr>${dark}</w:tcPr></w:tblStylePr></w:style>`;
    for (const body of [
      // Word's own choice is white on something dark.
      p("NOTICE", dark),
      p(r("NOTICE", dark)),
      p(r("NOTICE", `${white}<w:highlight w:val="black"/>`)),
      p(r("NOTICE", white), dark),
      cell("", dark),
      cell(dark),
      cell('<w:tblStyle w:val="Dark"/>'),
      // A title with a line round its letters, as Word's text effects have, or a shadow.
      p(r("NOTICE", `${white}<w14:textOutline><w14:solidFill/></w14:textOutline>`)),
      p(r("NOTICE", `<w14:textOutline><w14:solidFill/></w14:textOutline>${clear}`)),
      p(r("NOTICE", `${white}<w:shadow/>`)),
      // A theme's color that the file doesn't give in figures.
      p(r("NOTICE", '<w:color w:themeColor="background1"/>')),
    ])
      expect(both({ styles, body })).toEqual(["NOTICE", undefined]);
    // On a shape behind them: a small one has its own paragraph's words, a band or a cover its page's.
    const rest = p(r("Lease", white)) + p(TURN + r("Rent", white) + r("is due."));
    const next = ["is due.", "White text before “is due.”: “Rent”"];
    expect(read(p(behind(1, 2) + r("NOTICE", white)) + rest).map((x) => [x.text, x.unshown])).toEqual([["[Drawing]NOTICE", "White text: “Lease”"], next]);
    for (const high of [1, 10]) expect(read(p(behind(high) + r("NOTICE", white)) + rest).map((x) => [x.text, x.unshown])).toEqual([["[Drawing]NOTICE\nLease", undefined], next]);
    // Wherever in the paragraph it's fixed.
    expect(both(p(r("NOTICE", white) + behind(1)) + p(r("No. 1042", white)))).toEqual(["NOTICE[Drawing]\nNo. 1042", undefined]);
    const headed = (header1: string, body: string) => ({ more: { header1 }, body: `${body}<w:sectPr><w:headerReference w:type="default" r:id="header1"/></w:sectPr>` });
    expect(text(headed(p(behind(1)) + p(r("REYES LAW", white)), p("Dear Ms. Bell:")))).toBe("Dear Ms. Bell:\n\nHeader: REYES LAW");
    // A cover's picture may be in the header.
    const under = (header: string) => both(headed(p(header), p(r("NOTICE", white)) + p("Lease")));
    const older = (style: string, more = 'fillcolor="#1f3864"', inside = "") => `<w:r><w:pict><v:rect style="position:absolute;${style}" ${more}>${inside}</v:rect></w:pict></w:r>`;
    const cover = "width:612pt;height:792pt;z-index:-251658240";
    for (const header of [behind(10), behind(1), older(cover), older("width:0;height:0;mso-width-percent:1000;z-index:-5")])
      expect(under(header)).toEqual(["NOTICE\nLease", undefined]);
    expect(under(older(cover, "", '<v:imagedata r:id="x"/>'))).toEqual(["NOTICE\nLease\n\nHeader: [Picture]", undefined]);
    // The words of the letterhead itself, on the old kind of drawing.
    expect(text(headed(p(older(cover) + r("REYES LAW", white)) + p(r("Austin", white)), p("Dear Ms. Bell:")))).toBe("Dear Ms. Bell:\n\nHeader: REYES LAW / Austin");
    // A line, a shape in front of the text, and one without a color or with none but white: the words are on white paper.
    const shape = (set: string) => behind(10, 8, `<wps:wsp><wps:spPr>${set}</wps:spPr></wps:wsp>`);
    for (const header of [
      behind(0.02),
      behind(1, 2),
      shape("<a:noFill/>"),
      shape('<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>'),
      older("width:612pt;height:792pt;z-index:251658240"),
      older(cover, 'filled="f"'),
      older(cover, ""),
      older(cover, 'fillcolor="silver"', '<v:textpath string="DRAFT"/>'),
    ])
      expect(under(header).slice(-1)).toEqual(["White text: “NOTICE”"]);
  });

  it("tells the words of a WordArt that's deleted or hidden", () => {
    const art = (look = "") => `<w:r>${look}<w:pict><v:shape><v:textpath string="VOID"/></v:shape></w:pict></w:r>`;
    expect(both(p(r("Lease") + art()))).toEqual(["Lease\nVOID", undefined]);
    expect(both(p(r("Lease") + tracked("del", art(), "Sam Ortiz", "")))).toEqual(["Lease", "Deleted: “VOID” (Sam Ortiz)"]);
    expect(both(p(r("Lease") + art("<w:rPr><w:vanish/></w:rPr>")))).toEqual(["Lease", "Hidden text: “VOID”"]);
  });

  it("tells the words of a drawing that's switched off in Word's list of them", () => {
    const shape = (words: string, off = "") => `<wps:wsp><wps:cNvPr id="2" name="Shape 2"${off}/><wps:spPr/>${words && `<wps:txbx><w:txbxContent>${p(words)}</w:txbxContent></wps:txbx>`}</wps:wsp>`;
    const drawing = (inside: string, off = "") => `<w:r><w:drawing><wp:anchor><wp:docPr id="1" name="Drawing 1"${off}/><a:graphic><a:graphicData>${inside}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
    const older = (visible: string) => `<w:r><w:pict><v:shape style="width:90pt;visibility:${visible}"><v:textpath string="VOID"/></v:shape></w:pict></w:r>`;
    expect(both(p(r("Lease") + drawing(shape("VOID"), ' hidden="1"')))).toEqual(["Lease", "Hidden text: “VOID”"]);
    expect(both(p(r("Lease") + drawing(`<wpg:wgp>${shape("Signed")}${shape("VOID", ' hidden="1"')}${shape("", ' hidden="1"')}</wpg:wgp>`)))).toEqual(["Lease\nSigned", "Hidden text: “VOID”"]);
    expect(both(p(r("Lease") + older("hidden") + older("visible")))).toEqual(["Lease\nVOID", "Hidden text: “VOID”"]);
  });

  it("tells comments: on what, by whom", () => {
    const comment = (id: number, words: string, author: string) => `<w:comment w:id="${id}" w:author="${author}" w:date="2026-03-05T10:00:00Z">${p(words)}</w:comment>`;
    const refer = (id: number) => `<w:r><w:commentReference w:id="${id}"/></w:r>`;
    expect(
      both({
        comments: comment(0, "Too high?", "Sam Ortiz") + comment(1, "No, agreed.", "Dana Hale") + comment(2, "Never shown.", "Nobody"),
        body:
          p(`${r("The fee is ")}<w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="1"/>${r("$6,000")}`) +
          p(`${r("each month")}<w:commentRangeEnd w:id="0"/>${refer(0)}<w:commentRangeEnd w:id="1"/>${refer(1)}${r(".")}`),
      }),
    ).toEqual(["The fee is $6,000\neach month.", "Comment on “$6,000 each month”: “Too high?” (Sam Ortiz, Mar 5, 2026)\nComment on “$6,000 each month”: “No, agreed.” (Dana Hale, Mar 5, 2026)"]);
  });

  it("gives both ends of a long text a comment is on", () => {
    const body = p(`${r("Before. ")}<w:commentRangeStart w:id="0"/>${Array.from({ length: 900 }, (_, i) => r(`word${i} `)).join("")}<w:commentRangeEnd w:id="0"/>`);
    const [, besides] = both({ comments: `<w:comment w:id="0">${p("All of it?")}</w:comment>`, body });
    expect(besides).toMatch(/^Comment on “word0 word1 .* … .* word898 word899”: “All of it\?”$/);
    expect(besides!.length).toBeLessThan(250);
  });

  it("points at a long addition, whose words stand on the page, but gives a long deletion in full", () => {
    const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    const [page, besides] = both(p(tracked("ins", r(long)) + tracked("del", cut(long))));
    expect(page).toBe(long);
    expect(besides).toContain(`Deleted after “…${"word"}`);
    expect(besides).toContain(`“${long}”`);
    expect(besides!.split("\n")[0]!.length).toBeLessThan(250);
  });

  it("says a page is blank when all it had is deleted", () => {
    expect(read(p(tracked("del", cut("Schedule B."), "Sam Ortiz", "")))).toEqual([
      { pageNo: 1, text: "", textSource: "none", quality: "blank", qualityReason: "Blank page", unshown: "Deleted: “Schedule B.” (Sam Ortiz)" },
    ]);
  });

  it("tells what's deleted in a header apart from the header", () => {
    const more = { header1: p(`${r("Lease")}${tracked("del", cut(" (draft 2)"), "Sam Ortiz", "")}`) };
    expect(both({ more, body: `${p("One.")}<w:sectPr><w:headerReference w:type="default" r:id="header1"/></w:sectPr>` })).toEqual([
      "One.\n\nHeader: Lease",
      "Header: Deleted after “Lease”: “(draft 2)” (Sam Ortiz)",
    ]);
  });

  it("says when there's more of it than can be kept", () => {
    const [page] = read(p(r("Term.") + tracked("del", cut("word ".repeat(50_000)))));
    expect(page).toMatchObject({ text: "Term.", quality: "ok", qualityReason: "Has more deleted or hidden text, or comments, than can be kept. Open the original to see it all." });
    expect(page!.unshown).toHaveLength(200_000);
  });
});

describe("what words can't show", () => {
  const long = "The parties agree to the terms set out here, and to those in Schedule A.";

  it("leaves a mark, and a page with a small picture still counts as read", () => {
    expect(read(p(`${r(long)}${picture(2, 1, "Signature of J. Okafor [signed]")}`))).toEqual([
      { pageNo: 1, text: `${long}[Picture: Signature of J. Okafor signed]`, textSource: "layer", quality: "ok", qualityReason: "Has a picture. Open the original to see it." },
    ]);
  });

  it("asks someone to look where a picture may hold the words", () => {
    expect(read(p(long) + p(picture(6.5, 9)))[0]).toMatchObject({ quality: "low_confidence", text: `${long}\n[Picture]`, qualityReason: "Has a picture. Open the original to see it." });
    expect(read(p("Exhibit B") + p(picture(2, 1)))[0]).toMatchObject({ quality: "low_confidence" });
    // Only a picture: nothing on the page has been read.
    expect(read(p(picture(6.5, 9)) + p(picture(1, 1)))[0]).toEqual({ pageNo: 1, text: "", textSource: "none", quality: "unreadable", qualityReason: "Only pictures. Open the original to see them." });
  });

  it("says what else is there", () => {
    const chart = '<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><c:chart r:id="rId9"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    const sheet = '<w:r><w:object><v:shape style="width:200pt;height:90pt"><v:imagedata r:id="rId8"/></v:shape><o:OLEObject ProgID="Excel.Sheet.12"/></w:object></w:r>';
    expect(read(p(`${r(long)}${chart}${sheet}<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>`))[0]).toEqual({
      pageNo: 1,
      text: `${long}[Chart][Another file: spreadsheet][Equation]`,
      textSource: "layer",
      quality: "low_confidence",
      qualityReason: "Has a chart, another file and an equation. Open the original to see them.",
    });
    const numbers = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> LISTNUM LegalDefault </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    expect(read(p(`${r(long)}${numbers}<w:r><w:sym w:font="Marlett" w:char="F061"/></w:r>`))[0]).toMatchObject({
      text: `${long}[Number][Symbol]`,
      quality: "low_confidence",
      qualityReason: "Has a number only Word works out and a symbol Spector doesn't know. Open the original to see them.",
    });
  });

  /** A drawing in the text: what its frame says of it, and what's in it. */
  const drawing = (about: string, inside: string) => `<w:r><w:drawing><wp:anchor>${about}<a:graphic><a:graphicData>${inside}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;

  it("leaves a mark for a shape without words: a ring round an answer, a line through a clause", () => {
    const old = (shape: string) => `<w:r><w:pict>${shape}</w:pict></w:r>`;
    expect(read(p(`${r(`${long} Yes `)}${drawing('<wp:docPr id="2" name="Oval 2" descr="Ring"/>', "<wps:wsp/>")}${r("No")}`))[0]).toEqual({
      pageNo: 1,
      text: `${long} Yes [Drawing: Ring]No`,
      textSource: "layer",
      quality: "ok",
      qualityReason: "Has a drawing. Open the original to see it.",
    });
    expect(text(p(r(long) + old('<v:line from="0,9pt" to="90pt,9pt"/>')))).toBe(`${long}[Drawing]`);
    // Not one that's only for show or can't be seen, Word's line across the page, nor a letterhead's.
    for (const none of [
      drawing('<wp:docPr id="2" name="Line 2"><a:extLst><a:ext><adec:decorative val="1"/></a:ext></a:extLst></wp:docPr>', "<wps:wsp/>"),
      drawing("", "<wps:wsp><wps:spPr><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr></wps:wsp>"),
      old('<v:rect filled="f" stroked="f"/>'),
      old('<v:rect style="height:1.5pt" o:hr="t" stroked="f"/>'),
    ])
      expect(read(p(r(long) + none))[0]).toEqual({ pageNo: 1, text: long, textSource: "layer", quality: "ok" });
    const more = { header1: p(old("<v:line/>") + r("REYES LAW")) };
    expect(read({ more, body: `${p(long)}<w:sectPr><w:headerReference w:type="default" r:id="header1"/></w:sectPr>` })[0]).toMatchObject({ text: `${long}\n\nHeader: REYES LAW`, quality: "ok" });
  });

  it("keeps a page's few words when a comment on them is a picture", () => {
    const comments = `<w:comment w:id="1" w:author="Kit Alvarez">${p(picture(6, 4))}</w:comment>`;
    expect(read({ comments, body: p(`${r("Agreed.")}<w:r><w:commentReference w:id="1"/></w:r>`) })).toEqual([
      { pageNo: 1, text: "Agreed.", textSource: "layer", quality: "low_confidence", qualityReason: "Has a picture. Open the original to see it.", unshown: "Comment after “Agreed.”: “[Picture]” (Kit Alvarez)" },
    ]);
  });

  it("reads the words of a drawing pasted from slides", () => {
    const words = ["March 3: brake warning ignored", "March 5: the crash"].map((line) => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`).join("");
    expect(read(p(r("What was known:") + drawing("", `<lc:lockedCanvas><a:sp><a:txSp><a:txBody>${words}</a:txBody></a:txSp></a:sp></lc:lockedCanvas>`)))[0]).toEqual({
      pageNo: 1,
      text: "What was known:\nMarch 3: brake warning ignored\nMarch 5: the crash",
      textSource: "layer",
      quality: "ok",
    });
  });

  it("reads the words in a diagram", () => {
    const diagram = '<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><dgm:relIds r:dm="diagramData1"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    const more = { diagramData1: "<a:t>Bellhaven Holdings</a:t><a:t>Bellhaven Marine</a:t>" };
    expect(read({ more, body: p(diagram) })[0]).toMatchObject({ text: "[Diagram: Bellhaven Holdings; Bellhaven Marine]", quality: "low_confidence", qualityReason: "Has a diagram. Open the original to see it." });
    expect(read(p(diagram))[0]).toMatchObject({ text: "", quality: "unreadable" });
  });

  it("isn't troubled by a picture that's deleted or hidden", () => {
    expect(read(p(`${r(long)}${tracked("del", picture(6, 9))}`))[0]).toEqual({
      pageNo: 1,
      text: long,
      textSource: "layer",
      quality: "ok",
      unshown: "Deleted after “…out here, and to those in Schedule A.”: “[Picture]” (Sam Ortiz, Mar 3, 2026)",
    });
  });
});

describe("files that can't be read", () => {
  const cant = "This Word file couldn't be opened. If it has a password, remove it in Word, then add it again.";

  it("says what to do", () => {
    for (const bytes of [new Uint8Array(), strToU8("not a zip"), zipSync({ "xl/workbook.xml": strToU8("<workbook/>") }), zipSync({ "word/document.xml": strToU8("<w:document><w:body>") })])
      expect(() => readWordPages(bytes)).toThrow(cant);
    expect(() => readWordPages(zipSync({ "word/document.xml": strToU8('<!DOCTYPE x [<!ENTITY a "b">]><w:document/>') }))).toThrow(cant);
  });

  it("isn't brought down by elements thousands deep", () => {
    expect(() => read("<w:sdt><w:sdtContent>".repeat(60_000) + "</w:sdtContent></w:sdt>".repeat(60_000))).toThrow(cant);
  });

  it("refuses one that unzips to too much", () => {
    const big = zipSync({ "word/document.xml": new Uint8Array(31 * 1024 * 1024).fill(32) });
    expect(() => readWordPages(big)).toThrow("This Word file is too large to read. Save it as a PDF in Word, then add that.");
  });

  it("isn't held up, or brought down, by a small file that unzips to a lot", { timeout: 30_000 }, () => {
    const n = 40_000;
    const deletion = `<w:del w:id="1" w:author="S"><w:r><w:delText>x</w:delText></w:r></w:del>${r("y")}`;
    // As many changes, comments that never end and runs as a long file has, each once.
    expect(read(p(deletion.repeat(n)))[0]!.text).toHaveLength(n);
    expect(read(p(Array.from({ length: n }, (_, i) => `<w:commentRangeStart w:id="${i}"/>`).join("") + r("y").repeat(n)))[0]!.text).toHaveLength(n);
    // One run of spaces.
    expect(read(table([r(`a${" ".repeat(1_000_000)}b`), "c"]))[0]).toMatchObject({ quality: "low_confidence", qualityReason: "The page's text was too long to keep in full" });
  });

  // Files of a few KB: one part has tens of thousands of something, and another asks for it tens of thousands of times.
  const note = '<w:footnote w:id="1"><w:p/></w:footnote>';
  const mark = '<w:r><w:footnoteReference w:id="1"/></w:r>';
  const again: [string, () => WordParts][] = [
    ["a number's look, for each paragraph", () => ({ numbering: list(1, level(0, "%1.").replace("</w:lvl>", `<w:rPr>${"<w:em/>".repeat(50_000)}</w:rPr></w:lvl>`)) + num(1, 1), body: numbered("", 1).repeat(20_000) })],
    ["a section's settings, for each note", () => ({ footnotes: note, body: `<w:p>${mark.repeat(20_000)}</w:p><w:sectPr>${"<w:cols/>".repeat(50_000)}</w:sectPr>` })],
    ["a section's settings, for each break", () => ({ body: `<w:p>${TURN.repeat(20_000)}</w:p><w:sectPr>${"<w:cols/>".repeat(50_000)}</w:sectPr>` })],
    ["the open fields, for each mark", () => ({ footnotes: note, body: `<w:p><w:r>${'<w:fldChar w:fldCharType="begin"/><w:fldChar w:fldCharType="separate"/>'.repeat(100_000)}</w:r>${tracked("del", mark.repeat(100_000))}</w:p>` })],
    ["a shape's style, for each picture", () => ({ body: `<w:p><w:r><w:pict><v:shape style="${";".repeat(200_000)}">${"<v:imagedata/>".repeat(50_000)}</v:shape></w:pict></w:r></w:p>` })],
    ["a run's words, for each note's own mark", () => ({ body: `<w:p><w:r>${'<w:t>a</w:t><w:footnoteReference w:customMarkFollows="1"/>'.repeat(40_000)}</w:r></w:p>` })],
    ["a font's name, for each letter", () => ({ body: p(r("a".repeat(200_000), `<w:rFonts w:ascii="Wingdings${" ".repeat(200_000)}"/>`)) })],
    ["a diagram's words, for each text they're in", () => ({ more: { data1: `${"<a:t>".repeat(2000)}${"<a:x/>".repeat(1_000_000)}${"</a:t>".repeat(2000)}` }, body: p('<w:r><w:drawing><dgm:relIds r:dm="data1"/></w:drawing></w:r>') })],
    ["the words before it, for each comment", () => {
      const each = (what: (id: number) => string) => Array.from({ length: 20_000 }, (_, i) => what(i)).join("");
      const range = (end: string) => each((id) => `<w:commentRange${end} w:id="${id}"/>`);
      return { comments: each((id) => `<w:comment w:id="${id}"/>`), body: p(range("Start") + r("word ".repeat(200_000)) + r("and so on") + range("End")) };
    }],
  ];
  it.each(again)("isn't held up by one that asks again and again for %s", { timeout: 30_000 }, (_, parts) => {
    expect(read(parts())[0]!.pageNo).toBe(1);
  });

  const tooLarge = "This Word file is too large to read. Save it as a PDF in Word, then add that.";
  /** Two headers in turn, on a thousand pages each. */
  const sections = Array.from({ length: 2000 }, (_, i) => p("", `<w:sectPr><w:headerReference w:type="default" r:id="header${i % 2}"/></w:sectPr>`)).join("");

  it("refuses one that gets too much out of what it holds", { timeout: 30_000 }, () => {
    const long = "word ".repeat(50_000);
    // Two long headers in turn, a long number before every paragraph, one made of pictures, more tags than any real file.
    expect(() => read({ more: { header0: p(`0 ${long}`), header1: p(`1 ${long}`) }, body: sections })).toThrow(tooLarge);
    expect(() => read({ numbering: list(1, level(0, `${long}%1`)) + num(1, 1), body: numbered("x", 1).repeat(2000) })).toThrow(tooLarge);
    expect(() => read({ numbering: list(1, level(0, "\uf0b7".repeat(10_000))) + num(1, 1), body: numbered("x", 1).repeat(1000) })).toThrow(tooLarge);
    expect(() => read(`<w:p>${"<a/>".repeat(4_000_000)}</w:p>`)).toThrow(tooLarge);
  });

  it("refuses one that gets too much out of what shows no words", { timeout: 30_000 }, () => {
    // What's deleted in a header, cells that say they take 63 columns, or stand beside one of 2,900 pages, a number made of
    // numbers that aren't there.
    expect(() => read({ more: { header0: p((tracked("del", cut("x")) + r("y")).repeat(2000)), header1: p("") }, body: sections })).toThrow(tooLarge);
    expect(() => read(`<w:tbl><w:tr>${'<w:tc><w:tcPr><w:gridSpan w:val="63"/></w:tcPr></w:tc>'.repeat(100_000)}</w:tr></w:tbl>`)).toThrow(tooLarge);
    expect(() => read(`<w:tbl><w:tr><w:tc>${p(`${TURN}${r("x")}`.repeat(2900))}</w:tc>${"<w:tc/>".repeat(10_000)}</w:tr></w:tbl>`)).toThrow(tooLarge);
    expect(() => read({ numbering: list(1, level(0, "%9".repeat(100_000))) + num(1, 1), body: numbered("x", 1).repeat(1000) })).toThrow(tooLarge);
  });

  it("refuses a tag with thousands of attributes, wherever it stands", { timeout: 30_000 }, () => {
    const names = Array.from({ length: 50_000 }, (_, i) => `w:a${i}=""`).join(" ");
    for (const before of ["", 'w:b=">" ', "w:b='\">' "]) {
      const styles = `<!-- " --><w:style w:default="1" w:styleId="A"><w:pPr><w:spacing ${before}${names}/></w:pPr></w:style>`;
      expect(() => read({ styles, body: "<w:p/>".repeat(20_000) })).toThrow(tooLarge);
    }
    // In the text, the same signs are only text.
    expect(text(p("a=1 ".repeat(5000)))).toHaveLength(19_999);
  });

  it("reads an empty file as one blank page", () => {
    expect(read("<w:p/><w:sectPr/>")).toEqual([{ pageNo: 1, text: "", textSource: "none", quality: "blank", qualityReason: "Blank page" }]);
  });
});
