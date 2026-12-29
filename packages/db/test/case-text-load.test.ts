import { describe, expect, it } from "vitest";
import { citeCopyLine, OPINION_COLUMNS, OpinionRows, opinionCopyLine, plainOpinion, signalsOf, slicesOf } from "../scripts/case-text-lib";

/** One row of the opinions file: every field quoted, a backslash before a quote or backslash inside one. */
function line(fields: Partial<Record<(typeof OPINION_COLUMNS)[number], string>>): string {
  const all = { date_created: "2022-07-24 12:05:34.084035+00", ...fields };
  return `${OPINION_COLUMNS.map((c) => {
    const v = (all as Record<string, string | undefined>)[c];
    return v === undefined ? "" : `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }).join(",")}\n`;
}
const HEADER = `${OPINION_COLUMNS.join(",")}\n`;
const feedAll = (rows: OpinionRows, text: string, size: number) => {
  const buf = Buffer.from(text, "utf8");
  const out = [];
  for (let i = 0; i < buf.length; i += size) out.push(...rows.feed(buf.subarray(i, i + size)));
  rows.end();
  return out;
};

describe("plainOpinion", () => {
  it("turns block ends into new lines, drops tags and scripts, and reads entities", () => {
    const html = '<opinion type="majority"><p id="b1">Smith &amp; Jones, &#167; 2 &#x2014; held.</p><style>p{}</style><p>The court  <em>affirmed</em>.<br/>So ordered.</p></opinion>';
    expect(plainOpinion(html)).toBe("Smith & Jones, § 2 — held.\nThe court affirmed.\nSo ordered.");
  });

  it("leaves an entity it does not know, and a bad character number, as written", () => {
    expect(plainOpinion("a &bogus; b &#99999999999; c")).toBe("a &bogus; b &#99999999999; c");
  });
});

describe("OpinionRows", () => {
  const text =
    HEADER +
    line({ id: "11", type: "020lead", cluster_id: "1", html_with_citations: '<p>He said \\ "no", then\nleft.</p>', plain_text: "ignored" }) +
    line({ id: "12", type: "040dissent", cluster_id: "1", plain_text: "  I dissent, respectfully.\nJ.  " }) +
    line({ id: "13", type: "010combined", cluster_id: "2", xml_harvard: "<opinion><p>From Harvard, with a comma, here.</p></opinion>" }) +
    line({ id: "14", type: "010combined", cluster_id: "3" });

  it("reads each opinion once whatever size the pieces arrive in, the header aside", () => {
    for (const size of [1, 7, 64, 1 << 20]) {
      const rows = new OpinionRows({ fromStart: true });
      expect(feedAll(rows, text, size), `pieces of ${size}`).toEqual([
        { opinionId: 11, clusterId: 1, kind: "020lead", body: 'He said \\ "no", then\nleft.', signals: 0 },
        { opinionId: 12, clusterId: 1, kind: "040dissent", body: "I dissent, respectfully.\nJ.", signals: 0 },
        { opinionId: 13, clusterId: 2, kind: "010combined", body: "From Harvard, with a comma, here.", signals: 0 },
        { opinionId: 14, clusterId: 3, kind: "010combined", body: "", signals: 0 },
      ]);
      expect(rows.rows).toBe(4);
      expect(rows.bad).toBe(1);
    }
  });

  it("starts at the first whole row of a slice that begins inside one, and drops the row it ends in", () => {
    const start = text.indexOf('"12"') - 20;
    const end = text.indexOf('"14"') + 10;
    const rows = new OpinionRows();
    expect(feedAll(rows, text.slice(start, end), 13).map((r) => r.opinionId)).toEqual([12, 13]);
    expect(rows.bad).toBe(1);
  });

  it("writes an opinion as one line of COPY text", () => {
    expect(opinionCopyLine({ opinionId: 11, clusterId: 1, kind: "020lead", body: "a\\b\tc\nd", signals: 3 })).toBe("11\t1\t020lead\t3\ta\\\\b\\tc\\nd\n");
  });
});

describe("signalsOf", () => {
  it("marks words of negative treatment or caution, and an appeal's words, in any form", () => {
    expect(signalsOf("We affirm the judgment below.")).toBe(0);
    expect(signalsOf("That holding has been questioned, and we decline to follow it.")).toBe(1);
    expect(signalsOf("Smith is OVERRULED.")).toBe(1);
    expect(signalsOf("The judgment is reversed and the order vacated.")).toBe(3);
    // "Reversed" is both an appeal's word and one of the negative search's words.
    expect(signalsOf("Reversal is required.")).toBe(3);
    expect(signalsOf("The issue is whether the vacation home was abandoned.")).toBe(0);
    // No narrower than the live search, which stems its words: "question" and "reversible" count.
    expect(signalsOf("We question whether Smith survives.")).toBe(1);
    expect(signalsOf("That was reversible error.")).toBe(3);
  });
});

describe("plainOpinion and page marks", () => {
  it("drops footnote reference links and page markers, which are not the court's words", () => {
    expect(plainOpinion('<p>The rule is settled<a class="footnote" href="#fn1">1</a> and <span class="star-pagination">*12</span>plain<page-number citation-index="1" label="232">*232</page-number>.</p>')).toBe("The rule is settled and plain.");
  });
});

describe("OpinionRows and markup", () => {
  it("passes over a column that is markup alone, and keeps table cells apart", () => {
    const text =
      line({ id: "21", type: "010combined", cluster_id: "9", html_with_citations: "<p> </p><div></div>", html: "<p>The words are here.</p>" }) +
      line({ id: "22", type: "010combined", cluster_id: "9", html_with_citations: "<table><tr><td>reversed</td><td>and remanded</td></tr></table>" });
    const got = feedAll(new OpinionRows({ fromStart: true }), text, 50);
    expect(got.map((r) => [r.body, r.signals])).toEqual([
      ["The words are here.", 0],
      ["reversed and remanded", 3],
    ]);
  });
});

describe("citeCopyLine", () => {
  it("reads a line of the citation map, quoted or not, and skips the header and damaged lines", () => {
    expect(citeCopyLine('"5","2","100","200"')).toBe("100\t200\n");
    expect(citeCopyLine("5,2,100,200")).toBe("100\t200\n");
    expect(citeCopyLine("id,depth,cited_opinion_id,citing_opinion_id")).toBeNull();
    expect(citeCopyLine("5,2,100")).toBeNull();
    expect(citeCopyLine("5,2,100,100")).toBeNull();
  });
});

describe("slicesOf", () => {
  it("covers the file in overlapping slices and ends on its last byte", () => {
    expect(slicesOf(250, 100, 20)).toEqual([
      { from: 0, to: 119 },
      { from: 100, to: 219 },
      { from: 200, to: 249 },
    ]);
    expect(slicesOf(0, 100, 20)).toEqual([]);
  });
});
