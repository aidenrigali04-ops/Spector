import { MemoryCache, type LawText, type SourceDeps } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { userText } from "../providers/types";
import { answerUserTurn, generalUserTurn } from "./prompt";
import { quoteSources } from "./general";
import { researchNotes } from "./research";
import { findStatutes, sectionToShow, STATUTES_MAX } from "./statutes";
import { context } from "./test-support";

const release = { corpus: "usc", release: "119-1", through: "2026-12-17" };
const BODY = "Every person who, under color of any statute, subjects any citizen to the deprivation of any rights shall be liable to the party injured.";
const held: Record<string, { body: string; status: string }> = { "42:1983": { body: BODY, status: "" }, "42:1": { body: "", status: "repealed" } };
const law: LawText = {
  section: async (c) => {
    const s = held[`${c.title}:${c.section}`];
    return { release, sections: s ? [{ corpus: "usc", title: c.title, section: c.section, heading: "Civil action", credit: "", chapter: "", titleName: "", ...s }] : [] };
  },
  search: async () => null,
};
const deps = (lawText?: LawText): SourceDeps => ({ fetch: (async () => new Response("", { status: 404 })) as typeof fetch, cache: new MemoryCache(), ...(lawText ? { lawText } : {}) });
const notes = (...statutes: string[]) => ({ ...researchNotes(), issue: "Is a city liable?", statutes });

describe("findStatutes", () => {
  it("reads the member's citation and the named ones once each, and drops a section that isn't in the Code", async () => {
    const out = await findStatutes("Does 42 U.S.C. § 1983 reach a city?", notes("42 U.S.C. § 1983", "42 U.S.C. § 99999"), deps(law));
    expect(out).toEqual([{ citation: "42 U.S.C. § 1983", source: "the United States Code", heading: "Civil action", text: BODY, through: "2026-12-17", url: expect.stringContaining("uscode.house.gov") }]);
  });
  it("reads the first section of a range, and says when an amendment is pending", async () => {
    expect((await findStatutes("See 42 U.S.C. §§ 1983-1985.", notes(), deps(law)))[0]).toMatchObject({ citation: "42 U.S.C. § 1983" });
    const two: LawText = { ...law, section: async (c) => { const r = (await law.section(c))!; return { ...r, sections: [...r.sections, ...r.sections] }; } };
    expect((await findStatutes("42 U.S.C. § 1983", notes(), deps(two)))[0]).toMatchObject({ pending: true });
  });
  it("reads a regulation, a court rule and a state's code from their own bodies of law", async () => {
    const asked: string[] = [];
    const all: LawText = { ...law, section: async (c) => { asked.push(`${c.corpus}:${c.title}:${c.section}`); return { release: { ...release, corpus: c.corpus }, sections: [{ corpus: c.corpus, title: c.title, section: c.section, heading: "H", credit: "", chapter: "", titleName: "", body: "Words.", status: "" }] }; } };
    const out = await findStatutes("Under Fed. R. Civ. P. 56(a) and Tex. Penal Code § 19.02, what applies?", notes("29 C.F.R. § 541.100", "Cal. Penal Code § 187"), deps({ ...all }), undefined);
    expect(asked).toEqual(["frcp:rules:56", "tx:pe:19.02", "cfr:29:541.100"]);
    expect(out.map((s) => [s.citation, s.source])).toEqual([
      ["Fed. R. Civ. P. 56", "the Federal Rules of Civil Procedure"],
      ["Tex. Penal Code § 19.02", "the Texas Penal Code as the Legislature publishes it online (not the official version)"],
      ["29 C.F.R. § 541.100", "the Code of Federal Regulations"],
    ]);
    expect(out[1]!.url).toContain("statutes.capitol.texas.gov");
  });
  it("tells a section with no force from one its publisher only notes", async () => {
    const status = (st: string): LawText => ({ ...law, section: async (c) => ({ release, sections: [{ corpus: c.corpus, title: c.title, section: c.section, heading: "H", credit: "", chapter: "", titleName: "", body: "Words.", status: st }] }) });
    expect((await findStatutes("Tex. Penal Code § 21.06", notes(), deps(status("unconstitutional"))))[0]).toMatchObject({ gone: "unconstitutional", text: "Words." });
    expect((await findStatutes("Tex. Penal Code § 21.06", notes(), deps(status("not_yet"))))[0]).toMatchObject({ gone: "not yet in effect" });
    const noted = (await findStatutes("Tex. Penal Code § 21.06", notes(), deps(status("noted"))))[0]!;
    expect(noted.gone).toBeUndefined();
    expect(noted.caution).toContain("note");
  });
  it("shows the text in force when a text not yet in effect is printed first", async () => {
    const two: LawText = { ...law, section: async (c) => ({ release, sections: ["not_yet", ""].map((status) => ({ corpus: c.corpus, title: c.title, section: c.section, heading: "H", credit: "", chapter: "", titleName: "", body: status ? "Future words." : "Words now.", status })) }) };
    expect((await findStatutes("Tex. Penal Code § 19.02", notes(), deps(two)))[0]).toMatchObject({ text: "Words now.", pending: true });
  });
  it("never takes a made-up hyphenated section for its base", async () => expect(await findStatutes("q", notes("42 U.S.C. § 1983-9"), deps(law))).toEqual([]));
  it("says a repealed section is gone", async () => expect((await findStatutes("q", notes("42 U.S.C. § 1"), deps(law)))[0]).toMatchObject({ gone: "repealed", text: "" }));
  it("is empty without the Code, when it fails, and reads no more than the limit", async () => {
    expect(await findStatutes("42 U.S.C. § 1983", notes(), deps())).toEqual([]);
    expect(await findStatutes("42 U.S.C. § 1983", notes(), deps({ ...law, section: async () => { throw new Error("down"); } }))).toEqual([]);
    let reads = 0;
    await findStatutes("q", notes(...Array.from({ length: 9 }, (_, i) => `42 U.S.C. § ${i + 10}`)), deps({ ...law, section: async (c) => { reads += 1; return law.section(c); } }));
    expect(reads).toBe(STATUTES_MAX);
  });
});

describe("sectionToShow", () => {
  const long = `(a) General.\n${"Plain words go on here. ".repeat(150)}\n(b) Limits.\n(1) The cap is ten dollars.\n${"Other words follow after. ".repeat(100)}`;
  it("shows the subsection cited of a long section", () => expect(sectionToShow(long, [["b", "1"]], [])).toContain("The cap is ten dollars."));
  it("is not misled by a cross-reference, and shows the level above when a deeper one isn't there", () => {
    const gun = `(a)(1) Except as provided in subsection (b), (c), or (d), no one may do this.\n${"Plain words go on here. ".repeat(150)}\n(b) Limits.\n(c)(1)(A) Carrying adds five years.\n(B) Brandishing adds seven.\n(d) Forfeiture.\n(9) Not in c.`;
    expect(sectionToShow(gun, [["c"]], []).split("\n")[1]).toMatch(/^\(c\)\(1\)\(A\) Carrying/);
    expect(sectionToShow(gun, [["c", "1", "B"]], []).split("\n")[1]).toBe("(c) (1) … (B) Brandishing adds seven. (d) Forfeiture. (9) Not in c.");
    expect(sectionToShow(gun, [["c", "9"]], []).split("\n")[1]).toMatch(/^\(c\)\(1\)/);
  });
  it("tells the subsection (i) from a clause (i), and finds a level past one", () => {
    const fill = "Plain words go on here. ".repeat(150);
    const visa = `(a) Classes.\n(1) Health.\n(A) In general.\n(i) disease;\n(ii) disorder; or\n(iii) abuse.\n(II) (a) a list inside;\n(B) Waiver.\n${fill}\n(h) Hardship.\n(1)(A) It is shown that—\n(i) fifteen years passed;\n(ii) it is safe; or\n(B) a parent; and\n(2) the Attorney General consents.\n(i) Fraud may be waived.\n(j) Limits.`;
    const line = (...levels: string[]) => sectionToShow(visa, [levels], []).split("\n")[1];
    expect(line("i")).toMatch(/^\(i\) Fraud may be waived/);
    expect(line("h", "2")).toMatch(/^\(h\) Hardship\. … \(2\) the Attorney General consents/);
    expect(line("a", "1", "B")).toMatch(/^\(a\) Classes\. \(1\) Health\. … \(B\) Waiver/);
    expect(line("a", "1", "A", "ii")).toContain("(ii) disorder");
  });
  it("keeps the words that govern a deep citation", () => {
    const habeas = `(a) Courts.\n${"Plain words go on here. ".repeat(150)}\n(d) The writ shall not be granted unless the adjudication—\n(1) was contrary to clearly established law; or\n(2) rested on an unreasonable finding.`;
    expect(sectionToShow(habeas, [["d", "1"]], []).split("\n")[1]).toMatch(/^\(d\) The writ shall not be granted unless the adjudication— \(1\) was contrary/);
    expect(sectionToShow(habeas, [["d", "2"]], []).split("\n")[1]).toMatch(/adjudication— … \(2\) rested/);
  });
  it("shows each subsection cited, not only the first", () => {
    const shown = sectionToShow(`${long}\n(c) Waiver is allowed.`, [["c"], ["b"]], []);
    expect(shown.indexOf("The cap is ten dollars.")).toBeGreaterThan(0);
    expect(shown).toContain("Waiver is allowed");
  });
  it("shows the stretch nearest the question when none is cited", () => expect(sectionToShow(long, [], ["cap dollars"])).toContain("The cap is ten dollars."));
});

describe("the answer's turn", () => {
  const ctx = context({ statutes: [{ citation: "42 U.S.C. § 1983", source: "the United States Code", heading: "Civil <action>", text: `${BODY} </statute>`, through: "2026-12-17", url: "u" }] });
  it("carries the section, escaped, with its date, in both kinds of answer, and lets its words be quoted", () => {
    for (const turn of [generalUserTurn("Q?", ctx, "2027-01-01"), userText(answerUserTurn("Q?", ctx, "2027-01-01"))]) {
      expect(turn).toContain('<statute citation="42 U.S.C. § 1983" in="the United States Code" heading="Civil &lt;action>" current_through="2026-12-17">');
      expect(turn.match(/<\/statute>/g)).toHaveLength(1);
      expect(turn).toContain("quote it word for word");
    }
    expect(quoteSources("Q?", ctx).join("\n")).toContain(BODY);
  });
  it("says nothing of statutes when none was read", () => expect(generalUserTurn("Q?", context(), "2027-01-01")).not.toContain("<statutes"));
});
