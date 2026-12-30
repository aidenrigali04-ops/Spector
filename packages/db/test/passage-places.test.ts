import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, seedTestFirm, type TestPg } from "./harness";
import { SEED } from "../src";

/**
 * A place in a page's text, as the browser counts it (an emoji, or any character past U+FFFF, is two) and as Postgres
 * does (it's one). JavaScript's own strings say what's right.
 */
let pg: TestPg;
const TEXTS = [
  "Plain words, a café and §12.",
  "\u{1F44D}",
  "\u{1F44D}\u{1F3FD} first, then words, then \u{1F6A2}\u{1F6A2} and an end \u{1F389}",
  "Lines\nof \u{1D538}\u{1D539}\ttext\u{10FFFF} up to the last\u{10000}",
  "\uFFFD and \uE000 are one each \u{1F468}\u200D\u{1F469}\u200D\u{1F467}.",
];

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
}, 120_000);

describe("a place in a page's text", () => {
  it("goes from the browser's count to Postgres's and back, at every character", async () => {
    for (const text of TEXTS) {
      // Each character's start, and the end of the text.
      const shown = [...text].reduce<number[]>((at, ch) => [...at, at.at(-1)! + ch.length], [0]);
      const { rows } = await pg.query<{ place: number; back: number }>(
        `select private.text_place($1, n) as place, private.shown_place($1, private.text_place($1, n)) as back
         from unnest($2::integer[]) with ordinality u (n, i) order by i`,
        [text, shown],
      );
      expect(rows.map((r) => r.place)).toEqual(shown.map((_, i) => i));
      expect(rows.map((r) => r.back)).toEqual(shown);
    }
  });

  it("inside such a character is its start, past the end stays past it, and none is none", async () => {
    const at = async (text: string, n: number | null) => (await pg.query<{ p: number | null }>("select private.text_place($1, $2::integer) as p", [text, n])).rows[0]!.p;
    expect(await at("a\u{1F389}b", 2)).toBe(1);
    expect(await at("a\u{1F389}b", 5)).toBe(4);
    expect(await at("a\u{1F389}b", null)).toBeNull();
    expect(await at("ab", 9)).toBe(9);
  });

  it("is asked for only by the database's own functions", async () => {
    const code = await asUser(pg, SEED.people.dana, (tx) =>
      tx.query("select private.text_place('a', 1)").then(
        () => "ok",
        (e: { code?: string }) => e.code,
      ),
    );
    expect(code).toBe("42501");
  });
});
