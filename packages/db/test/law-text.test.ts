import { beforeAll, describe, expect, it } from "vitest";
import { PostgresLawText, serverQueryable } from "../src";
import { flChapters, flEdition, flNoteStatus, flSections, flTitles, type NyNode, nyLawName, nyNoteStatus, nySections, TX_CHAPTER_FILE, txNoteStatus, txSections } from "../scripts/law-text-lib";
import { caHeadings, camlBodyText, caOperative, caRows, caSectionListed, courtRules, datFields, ecfrDate, ecfrSections, lawBodyText, releaseInWords, uscReleaseUrl, uscSections } from "../scripts/law-text-lib";
import { asAnon, asUser, createTestDb, createUser, type TestPg, testSpectorDb } from "./harness";

/** The text of the law (migration 20270101000100): public law, the server's alone. */

const TABLES = ["law_sections", "law_text_releases"] as const;
const USER = "0000ee14-0000-4000-8000-000000000001";
const INSERTS: Record<(typeof TABLES)[number], string> = {
  law_sections: "insert into public.law_sections (corpus, title, section, body) values ('usc', '99', '1', 'x')",
  law_text_releases: "insert into public.law_text_releases (corpus, release, through, sections) values ('cfr', 'x', '2026-01-01', 0)",
};
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string }) => e.code ?? "error",
  );

// A title as the Law Revision Counsel's XML writes one: constructed, in the file's own shapes.
const TITLE = `<?xml version="1.0" encoding="UTF-8"?>
<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="/us/usc/t42">
<main>
<title id="t" identifier="/us/usc/t42"><num value="42">Title 42—</num><heading>THE PUBLIC HEALTH AND WELFARE</heading>
<chapter id="c" identifier="/us/usc/t42/ch21"><num value="21">CHAPTER 21—</num><heading>CIVIL RIGHTS</heading>
<section id="a" identifier="/us/usc/t42/s1983"><num value="1983">§ 1983.</num><heading> Civil action for deprivation of rights</heading><content>
<p class="indent0">Every person who, under color of any statute, subjects any citizen to the deprivation of any rights secured by the Constitution &amp; laws, shall be liable to the party injured.</p>
</content><sourceCredit id="sc">(R.S. § 1979; <ref href="/us/pl/96/170/s1">Pub. L. 96–170, § 1</ref>, <date date="1979-12-29">Dec. 29, 1979</date>, 93 Stat. 1284.)</sourceCredit>
<notes type="uscNote"><note topic="amendments"><heading>Amendments</heading><p>1996—Pub. L. 104–317 inserted words.</p>
<quotedContent><section><num>SEC. 2.</num><heading>A section of the act, quoted in a note</heading><content>It is not a section of the Code.</content></section></quotedContent></note></notes>
</section>
<section id="b" identifier="/us/usc/t42/s2000e–2"><num value="2000e–2">§ 2000e–2.</num><heading> Unlawful employment practices</heading>
<subsection id="b1" identifier="/us/usc/t42/s2000e–2/a"><num value="a">(a)</num><heading> Employer practices</heading><chapeau> It shall be an unlawful employment practice for an employer—</chapeau>
<paragraph id="b2"><num value="1">(1)</num><content> to fail or refuse to hire any individual because of race;<ref class="footnoteRef" idref="fn1">1</ref><footnote id="fn1"><num>1</num> So in original.</footnote> or</content></paragraph>
<paragraph id="b3"><num value="2">(2)</num><content> to limit, segregate, or classify his employees.</content></paragraph>
</subsection>
<sourceCredit>(Pub. L. 88–352, title VII, § 703, July 2, 1964, 78 Stat. 255.)</sourceCredit>
</section>
<section id="d" identifier="/us/usc/t42/s1984" status="omitted"><num value="1984">§ 1984.</num><heading> Omitted</heading>
<notes type="uscNote"><note topic="codification"><p>Section was omitted from the Code.</p></note></notes>
</section>
</chapter>
</title>
</main>
</uscDoc>`;

describe("a title's XML as rows", () => {
  const rows = [...uscSections(TITLE)];

  it("gives each section of the Code, and not a section an act's note quotes", () => {
    expect(rows.map((r) => `${r.title} § ${r.section}`)).toEqual(["42 § 1983", "42 § 2000e-2", "42 § 1984"]);
    expect(rows.every((r) => r.n === 0 && r.chapter === "CHAPTER 21—CIVIL RIGHTS" && r.titleName === "THE PUBLIC HEALTH AND WELFARE")).toBe(true);
  });

  it("keeps the law's words and the credit, and leaves the notes out", () => {
    expect(rows[0]).toMatchObject({
      heading: "Civil action for deprivation of rights",
      body: "Every person who, under color of any statute, subjects any citizen to the deprivation of any rights secured by the Constitution & laws, shall be liable to the party injured.",
      credit: "(R.S. § 1979; Pub. L. 96–170, § 1, Dec. 29, 1979, 93 Stat. 1284.)",
      status: "",
    });
  });

  it("writes one provision to a line with its number, and drops a footnote's mark", () => {
    expect(rows[1]!.body).toBe(
      ["(a) Employer practices", "It shall be an unlawful employment practice for an employer—", "(1) to fail or refuse to hire any individual because of race; or", "(2) to limit, segregate, or classify his employees."].join("\n"),
    );
  });

  it("keeps a section that is no longer there, with its status and no words", () => {
    expect(rows[2]).toMatchObject({ section: "1984", heading: "Omitted", status: "omitted", body: "" });
  });

  it("numbers a second text of one section", () => {
    const twice = TITLE.replace("</chapter>", '<section identifier="/us/usc/t42/s1983"><num value="1983">§ 1983.</num><heading> Later text</heading><content><p>From 2028.</p></content></section></chapter>');
    expect([...uscSections(twice)].filter((r) => r.section === "1983").map((r) => [r.n, r.heading])).toEqual([[0, "Civil action for deprivation of rights"], [1, "Later text"]]);
  });

  it("gives each of the sections printed together", () => {
    const together = TITLE.replace("</chapter>", '<section identifier="/us/usc/t42/s3 /us/usc/t42/s4" status="repealed"><num value="3, 4">§§ 3, 4.</num><heading> Repealed. July 1, 1944, ch. 373</heading></section></chapter>');
    expect([...uscSections(together)].filter((r) => r.status === "repealed").map((r) => [r.section, r.heading, r.body])).toEqual([
      ["3", "Repealed. July 1, 1944, ch. 373", ""],
      ["4", "Repealed. July 1, 1944, ch. 373", ""],
    ]);
  });

  it("reads a table's rows and a numbered entity", () => {
    expect(lawBodyText("<p>Rate&#8212;</p><table><tr><td>First</td><td>10%</td></tr><tr><td>Then</td><td>20%</td></tr></table>")).toBe("Rate—\nFirst 10%\nThen 20%");
  });

  it("names a release point's file and says it in words", () => {
    expect(uscReleaseUrl("119-162not155")).toBe("https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip");
    expect(releaseInWords("119-162not155")).toBe("Public Law 119-162, except Public Law 119-155");
    expect(releaseInWords("119-73")).toBe("Public Law 119-73");
    expect(() => uscReleaseUrl("../etc")).toThrow();
  });
});

// A title of the eCFR as GovInfo's XML writes one: constructed, in the file's own shapes.
const ECFR = `<?xml version="1.0" encoding="UTF-8" ?>
<DLPSTEXTCLASS><TEXT><BODY><ECFRBRWS>
<AMDDATE>Dec. 9, 2026
</AMDDATE>
<DIV1 N="1" NODE="29:1" TYPE="TITLE">
<HEAD>Title 29—Labor--Volume 1</HEAD>
<DIV5 N="1604" NODE="29:4.1.4.1.5" TYPE="PART">
<HEAD>PART 1604—GUIDELINES ON DISCRIMINATION BECAUSE OF SEX
</HEAD>
<AUTH><HED>Authority:</HED><PSPACE>42 U.S.C. 2000e-12.</PSPACE></AUTH>
<DIV8 N="§ 1604.11" NODE="29:4.1.4.1.5.0.21.11" TYPE="SECTION">
<HEAD>§ 1604.11   Sexual harassment.</HEAD>
<P>(a) Harassment on the basis of sex is a violation of section 703 of title VII. 
<SU>1</SU>
<FTREF/> Unwelcome sexual advances constitute sexual harassment.
</P>
<FTNT>
<P>
<SU>1</SU> The principles involved here continue to apply to race.</P></FTNT>
<P>(b) The Commission will look at the record as a whole &amp; at the totality of the circumstances.
</P>
<CITA TYPE="N">[45 FR 74677, Nov. 10, 1980, as amended at 64 FR 58334, Oct. 29, 1999] 
</CITA>
</DIV8>
<DIV8 N="§ 1604.12" NODE="29:4.1.4.1.5.0.21.12" TYPE="SECTION">
<HEAD>§ 1604.12   [Reserved]</HEAD>
</DIV8>
<DIV8 N="§ 1604.21" NODE="29:4.1.4.1.5.0.21.21" TYPE="SECTION">
<HEAD>§ 1604.21   xxx</HEAD>
<XREF>See § 1604.11.</XREF>
</DIV8>
<DIV8 N="§§ 1604.13-1604.20" NODE="29:4.1.4.1.5.0.21.13" TYPE="SECTION">
<HEAD>§§ 1604.13-1604.20   [Reserved]</HEAD>
</DIV8>
</DIV5>
</DIV1>
<AMDDATE>Dec. 29, 2026
</AMDDATE>
</ECFRBRWS></BODY></TEXT></DLPSTEXTCLASS>`;

describe("a title of the eCFR as rows", () => {
  const { through, rows } = ecfrSections(ECFR);

  it("gives each section with its part and the title's name, and the latest date the file is amended through", () => {
    expect(through).toBe("2026-12-29");
    expect(rows.map((r) => [r.title, r.section, r.status])).toEqual([["29", "1604.11", ""], ["29", "1604.12", "reserved"], ["29", "1604.21", "transferred"]]);
    expect(rows[0]).toMatchObject({ heading: "Sexual harassment.", chapter: "PART 1604—GUIDELINES ON DISCRIMINATION BECAUSE OF SEX", titleName: "Labor", credit: "[45 FR 74677, Nov. 10, 1980, as amended at 64 FR 58334, Oct. 29, 1999]" });
  });

  it("keeps the rule's words a paragraph to a line, without the footnote, its mark or the source note", () => {
    expect(rows[0]!.body).toBe(
      ["(a) Harassment on the basis of sex is a violation of section 703 of title VII. Unwelcome sexual advances constitute sexual harassment.", "(b) The Commission will look at the record as a whole & at the totality of the circumstances."].join("\n"),
    );
    expect(rows[1]!.body).toBe("");
  });

  it("reads a date as the eCFR writes one", () => {
    expect(ecfrDate("Sept. 27, 2019")).toBe("2019-09-27");
    expect(ecfrDate("May 5, 2026")).toBe("2026-05-05");
    expect(ecfrDate("soon")).toBe("");
  });
});

// An appendix title as the Law Revision Counsel's XML writes the court rules: constructed, in the file's shapes.
const RULES = `<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="/us/usc/t28a"><main><appendix identifier="/us/usc/t28a">
<courtRules identifier="/us/usc/t28a/courtRules/Civil"><heading>FEDERAL RULES OF CIVIL PROCEDURE</heading>
<courtRule identifier="/us/usc/t28a/courtRules/Civil/rule12"><num value="12">Rule 12.</num><heading> Defenses and Objections</heading>
<subsection identifier="/us/usc/t28a/courtRules/Civil/rule12/b"><num value="b">(b)</num><heading> How to Present Defenses.</heading><chapeau> A party may assert the following defenses by motion:</chapeau>
<paragraph><num value="6">(6)</num><content> failure to state a claim upon which relief can be granted; and</content></paragraph></subsection>
<sourceCredit>(As amended Dec. 27, 1946, eff. Mar. 19, 1948.)</sourceCredit>
<notes><note><heading>Notes of Advisory Committee</heading><p>A note, not the rule.</p></note></notes>
</courtRule>
<courtRule identifier="/us/usc/t28a/courtRules/Civil/rule74"><num value="74">Rule 74.</num><heading> [Abrogated (Apr. 11, 1997, eff. Dec. 1, 1997).]</heading></courtRule>
<courtRule identifier="/us/usc/t28a/courtRules/Civil/rule12"><num value="12">Rule 12.</num><heading> A supplemental rule of the same number</heading><content>Not the civil rule.</content></courtRule>
<courtRule identifier="/us/usc/t28a/courtRules/Civil/ruleA"><num value="A">Rule A.</num><heading> Scope of Rules</heading><content>Admiralty.</content></courtRule>
</courtRules>
<courtRules identifier="/us/usc/t28a/courtRules/Evid"><heading>FEDERAL RULES OF EVIDENCE</heading>
<courtRule identifier="/us/usc/t28a/courtRules/Evid/rule702"><num value="702">Rule 702.</num><heading> Testimony by Expert Witnesses</heading><content><p>A witness who is qualified as an expert may testify.</p></content></courtRule>
</courtRules></appendix></main></uscDoc>`;

describe("the court rules in an appendix title", () => {
  it("gives each numbered rule once, under its set, without the committee's notes", () => {
    const rows = [...courtRules(RULES, "usc28a.xml")];
    expect(rows.map((r) => [r.corpus, r.title, r.section, r.status])).toEqual([["frcp", "rules", "12", ""], ["frcp", "rules", "74", "abrogated"], ["fre", "rules", "702", ""]]);
    expect(rows[0]).toMatchObject({ heading: "Defenses and Objections", titleName: "FEDERAL RULES OF CIVIL PROCEDURE", credit: "(As amended Dec. 27, 1946, eff. Mar. 19, 1948.)" });
    expect(rows[0]!.body).toBe(["(b) How to Present Defenses.", "A party may assert the following defenses by motion:", "(6) failure to state a claim upon which relief can be granted; and"].join("\n"));
    expect(rows[1]!.body).toBe("");
  });

  it("reads every rule of title 11's appendix as a bankruptcy rule", () => {
    const xml = '<courtRule identifier="/us/usc/ptVII/rule7001"><num value="7001">Rule 7001.</num><heading> Types of Adversary Proceedings</heading><content>An adversary proceeding is governed by the rules in this Part VII.</content></courtRule>';
    expect([...courtRules(xml, "usc11a.xml")].map((r) => [r.corpus, r.section, r.titleName])).toEqual([["frbp", "7001", "FEDERAL RULES OF BANKRUPTCY PROCEDURE"]]);
    expect([...courtRules(xml, "usc28a.xml")]).toEqual([]);
  });
});

describe("California's codes from the Legislature's data file", () => {
  // Constructed lines in the shapes of LAW_SECTION_TBL.dat and LAW_TOC_TBL.dat.
  const line = (id: string, code: string, num: string, effective: string, lob: string, active = "Y") =>
    [`\`${id}\``, `\`${code}\``, `\`${num}\``, "`2024`", "`444`", "`1`", effective, "`id_x`", "NULL", "`6.`", "`2.`", "`2.`", "`1.`", "`Amended by Stats. 2024, Ch. 444, Sec. 1.   (SB 577)`", lob, `\`${active}\``, "`LEG_ESI`", "2026-12-05 01:00:03"].join("\t");
  const codes = new Set(["ccp", "pen"]);

  it("reads a line's fields, a section's words and the headings", () => {
    expect(datFields("`CCP`\tNULL\t`6.`\t2026-12-05")).toEqual(["CCP", "", "6.", "2026-12-05"]);
    expect(camlBodyText('<caml:Content xmlns:caml="x"><p>(a)<span class="EnSpace"/>Murder is the unlawful\n\t\t killing of a human being.</p><p>(b)<span class="EnSpace"/>(1)<span class="EnSpace"/>The person&#8217;s act.</p></caml:Content>')).toBe("(a) Murder is the unlawful killing of a human being.\n(b) (1) The person’s act.");
    const toc = ["`CCP`", "NULL", "`6.`", "`2.`", "`2.`", "`1.`", "`ARTICLE 1. General Provisions [425.10. - 425.18.]`", "`Y`"].join("\t");
    expect([...caHeadings([toc])]).toEqual([["ccp||6.|2.|2.|1.", [{ name: "ARTICLE 1. General Provisions", from: 425.1, to: 425.18 }]]]);
    expect(caOperative({ effective: "2025-01-01 00:00:00", history: "Amended by Stats. 2024, Ch. 1.   Effective January 1, 2025.   Operative January 1, 2029, by its own provisions." })).toBe("2029-01-01");
    expect(caOperative({ effective: "2025-07-29 00:00:00", history: "Conditionally operative on or after July 1, 2026." })).toBe("9999-12-31");
    expect(caOperative({ effective: "2025-01-01 00:00:00", history: "Amended by Stats. 2024." })).toBe("2025-01-01");
    const bracketed = ["`CIV`", "`4.`", "NULL", "`1.`", "`2.`", "`1.`", "`ARTICLE 1. Damages for Breach of Contract [[3300.] - 3322.]`", "`Y`"].join("\t");
    expect([...caHeadings([bracketed]).values()][0]).toEqual([{ name: "ARTICLE 1. Damages for Breach of Contract", from: 3300, to: 3322 }]);
  });

  it("keeps numbered sections in force of the codes, and both texts of a section printed twice, the earlier first", () => {
    const listed = [
      line("a", "CCP", "425.16.", "2026-07-01 00:00:00", "later.lob"),
      line("b", "CCP", "425.16.", "2025-01-01 00:00:00", "now.lob"),
      line("c", "PEN", "187.", "2024-01-01 00:00:00", "pen.lob"),
      line("d", "CONS", "SEC. 2.", "2024-01-01 00:00:00", "cons.lob"),
      line("e", "PEN", "188.", "2024-01-01 00:00:00", "gone.lob", "N"),
      line("f", "CCP", "437c.", "2024-01-01 00:00:00", "sj.lob"),
      line("g", "PEN", "[370.]", "2024-01-01 00:00:00", "bracket.lob"),
      line("h", "PEN", "1203.1ab.", "2024-01-01 00:00:00", "two.lob"),
    ].map((l) => caSectionListed(l, codes));
    expect(listed.map((s) => s && `${s.code} ${s.section}`)).toEqual(["ccp 425.16", "ccp 425.16", "pen 187", null, null, "ccp 437c", "pen 370", "pen 1203.1ab"]);
    const headings = new Map([["ccp||6.|2.|2.|1.", [{ name: "ARTICLE 9. Elsewhere", from: 1, to: 2 }, { name: "ARTICLE 1. General Provisions", from: 425.1, to: 437 }]]]);
    const names = new Map([["ccp", "Code of Civil Procedure"], ["pen", "Penal Code"]]);
    const rows = caRows(listed.filter((s) => s !== null), headings, names, (lob) => `<p>${lob}</p>`);
    expect(rows.map((r) => [r.corpus, r.title, r.section, r.n, r.body])).toEqual([
      ["ca", "ccp", "425.16", 0, "now.lob"],
      ["ca", "ccp", "425.16", 1, "later.lob"],
      ["ca", "ccp", "437c", 0, "sj.lob"],
      ["ca", "pen", "187", 0, "pen.lob"],
      ["ca", "pen", "370", 0, "bracket.lob"],
      ["ca", "pen", "1203.1ab", 0, "two.lob"],
    ]);
    expect(rows[0]).toMatchObject({ chapter: "ARTICLE 1. General Provisions", titleName: "Code of Civil Procedure", heading: "", credit: "Amended by Stats. 2024, Ch. 444, Sec. 1. (SB 577)" });
  });
});

describe("Texas's codes from the Legislature's chapter files", () => {
  // A constructed chapter in the shape of the Legislature's files.
  const link = (n: string, rest: string) => `<a target="_blank" href="https://statutes.capitol.texas.gov/Docs/PE/htm/PE.19.htm#${n}" style="color:inherit;font-weight:bold;">Sec. ${n}.  ${rest}</a>`;
  const anchor = (n: string) => `<p class="left"><a name="${n}"></a><a name="62070.53391"></a></p>`;
  const html = `<html><head><title>PENAL CODE  CHAPTER 19. CRIMINAL HOMICIDE</title></head><body><pre>
<p class="center">PENAL CODE</p><br /><p class="center">CHAPTER 19. CRIMINAL HOMICIDE</p><br />${anchor("19.01")}<p style="text-indent:7ex;" class="left">${link("19.01", "TYPES OF CRIMINAL HOMICIDE.")}  (a)  A person commits criminal homicide.</p><p style="text-indent:7ex;" class="left">(b)  Criminal homicide is murder, see Section <a target="_blank" href="x">19.02</a>.</p>
<p class="left">Acts 1973, 63rd Leg., p. 883, ch. 399, Sec. 1, eff. Jan. 1, 1974.</p>
<p class="center">SUBCHAPTER B. MORE</p>${anchor("19.06")}<p class="center">Section 19.06 was declared unconstitutional by a court.</p><br /><p style="text-indent:7ex;" class="left">${link("19.06", "AN OFFENSE.")}  A person commits an offense.</p>
<p class="left">Added by Acts 2003, 78th Leg., ch. 822, Sec. 2.03, eff. Sept. 1, 2003.</p>
${anchor("19.07")}<p class="center">Text of section effective until April 01, 2027</p><br /><p style="text-indent:7ex;" class="left">${link("19.07", "FIRST TEXT.")}  Now.</p>
${anchor("19.07")}<p class="center">Text of section effective on April 01, 2027</p><br /><p style="text-indent:7ex;" class="left">${link("19.07", "SECOND TEXT.")}  Later.</p></pre></body></html>`;

  it("gives each section its number, heading, words and credit, and keeps a publisher's note", () => {
    const rows = txSections(html, "pe", "Penal Code", "2027-01-02");
    expect(rows.map((r) => [r.section, r.n, r.heading, r.status, r.body])).toEqual([
      ["19.01", 0, "TYPES OF CRIMINAL HOMICIDE", "", "(a) A person commits criminal homicide.\n(b) Criminal homicide is murder, see Section 19.02."],
      ["19.06", 0, "AN OFFENSE", "unconstitutional", "A person commits an offense."],
      ["19.07", 0, "FIRST TEXT", "", "Now."],
      ["19.07", 1, "SECOND TEXT", "not_yet", "Later."],
    ]);
    expect(rows[0]).toMatchObject({ corpus: "tx", title: "pe", chapter: "CHAPTER 19. CRIMINAL HOMICIDE", titleName: "Penal Code", credit: "Acts 1973, 63rd Leg., p. 883, ch. 399, Sec. 1, eff. Jan. 1, 1974." });
    expect(rows[1]!.credit).toBe("Section 19.06 was declared unconstitutional by a court. || Added by Acts 2003, 78th Leg., ch. 822, Sec. 2.03, eff. Sept. 1, 2003.");
  });

  it("reads what a note says, and keeps a note inside a section with its words", () => {
    expect(txNoteStatus("Without reference to the amendment of this section, this section was repealed by Acts 2021, 87th Leg., R.S., Ch. 809, Sec. 26(10), eff. September 1, 2021.", "2027-01-02")).toBe("repealed");
    expect(txNoteStatus("Without reference to the amendment of this article, the proviso in this article was repealed by Acts 1981.", "2027-01-02")).toBe("noted");
    expect(txNoteStatus("Without reference to the amendment of this article, this article was repealed by Acts 2025, eff. April 1, 2027.", "2027-01-02")).toBe("noted");
    expect(txNoteStatus("Text of article effective until April 01, 2027", "2027-01-02")).toBe("");
    expect(txNoteStatus("Text of article effective on April 01, 2027", "2027-04-02")).toBe("");
    expect(txNoteStatus("Text of section as added by Acts 2025, 89th Leg., R.S., Ch. 19 (S.B. 1809), Sec. 1", "2027-01-02")).toBe("");
    const inner = `${anchor("19.08")}<p style="text-indent:7ex;" class="left">${link("19.08", "TWO TEXTS OF ONE LEVEL.")}  (a)  First.</p><p class="center">Text of subsection effective until April 01, 2027</p><p style="text-indent:7ex;" class="left">(b)  Old.</p><p class="center">Text of subsection effective on April 01, 2027</p><p style="text-indent:7ex;" class="left">(b)  New.</p>
<p class="left">Subsec. (b) amended by Acts 2025, 89th Leg., ch. 1.</p><p class="center">SUBCHAPTER C. NEXT</p>`;
    const [row] = txSections(inner, "pe", "Penal Code", "2027-01-02");
    expect(row).toMatchObject({ status: "noted", credit: "Subsec. (b) amended by Acts 2025, 89th Leg., ch. 1.", body: "(a) First.\n[Text of subsection effective until April 01, 2027]\n(b) Old.\n[Text of subsection effective on April 01, 2027]\n(b) New." });
  });

  it("reads a chapter's own file and no earlier copy left beside it", () => {
    expect(["pe.19.htm", "CR.42A.htm", "pe.22_old.htm", "cr.17 - Copy.htm", "cr.17-old.htm"].filter((f) => TX_CHAPTER_FILE.test(f))).toEqual(["pe.19.htm", "CR.42A.htm"]);
  });
});

let pg: TestPg;
let law: PostgresLawText;

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "law-text@example.com");
  law = new PostgresLawText(serverQueryable(testSpectorDb(pg)));
  const rows = [
    ...uscSections(TITLE),
    { title: "42", section: "1988", n: 0, heading: "Proceedings in vindication of civil rights", body: "(b) Attorney’s fees\nIn any action to enforce section 1983 of this title, the court may allow the prevailing party a reasonable attorney’s fee.", credit: "", status: "", chapter: "CHAPTER 21—CIVIL RIGHTS", titleName: "THE PUBLIC HEALTH AND WELFARE" },
    { title: "28", section: "1331", n: 0, heading: "Federal question", body: "The district courts shall have original jurisdiction of all civil actions arising under the Constitution, laws, or treaties of the United States.", credit: "", status: "", chapter: "CHAPTER 85—DISTRICT COURTS; JURISDICTION", titleName: "JUDICIARY AND JUDICIAL PROCEDURE" },
    { title: "28", section: "1332", n: 0, heading: "Later text of a section", body: "First text about civil actions.", credit: "", status: "", chapter: "", titleName: "JUDICIARY AND JUDICIAL PROCEDURE" },
    { title: "28", section: "1332", n: 1, heading: "Later text of a section", body: "Second text about civil actions.", credit: "", status: "", chapter: "", titleName: "JUDICIARY AND JUDICIAL PROCEDURE" },
  ];
  for (const r of rows)
    await pg.query("insert into public.law_sections (corpus, title, section, n, heading, body, credit, status, chapter, title_name) values ('usc', $1, $2, $3, $4, $5, $6, $7, $8, $9)", [
      r.title,
      r.section,
      r.n,
      r.heading,
      r.body,
      r.credit,
      r.status,
      r.chapter,
      r.titleName,
    ]);
}, 180_000);

describe("the Code before its release row is written", () => {
  it("answers nothing, so a caller asks elsewhere", async () => {
    expect(await law.section({ corpus: "usc", title: "42", section: "1983" })).toBeNull();
    expect(await law.search({ query: "deprivation of rights" })).toBeNull();
  });
});

describe("PostgresLawText", () => {
  beforeAll(async () => {
    await pg.query("insert into public.law_text_releases (corpus, release, through, sections) values ('usc', '119-162not155', '2026-12-17', 7)");
  });

  it("reads a section by its citation, with the release it is current through", async () => {
    const got = (await law.section({ corpus: "usc", title: "42", section: "1983" }))!;
    expect(got.release).toEqual({ corpus: "usc", release: "119-162not155", through: "2026-12-17" });
    expect(got.sections).toHaveLength(1);
    expect(got.sections[0]).toMatchObject({ title: "42", section: "1983", heading: "Civil action for deprivation of rights", chapter: "CHAPTER 21—CIVIL RIGHTS", status: "" });
    expect(got.sections[0]!.body).toContain("shall be liable to the party injured");
  });

  it("reads a section whatever the case of its letters", async () => {
    expect((await law.section({ corpus: "usc", title: "42", section: "2000E-2" }))!.sections[0]!.heading).toBe("Unlawful employment practices");
  });

  it("says a section is not in the Code by an empty list, and not by null", async () => {
    expect(await law.section({ corpus: "usc", title: "42", section: "9999" })).toEqual({ release: { corpus: "usc", release: "119-162not155", through: "2026-12-17" }, sections: [] });
  });

  it("gives an omitted section with its status and no words", async () => {
    expect((await law.section({ corpus: "usc", title: "42", section: "1984" }))!.sections[0]).toMatchObject({ status: "omitted", body: "" });
  });

  it("gives both texts of a section printed twice, in the Code's order", async () => {
    expect((await law.section({ corpus: "usc", title: "28", section: "1332" }))!.sections.map((s) => s.body)).toEqual(["First text about civil actions.", "Second text about civil actions."]);
  });

  it("finds sections by their words, the heading counting for more", async () => {
    const got = (await law.search({ query: "civil action deprivation of rights" }))!;
    expect(got.release.through).toBe("2026-12-17");
    expect(got.hits[0]).toMatchObject({ title: "42", section: "1983", titleName: "THE PUBLIC HEALTH AND WELFARE" });
    expect(got.hits[0]!.snippet).toContain("deprivation");
  });

  it("keeps to one title when asked, leaves out what is no longer in force, and lists a twice-printed section once", async () => {
    expect((await law.search({ query: "civil actions", title: "28" }))!.hits.map((h) => h.section).sort()).toEqual(["1331", "1332"]);
    expect((await law.search({ query: "omitted" }))!.hits).toEqual([]);
  });

  it("answers an empty list for words no section holds or a search of nothing", async () => {
    expect((await law.search({ query: "maritime salvage" }))!.hits).toEqual([]);
    expect((await law.search({ query: "the of" }))!.hits).toEqual([]);
  });

  it("answers null for a body of law that is not loaded, and when the database fails", async () => {
    expect(await law.section({ corpus: "cfr", title: "29", section: "1604.11" })).toBeNull();
    expect(await law.search({ query: "harassment", corpus: "cfr" })).toBeNull();
    const down = new PostgresLawText({ query: () => Promise.reject(new Error("down")) });
    expect(await down.section({ corpus: "usc", title: "42", section: "1983" })).toBeNull();
    expect(await down.search({ query: "rights" })).toBeNull();
  });
});

describe("who can touch the text of the law", () => {
  it("row-level security is on for every table, and no policy names them", async () => {
    const { rows } = await pg.query<{ relname: string; relrowsecurity: boolean }>("select relname, relrowsecurity from pg_class where relname = any($1) and relkind = 'r'", [[...TABLES]]);
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
    expect((await pg.query("select policyname from pg_policies where tablename = any($1)", [[...TABLES]])).rows).toEqual([]);
  });

  it("a signed-in or anonymous person can neither read nor insert a row", async () => {
    for (const t of TABLES) {
      expect((await pg.query(`select * from public.${t}`)).rows.length, t).toBeGreaterThan(0);
      expect(await asUser(pg, USER, (tx) => code(tx.query(`select * from public.${t}`))), t).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(`select * from public.${t}`))), t).toBe("42501");
      expect(await asUser(pg, USER, (tx) => code(tx.query(INSERTS[t]))), t).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(INSERTS[t]))), t).toBe("42501");
    }
  });
});

// A law as New York's Open Legislation service gives one: constructed, in the service's own shapes (lines of a
// set width joined by a written "\n", a paragraph opening with spaces, asterisks on text that carries a note).
describe("New York's laws, from the Senate's service", () => {
  const sec = (locationId: string, title: string, text: string, more: Partial<NyNode> = {}): NyNode => ({ locationId, docType: "SECTION", docLevelId: locationId, title, text, ...more });
  const law: NyNode = {
    locationId: "-CH40",
    docType: "CHAPTER",
    docLevelId: "40",
    title: "Penal",
    documents: {
      items: [
        {
          locationId: "A125",
          docType: "ARTICLE",
          docLevelId: "125",
          title: "Homicide",
          documents: {
            items: [
              sec("125.25", "Murder in the second degree", "§ 125.25 Murder in the second degree.\\n  A person is guilty of murder when:\\n  1. With intent to cause the death of another person, he causes the\\ndeath of such person; or\\n  (a) a non-\\nresident acts.\\n  2. Under circumstances evincing a depraved indifference."),
              sec("240", "Scaffolding and other devices for use of employees", "  § 240. Scaffolding and other devices for use of employees. 1.  All\\ncontractors shall furnish scaffolding.\\n  * 2. Scaffolding shall be safe.\\n  * NB Effective until July 18, 2027\\n  3. More."),
              sec("15", "Officers; employees", "  * § 15. Officers; employees. The old words.\\n  * NB Effective until July 18, 2027\\n  * § 15. Officers; employees. The new words.\\n  * NB Effective July 18, 2027"),
              sec("260.31", "Vulnerable elderly persons; definitions", "* § 260.31 Vulnerable elderly persons; definitions.\\n  The first.\\n  * NB There are 2 § 260.31's"),
              sec("260.31*2", "Misrepresentation by a child day care provider", "* § 260.31 Misrepresentation by a child day care provider.\\n  The second.\\n  * NB There are 2 § 260.31's"),
              sec("3212", "Motion for summary judgment", "  Rule 3212. Motion for summary judgment. (a) Time; kind of action.\\nAny party may move."),
              sec("139", "Gone", "  * § 139. Gone. Old words.\\n  * NB Repealed July 1, 2024"),
              sec("57", "Licensing of persons in charge of milk-gathering stations...", "  § 57. Licensing of persons in charge of milk-gathering stations and\\nplants. ** 1. No person shall act.\\n  ** NB Expires June 30, 2028"),
              sec("18", "This act shall take effect immediately", "  § 18. This act shall take effect immediately."),
              sec("1208", "(Reserved)", "  § 1208. (Reserved)."),
              sec("850*", "Definitions", "  * § 850. Definitions. Words here.\\n  * NB Repealed January 1, 2030"),
              sec("262", "This article applies only to one church", "  § 262. This article applies only to one church.\\n  * NB Enacted without section heading"),
              sec("5-1.1", "Right of election by surviving spouse under wills executed after a certain...", "§ 5-1.1 Right of election by surviving spouse under wills executed after a certain day long ago\\n  (a) Where a testator executes a will."),
              sec("391-a", "A county hospita...", "  § 391-a. A county hospital may also admit patients who are able to pay for care and who wish to be admitted to it though they live elsewhere and the board of managers shall fix the charge for each such patient by a rule of general application after notice to the county legislature and a hearing held in the county seat on a day the board shall name, and no patient shall be refused on account of the place where he or she lives"),
            ],
          },
        },
      ],
    },
  };

  it("gives each section its number, heading and words, a paragraph to a line, without the printed line breaks", () => {
    const rows = nySections(law, "pen", "Penal Law", "2027-01-02");
    expect(rows.map((r) => [r.section, r.n, r.heading, r.status, r.body])).toEqual([
      ["125.25", 0, "Murder in the second degree", "", "A person is guilty of murder when:\n1. With intent to cause the death of another person, he causes the death of such person; or\n(a) a non-resident acts.\n2. Under circumstances evincing a depraved indifference."],
      ["240", 0, "Scaffolding and other devices for use of employees", "noted", "1. All contractors shall furnish scaffolding.\n2. Scaffolding shall be safe.\n[Effective until July 18, 2027]\n3. More."],
      ["15", 0, "Officers; employees", "noted", "The old words."],
      ["15", 1, "Officers; employees", "not_yet", "The new words."],
      ["260.31", 0, "Vulnerable elderly persons; definitions", "noted", "The first."],
      ["260.31", 1, "Misrepresentation by a child day care provider", "noted", "The second."],
      ["3212", 0, "Motion for summary judgment", "", "(a) Time; kind of action. Any party may move."],
      ["139", 0, "Gone", "repealed", "Old words."],
      ["57", 0, "Licensing of persons in charge of milk-gathering stations and plants", "noted", "1. No person shall act.\n[Expires June 30, 2028]"],
      ["18", 0, "This act shall take effect immediately", "", "This act shall take effect immediately."],
      ["1208", 0, "(Reserved)", "reserved", ""],
      ["850", 0, "Definitions", "noted", "Words here."],
      ["262", 0, "This article applies only to one church", "noted", "This article applies only to one church.\n[Enacted without section heading]"],
      ["5-1.1", 0, "Right of election by surviving spouse under wills executed after a certain day long ago", "", "(a) Where a testator executes a will."],
      ["391-a", 0, "A county", "", "hospital may also admit patients who are able to pay for care and who wish to be admitted to it though they live elsewhere and the board of managers shall fix the charge for each such patient by a rule of general application after notice to the county legislature and a hearing held in the county seat on a day the board shall name, and no patient shall be refused on account of the place where he or she lives"],
    ]);
    expect(rows[0]).toMatchObject({ corpus: "ny", title: "pen", chapter: "Article 125. Homicide", titleName: "Penal Law", credit: "" });
    expect(rows[2]!.credit).toBe("Effective until July 18, 2027 || ");
    expect(rows[4]!.credit).toBe("There are 2 § 260.31's || ");
  });

  it("puts the text in force first once the later text's day has come, and reads what a note says", () => {
    const later = nySections(law, "pen", "Penal Law", "2027-07-19").filter((r) => r.section === "15");
    expect(later.map((r) => [r.n, r.status, r.body])).toEqual([[1, "expired", "The old words."], [0, "", "The new words."]]);
    expect(nyNoteStatus("Effective until July 18, 2027", "2027-07-18")).toBe("noted");
    expect(nyNoteStatus("Repealed January 1, 2030", "2027-01-02")).toBe("noted");
    expect(nyNoteStatus("Expired March 31, 1982", "2027-01-02")).toBe("expired");
    expect(nyNoteStatus("Effective upon the adoption of an amendment", "2027-01-02")).toBe("noted");
    expect(nyNoteStatus("There are 2 § 260.31's", "2027-01-02")).toBe("noted");
    expect([nyLawName("Penal"), nyLawName("Agriculture & Markets"), nyLawName("Family Court Act"), nyLawName("Civil Practice Law & Rules")]).toEqual(["Penal Law", "Agriculture and Markets Law", "Family Court Act", "Civil Practice Law and Rules"]);
  });
});

// A chapter as the Florida Legislature's pages print one: constructed, in the pages' own markup.
describe("the Florida Statutes, from the Legislature's pages", () => {
  const sp = (cls: string, text: string) => `<span class="${cls}">${text}</span>`;
  const num = (label: string) => sp("Number", `${label}&#x2003;`);
  const text = (t: string) => `<span xml:space="preserve" class="Text Intro Justify">${t}</span>`;
  const sec = (number: string, heading: string, body: string, history: string, more = "", mark = "") =>
    `<div class="Section">${mark}${sp("SectionNumber", `${number}&#x2003;`)}<span class="Catchline">${sp("CatchlineText", heading)}${sp("EmDash", "&#x2014;")}</span><span class="SectionBody">${body}</span><div class="History">${sp("HistoryTitle", "History.")}${sp("EmDash", "&#x2014;")}${sp("HistoryText", history)}</div>${more}</div>`;
  const index = `<div class="CatchlineIndex"><div class="IndexItem">${sp("SectionNumber", "900.01&#x2003;")}${sp("Catchline", "Listed only.")}</div></div>`;
  const page =
    `<html><body><h2>The 2026 Florida Statutes</h2><div class="Section">not the law</div><div class="Chapters"><div class="Chapter"><div class="ChapterTitle"><div class="ChapterNumber">CHAPTER 900</div><div class="ChapterName">SAMPLE<br />PROVISIONS</div></div>` +
    `<div class="PartIndex"><div class="IndexItem"><div class="PartNumber">PART I</div>${sp("PartName", "GENERAL")}</div></div>` +
    `<div class="Part"><div class="PartTitle"><div class="PartNumber">PART I</div><span xml:space="preserve" class="PartTitle">GENERAL</span></div>${index}` +
    sec(
      "900.01",
      "Limits; notice.",
      `<div class="Subsection">${num("(1)")}${text("DEFINITIONS.<span class=\"EmDash\">&#x2014;</span>As used here, a law enforcement <sup><a href=\"#1\">1</a></sup>officer acts.")}</div>` +
        `<div class="Subsection">${num("(2)")}<div class="Paragraph">${num("(a)1.")}${text("The first of <span class=\"Fraction\"><span class=\"Numerator\">1</span><span class=\"Denominator\">2</span></span> parts, signed <span class=\"HorizontalRule TypeFixed\">&#xA0;</span>.")}</div>` +
        `<div class="SubParagraph">${num("2.")}${text("The second.")}<div class="SubSubParagraph">${num("a.")}${text("Its part.")}</div></div>` +
        `<div class="SubParagraph">${num("3.a.")}${text("Two at once.")}</div><div class="Paragraph"><span class="Number">(b)<sup><a href=\"#1\">1</a></sup>1.&#x2003;</span>${text("Marked between.")}</div>` +
        `<p xml:space="preserve" class="Reversion Justify">This subsection &amp; no other.</p></div>` +
        `<table><tbody><tr><td>Rate</td><td>5%</td><td>(2)(b) &amp;<br />(4)(c)</td></tr><tr><td>Cap</td><td>$10</td></tr></tbody></table>`,
      "s. 1, ch. 73-313; s. 2, ch. 2024-9.",
      `<div class="Note"><sup><a name="1">1</a></sup>${sp("NoteTitle", "Note.")}${sp("EmDash", "&#x2014;")}${text("The word “officer” was inserted by the editors.")}</div><div class="Note">${sp("NoteTitle", "Note.")}${sp("EmDash", "&#x2014;")}${text("Former s. 54.28.")}</div>`,
    ) +
    `</div>` +
    sec("900.02", "Ended act.", text("It may be cited as the Act."), "s. 3, ch. 82-119.", `<div class="Note"><sup><a name="1">1</a></sup>${sp("NoteTitle", "Note.")}${sp("EmDash", "&#x2014;")}${text("Repealed December 31, 2015, by s. 11, ch. 2005-287.")}</div>`, `<sup><a href="#1">1</a></sup>`) +
    `</div></div><div class="Section">after the chapter</div></body></html>`;

  it("reads a chapter's sections, a level to a line, and keeps the lists of sections out", () => {
    const rows = flSections(page, "2027-01-02");
    expect(rows.map((r) => r.section)).toEqual(["900.01", "900.02"]);
    expect(rows[0]).toMatchObject({ corpus: "fl", title: "fs", n: 0, heading: "Limits; notice", status: "noted", chapter: "CHAPTER 900. SAMPLE PROVISIONS; PART I. GENERAL", titleName: "Florida Statutes" });
    expect(rows[0]!.body.split("\n")).toEqual([
      "(1) DEFINITIONS.—As used here, a law enforcement officer acts.",
      "(2)",
      "(a)",
      "1. The first of 1/2 parts, signed ____.",
      "2. The second.",
      "a. Its part.",
      "3.",
      "a. Two at once.",
      "(b)",
      "1. Marked between.",
      "This subsection & no other.",
      "Rate 5% (2)(b) & (4)(c)",
      "Cap $10",
    ]);
    expect(rows[0]!.credit).toBe("The word “officer” was inserted by the editors. || s. 1, ch. 73-313; s. 2, ch. 2024-9. Note.—Former s. 54.28.");
    // A section outside a part has the chapter alone; a note on the section's number may say it is gone.
    expect(rows[1]).toMatchObject({ heading: "Ended act", status: "repealed", chapter: "CHAPTER 900. SAMPLE PROVISIONS", body: "It may be cited as the Act." });
    expect(rows[1]!.credit).toBe("Repealed December 31, 2015, by s. 11, ch. 2005-287. || s. 3, ch. 82-119.");
    expect(flSections("<html><body>No chapter here</body></html>", "2027-01-02")).toEqual([]);
  });

  it("reads the edition, the titles and the chapters the pages list, and what a note says of a section", () => {
    expect(flEdition(page)).toBe("2026");
    expect(flTitles('<a href="index.cfm?App_mode=Display_Index&Title_Request=XLV#TitleXLV">x</a> <a href="index.cfm?App_mode=Display_Index&Title_Request=I#TitleI">y</a> Title_Request=XLV#')).toEqual(["XLV", "I"]);
    expect(flChapters('URL=0700-0799/0768/0768ContentsIndex.html&StatuteYear=2026 URL=0700-0799/0768/0768ContentsIndex.html URL=1000-1099/1001/1001ContentsIndex.html URL=0700-0799/0768/0769ContentsIndex.html')).toEqual([["0768", "0700-0799"], ["1001", "1000-1099"]]);
    expect(flNoteStatus("Repealed October 1, 2031, by s. 3, ch. 83-220.", "2027-01-02")).toBe("noted");
    expect(flNoteStatus("Repealed by s. 1, ch. 95-217.", "2027-01-02")).toBe("noted");
    expect(flNoteStatus("Repealed December 31, 2015, by s. 11, ch. 2005-287.", "2027-01-02")).toBe("repealed");
    expect(flNoteStatus("Expired October 1, 1995, pursuant to s. 2, ch. 90-268.", "2027-01-02")).toBe("expired");
    expect(flNoteStatus("Repealed effective October 1, 2031, by s. 3, ch. 2021-9.", "2027-01-02")).toBe("noted");
    expect(flNoteStatus("Repealed effective October 1, 2031, by s. 3, ch. 2021-9.", "2031-10-01")).toBe("repealed");
  });
});
