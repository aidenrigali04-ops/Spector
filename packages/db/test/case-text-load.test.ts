import { describe, expect, it } from "vitest";
import { OPINION_COLUMNS, OpinionRows, opinionCopyLine, plainOpinion, slicesOf } from "../scripts/case-text-lib";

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
        { opinionId: 11, clusterId: 1, kind: "020lead", body: 'He said \\ "no", then\nleft.' },
        { opinionId: 12, clusterId: 1, kind: "040dissent", body: "I dissent, respectfully.\nJ." },
        { opinionId: 13, clusterId: 2, kind: "010combined", body: "From Harvard, with a comma, here." },
        { opinionId: 14, clusterId: 3, kind: "010combined", body: "" },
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
    expect(opinionCopyLine({ opinionId: 11, clusterId: 1, kind: "020lead", body: "a\\b\tc\nd" })).toBe("11\t1\t020lead\ta\\\\b\\tc\\nd\n");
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
