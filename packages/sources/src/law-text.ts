/**
 * The text of the law in our own database: the United States Code a section to a row, from the Office of the Law
 * Revision Counsel's bulk files. Implemented outside this package (`PostgresLawText` in `@spector/db`).
 */

/** The federal court rules: civil, appellate, evidence, criminal, bankruptcy. */
export type RuleSet = "frcp" | "frap" | "fre" | "frcrp" | "frbp";

/** Each set's name in full and as it is cited. Every rule is stored under the title "rules". */
export const RULE_SETS: Readonly<Record<RuleSet, { name: string; cited: string }>> = {
  frcp: { name: "the Federal Rules of Civil Procedure", cited: "Fed. R. Civ. P." },
  frap: { name: "the Federal Rules of Appellate Procedure", cited: "Fed. R. App. P." },
  fre: { name: "the Federal Rules of Evidence", cited: "Fed. R. Evid." },
  frcrp: { name: "the Federal Rules of Criminal Procedure", cited: "Fed. R. Crim. P." },
  frbp: { name: "the Federal Rules of Bankruptcy Procedure", cited: "Fed. R. Bankr. P." },
};
export const RULES_TITLE = "rules";
export const isRuleSet = (corpus: string): corpus is RuleSet => corpus in RULE_SETS;

/** The states whose codes are loaded. */
export type StateCorpus = "ca" | "tx" | "ny" | "fl";

/** One code of a state: its name in a sentence, how it is cited, and the ways its name is written before "Code". */
export interface StateCode {
  name: string;
  cited: string;
  forms: readonly string[];
  /** What stands before the number when it is not "§": the Texas Code of Criminal Procedure has articles, "art."; New York's C.P.L.R. takes nothing. */
  mark?: string;
  /** Read only with its state's name before it: "U.C.C. § 2-314" alone is no state's law. */
  named?: true;
}

const ca = (full: string, bluebook: string, ...more: string[]): StateCode => ({
  name: `the California ${full} Code`,
  cited: `Cal. ${bluebook} Code`,
  forms: [bluebook, full, ...more],
});

/**
 * California's 29 codes, keyed as the Legislature's data names them (lower case). The forms are the Bluebook's
 * ("Cal. Civ. Proc. Code"), the California Style Manual's ("Code Civ. Proc.", "Pen. Code") and the full name.
 */
export const CA_CODES: Readonly<Record<string, StateCode>> = {
  bpc: ca("Business and Professions", "Bus. & Prof."),
  ccp: { name: "the California Code of Civil Procedure", cited: "Cal. Civ. Proc. Code", forms: ["Civ. Proc.", "Civil Procedure"] },
  civ: ca("Civil", "Civ."),
  com: ca("Commercial", "Com.", "U. Com.", "Comm."),
  corp: ca("Corporations", "Corp."),
  edc: ca("Education", "Educ.", "Ed."),
  elec: ca("Elections", "Elec."),
  evid: ca("Evidence", "Evid."),
  fam: ca("Family", "Fam."),
  fin: ca("Financial", "Fin."),
  fgc: ca("Fish and Game", "Fish & Game", "Fish & G."),
  fac: ca("Food and Agricultural", "Food & Agric.", "Food & Agr."),
  gov: ca("Government", "Gov't", "Gov.", "Govt."),
  hnc: ca("Harbors and Navigation", "Harb. & Nav."),
  hsc: ca("Health and Safety", "Health & Safety", "Health & Saf."),
  ins: ca("Insurance", "Ins."),
  lab: ca("Labor", "Lab."),
  mvc: ca("Military and Veterans", "Mil. & Vet."),
  pen: ca("Penal", "Penal", "Pen."),
  prob: ca("Probate", "Prob."),
  pcc: ca("Public Contract", "Pub. Cont.", "Pub. Contract"),
  prc: ca("Public Resources", "Pub. Res.", "Pub. Resources"),
  puc: ca("Public Utilities", "Pub. Util."),
  rtc: ca("Revenue and Taxation", "Rev. & Tax."),
  shc: ca("Streets and Highways", "Sts. & High.", "Sts. & Hy."),
  uic: ca("Unemployment Insurance", "Unemp. Ins."),
  veh: ca("Vehicle", "Veh."),
  wat: ca("Water", "Water", "Wat."),
  wic: ca("Welfare and Institutions", "Welf. & Inst."),
};
const tx = (full: string, bluebook: string, ...more: string[]): StateCode => ({
  name: `the Texas ${full} Code`,
  cited: `Tex. ${bluebook} Code`,
  forms: [bluebook, full, ...more],
});

/** Texas's codes, keyed as the Legislature's files name them (lower case). The forms are the Bluebook's and the full name. */
export const TX_CODES: Readonly<Record<string, StateCode>> = {
  ag: tx("Agriculture", "Agric.", "Agr."),
  al: tx("Alcoholic Beverage", "Alco. Bev."),
  bc: tx("Business and Commerce", "Bus. & Com.", "Business & Commerce", "Bus. & Comm."),
  bo: tx("Business Organizations", "Bus. Orgs.", "Bus. Org."),
  cp: tx("Civil Practice and Remedies", "Civ. Prac. & Rem.", "Civil Practice & Remedies"),
  cr: { name: "the Texas Code of Criminal Procedure", cited: "Tex. Code Crim. Proc.", forms: ["Crim. Proc.", "Criminal Procedure"], mark: "art." },
  ed: tx("Education", "Educ.", "Ed."),
  el: tx("Election", "Elec."),
  es: tx("Estates", "Est."),
  fa: tx("Family", "Fam."),
  fi: tx("Finance", "Fin."),
  gv: tx("Government", "Gov't", "Gov.", "Govt."),
  hs: tx("Health and Safety", "Health & Safety", "Health & Saf."),
  hr: tx("Human Resources", "Hum. Res."),
  in: tx("Insurance", "Ins."),
  la: tx("Labor", "Lab."),
  lg: tx("Local Government", "Loc. Gov't", "Loc. Gov.", "Loc. Govt.", "Local Gov't"),
  nr: tx("Natural Resources", "Nat. Res."),
  oc: tx("Occupations", "Occ."),
  pw: tx("Parks and Wildlife", "Parks & Wild.", "Parks & Wildlife"),
  pe: tx("Penal", "Penal", "Pen."),
  pr: tx("Property", "Prop."),
  sd: tx("Special District Local Laws", "Spec. Dist.", "Spec. Dist. Local Laws"),
  tx: tx("Tax", "Tax"),
  tn: tx("Transportation", "Transp."),
  ut: tx("Utilities", "Util."),
  wa: tx("Water", "Water", "Wat."),
};
const ny = ([full, bluebook, ...more]: string[], extra: Pick<StateCode, "mark" | "named"> = {}): StateCode => ({
  name: `the New York ${full}`,
  cited: `N.Y. ${bluebook}`,
  forms: [bluebook!, full!, ...more],
  ...extra,
});

/**
 * New York's consolidated laws and court acts, keyed as the Senate's data names them (lower case). The forms are
 * the Bluebook's ("N.Y. Gen. Bus. Law"), the full name the state's own courts write ("General Business Law") and
 * the initials lawyers use ("CPLR", "GBL"). Initials that mean something else elsewhere ("FCA", "MDL") are left out.
 */
export const NY_LAWS: Readonly<Record<string, StateCode>> = {
  abc: ny(["Alcoholic Beverage Control Law", "Alco. Bev. Cont. Law"]),
  abp: ny(["Abandoned Property Law", "Aband. Prop. Law"]),
  aca: ny(["Arts and Cultural Affairs Law", "Arts & Cult. Aff. Law"]),
  acg: ny(["Alternative County Government Law", "Alt. County Gov't Law"]),
  agm: ny(["Agriculture and Markets Law", "Agric. & Mkts. Law"]),
  bnk: ny(["Banking Law", "Banking Law"]),
  bsc: ny(["Business Corporation Law", "Bus. Corp. Law", "BCL"]),
  bvo: ny(["Benevolent Orders Law", "Ben. Ord. Law"]),
  cal: ny(["Canal Law", "Canal Law"]),
  can: ny(["Cannabis Law", "Cannabis Law"]),
  cca: ny(["City Civil Court Act", "City Civ. Ct. Act"]),
  cco: ny(["Cooperative Corporations Law", "Coop. Corp. Law"]),
  cnt: ny(["County Law", "County Law"]),
  com: ny(["Economic Development Law", "Econ. Dev. Law"]),
  cor: ny(["Correction Law", "Correct. Law"]),
  cpl: ny(["Criminal Procedure Law", "Crim. Proc. Law", "CPL"]),
  crc: ny(["City Criminal Court Act", "City Crim. Ct. Act"]),
  ctc: ny(["Court of Claims Act", "Ct. Cl. Act"]),
  cvp: ny(["Civil Practice Law and Rules", "C.P.L.R."], { mark: "" }),
  cvr: ny(["Civil Rights Law", "Civ. Rights Law"]),
  cvs: ny(["Civil Service Law", "Civ. Serv. Law"]),
  dcd: ny(["Debtor and Creditor Law", "Debt. & Cred. Law", "DCL"]),
  dom: ny(["Domestic Relations Law", "Dom. Rel. Law", "DRL"]),
  edn: ny(["Education Law", "Educ. Law"]),
  edp: ny(["Eminent Domain Procedure Law", "Em. Dom. Proc. Law", "EDPL"]),
  eld: ny(["Elder Law", "Elder Law"]),
  eln: ny(["Election Law", "Elec. Law"]),
  eml: ny(["Employers' Liability Law", "Empl'rs Liab. Law"]),
  eng: ny(["Energy Law", "Energy Law"]),
  env: ny(["Environmental Conservation Law", "Envtl. Conserv. Law", "ECL"]),
  ept: ny(["Estates, Powers and Trusts Law", "Est. Powers & Trusts Law", "EPTL"]),
  exc: ny(["Executive Law", "Exec. Law"]),
  fct: ny(["Family Court Act", "Fam. Ct. Act", "Family Ct. Act"]),
  fis: ny(["Financial Services Law", "Fin. Serv. Law"]),
  gas: ny(["General Associations Law", "Gen. Ass'ns Law"]),
  gbs: ny(["General Business Law", "Gen. Bus. Law", "GBL"]),
  gcn: ny(["General Construction Law", "Gen. Constr. Law"]),
  gct: ny(["General City Law", "Gen. City Law"]),
  gmu: ny(["General Municipal Law", "Gen. Mun. Law", "GML"]),
  gob: ny(["General Obligations Law", "Gen. Oblig. Law", "GOL"]),
  hay: ny(["Highway Law", "High. Law"]),
  ind: ny(["Indian Law", "Indian Law"]),
  isc: ny(["Insurance Law", "Ins. Law"]),
  jud: ny(["Judiciary Law", "Jud. Law"]),
  lab: ny(["Labor Law", "Lab. Law", "NYLL"]),
  leg: ny(["Legislative Law", "Legis. Law"]),
  lfn: ny(["Local Finance Law", "Local Fin. Law"]),
  lie: ny(["Lien Law", "Lien Law"]),
  llc: ny(["Limited Liability Company Law", "Ltd. Liab. Co. Law", "LLCL"]),
  mdw: ny(["Multiple Dwelling Law", "Mult. Dwell. Law"]),
  mha: ny(["Municipal Housing Authorities Law", "Mun. Hous. Auth. Law"]),
  mhr: ny(["Municipal Home Rule Law", "Mun. Home Rule Law"]),
  mhy: ny(["Mental Hygiene Law", "Mental Hyg. Law", "MHL"]),
  mil: ny(["Military Law", "Mil. Law"]),
  mre: ny(["Multiple Residence Law", "Mult. Resid. Law"]),
  nav: ny(["Navigation Law", "Nav. Law"]),
  npc: ny(["Not-for-Profit Corporation Law", "Not-for-Profit Corp. Law", "N-PCL"]),
  par: ny(["Parks, Recreation and Historic Preservation Law", "Parks Rec. & Hist. Preserv. Law"]),
  pba: ny(["Public Authorities Law", "Pub. Auth. Law"]),
  pbb: ny(["Public Buildings Law", "Pub. Bldgs. Law"]),
  pbg: ny(["Public Housing Law", "Pub. Hous. Law"]),
  pbh: ny(["Public Health Law", "Pub. Health Law", "PHL"]),
  pbl: ny(["Public Lands Law", "Pub. Lands Law"]),
  pbo: ny(["Public Officers Law", "Pub. Off. Law"]),
  pbs: ny(["Public Service Law", "Pub. Serv. Law"]),
  pen: ny(["Penal Law", "Penal Law"]),
  pep: ny(["Personal Property Law", "Pers. Prop. Law"]),
  pml: ny(["Racing, Pari-Mutuel Wagering and Breeding Law", "Rac. Pari-Mut. Wag. & Breed. Law"]),
  ppd: ny(["State Printing and Public Documents Law", "Print. & Pub. Doc. Law"]),
  ptr: ny(["Partnership Law", "P'ship Law"]),
  pvh: ny(["Private Housing Finance Law", "Priv. Hous. Fin. Law"]),
  rat: ny(["Rapid Transit Law", "Rapid Trans. Law"]),
  rco: ny(["Religious Corporations Law", "Relig. Corp. Law"]),
  rel: ny(["Rural Electric Cooperative Law", "Rural Elec. Coop. Law"]),
  rpa: ny(["Real Property Actions and Proceedings Law", "Real Prop. Acts. Law", "RPAPL"]),
  rpp: ny(["Real Property Law", "Real Prop. Law", "RPL"]),
  rpt: ny(["Real Property Tax Law", "Real Prop. Tax Law", "RPTL"]),
  rrd: ny(["Railroad Law", "R.R. Law"]),
  rss: ny(["Retirement and Social Security Law", "Retire. & Soc. Sec. Law", "RSSL"]),
  sap: ny(["State Administrative Procedure Act", "A.P.A. Law", "SAPA"]),
  scc: ny(["Second Class Cities Law", "Second Class Cities Law"]),
  scp: ny(["Surrogate's Court Procedure Act", "Surr. Ct. Proc. Act", "SCPA"]),
  slg: ny(["Statute of Local Governments", "Stat. Local Gov'ts Law"]),
  sos: ny(["Social Services Law", "Soc. Serv. Law"]),
  stf: ny(["State Finance Law", "State Fin. Law"]),
  stl: ny(["State Law", "State Law"], { named: true }),
  stt: ny(["State Technology Law", "State Tech. Law"]),
  swc: ny(["Soil and Water Conservation Districts Law", "Soil & Water Conserv. Dist. Law"]),
  tax: ny(["Tax Law", "Tax Law"]),
  tcp: ny(["Transportation Corporations Law", "Transp. Corp. Law"]),
  tra: ny(["Transportation Law", "Transp. Law"]),
  twn: ny(["Town Law", "Town Law"]),
  ucc: ny(["Uniform Commercial Code", "U.C.C. Law", "U.C.C."], { named: true }),
  uct: ny(["Uniform City Court Act", "Uniform City Ct. Act", "UCCA"]),
  udc: ny(["Uniform District Court Act", "Uniform Dist. Ct. Act", "UDCA"]),
  ujc: ny(["Uniform Justice Court Act", "Uniform Just. Ct. Act", "UJCA"]),
  vat: ny(["Vehicle and Traffic Law", "Veh. & Traf. Law", "VTL"]),
  vaw: ny(["Volunteer Ambulance Workers' Benefit Law", "Vol. Ambul. Workers' Ben. Law"]),
  vet: ny(["Veterans' Services Law", "Vet. Serv. Law"]),
  vil: ny(["Village Law", "Village Law"]),
  vol: ny(["Volunteer Firefighters' Benefit Law", "Vol. Fire. Ben. Law"]),
  wkc: ny(["Workers' Compensation Law", "Workers' Comp. Law", "WCL"]),
};

/** Florida has one body of statutes, numbered by chapter: "768.28" is in chapter 768. */
const FL_CODES: Readonly<Record<string, StateCode>> = { fs: { name: "the Florida Statutes", cited: "Fla. Stat.", forms: ["Fla. Stat.", "Florida Statutes", "F.S."] } };

export const STATE_CODES: Readonly<Record<StateCorpus, Readonly<Record<string, StateCode>>>> = { ca: CA_CODES, tx: TX_CODES, ny: NY_LAWS, fl: FL_CODES };
export const isStateCorpus = (corpus: string): corpus is StateCorpus => corpus in STATE_CODES;
/** A state's code by its key, when the state has one by it. */
export const stateCode = (corpus: string, title: string): StateCode | undefined => (isStateCorpus(corpus) ? STATE_CODES[corpus][title] : undefined);

/** A section named by a citation: "42 U.S.C. § 1983(b)(1)". */
export interface LawCitation {
  /** The United States Code, the Code of Federal Regulations, one of the five sets of federal court rules, or a state's codes. */
  corpus: "usc" | "cfr" | RuleSet | StateCorpus;
  /** "42"; for a state, the code's key: "ccp". */
  title: string;
  /** "1983", "2000e-2", "1396a"; for a regulation, its part and section: "1604.11". */
  section: string;
  /** The levels below the section, outermost first: ["b", "1"]. */
  subsections: string[];
  /** Written with "§§": the number may be a range of sections ("1331-1332"), of which the first is the one read. */
  range?: boolean;
}

/** What is loaded, and how current it is. */
export interface LawRelease {
  corpus: string;
  /** The publisher's name for it: for the Code, the release point, "119-162not155". */
  release: string;
  /** "YYYY-MM-DD": the law is current through this day. */
  through: string;
}

/** One section as its publisher prints it. */
export interface LawSection {
  corpus: string;
  title: string;
  section: string;
  heading: string;
  /** The law's words, one provision to a line; "" when the section is repealed, omitted or moved. */
  body: string;
  /** The acts it comes from. */
  credit: string;
  /** "", "repealed", "omitted", "transferred", "reserved". */
  status: string;
  chapter: string;
  titleName: string;
}

/** A section whose words hold a search's words. */
export interface LawTextHit {
  corpus: string;
  title: string;
  section: string;
  heading: string;
  titleName: string;
  /** The words of the section around the search's terms. */
  snippet: string;
}

export interface LawText {
  /**
   * The section a citation names. `sections` is empty when that body of law holds no such section as of its
   * release, and holds more than one only when the publisher prints more than one text for it (a version not yet
   * in effect), in the publisher's order. Null when the store cannot answer (not loaded, or the database failed).
   */
  section(cite: Pick<LawCitation, "corpus" | "title" | "section">): Promise<{ release: LawRelease; sections: LawSection[] } | null>;
  /**
   * The sections whose heading or words hold the query's words, best first; a section no longer in force is
   * left out. Null when the store cannot answer.
   */
  search(q: { query: string; corpus?: string; title?: string; limit?: number }): Promise<{ release: LawRelease; hits: LawTextHit[] } | null>;
}

const USC = /\b(\d{1,2})\s+U\.?\s?S\.?\s?C\.?(?:\s?[AS]\.?)?\s*(§{1,2}|[Ss]ec(?:tion|s)?\.?)?\s*(\d+[a-zA-Z]*(?:[-–]\d+[a-zA-Z]*)*)((?:\([a-zA-Z0-9]{1,5}\))*)/g;
// A regulation's number runs on without a space and may hold parentheses and hyphens of its own:
// "1604.11", "240.10b-5", "1.401(k)-1", "2590.715-2715A1", "4041A.21", "60-1.4".
const CFR = /\b(\d{1,2})\s+C\.?\s?F\.?\s?R\.?\s*(§{1,2}|[Ss]ec(?:tion|s)?\.?)?\s*(\d+[A-Za-z]?(?:-\d+)?\.[A-Za-z0-9().–-]*[A-Za-z0-9)])/g;
const LEVEL = /\(([a-zA-Z0-9]{1,5})\)$/;

interface Found {
  at: number;
  cite: LawCitation;
}

const plural = (mark: string | undefined) => mark === "§§" || /^secs/i.test(mark ?? "");

function uscFound(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(USC)) {
    const title = String(Number(m[1]));
    if (title === "0" || Number(title) > 54) continue;
    out.push({
      at: m.index,
      cite: {
        corpus: "usc",
        title,
        section: m[3]!.replace(/–/g, "-").toLowerCase(),
        subsections: [...(m[4] ?? "").matchAll(/\(([a-zA-Z0-9]{1,5})\)/g)].map((s) => s[1]!),
        ...(plural(m[2]) ? { range: true } : {}),
      },
    });
  }
  return out;
}

function cfrFound(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(CFR)) {
    const title = String(Number(m[1]));
    if (title === "0" || Number(title) > 50) continue;
    // The levels cited are the parentheses at the end; parentheses inside the number are the number's own.
    let section = m[3]!.replace(/–/g, "-");
    const subsections: string[] = [];
    for (let level = LEVEL.exec(section); level; level = LEVEL.exec(section)) {
      subsections.unshift(level[1]!);
      section = section.slice(0, level.index);
      // "(a)(1)-(2)" is a run of levels: what follows the hyphen is dropped and the first is read.
      if (/\)-$/.test(section)) {
        subsections.length = 0;
        section = section.slice(0, -1);
      }
    }
    if (!/\.[A-Za-z0-9]/.test(section)) continue;
    out.push({ at: m.index, cite: { corpus: "cfr", title, section: section.toLowerCase(), subsections, ...(plural(m[2]) ? { range: true } : {}) } });
  }
  return out;
}

/**
 * The United States Code sections a text cites, in order: "42 U.S.C. § 1983", "15 USC 78j(b)",
 * "42 U.S.C.A. § 2000e-2(a)(1)". Of "§§ 1981, 1983" only the first is read. A hyphen is kept, because the Code's
 * own numbers have them ("2000e-2", "78u-4"): a range ("§§ 1331-1332") reads as one number marked `range`, and
 * the caller tries the number before the hyphen when the Code has no such section. A parenthetical after a space
 * ("§ 1983 (2018)") is a year or a note, never a subsection.
 */
export function uscCitations(text: string): LawCitation[] {
  return uscFound(text).map((f) => f.cite);
}

/**
 * The Code of Federal Regulations sections a text cites, in order: "29 C.F.R. § 1604.11(a)", "29 CFR 825.220",
 * "26 C.F.R. § 1.401(k)-1(a)(2)". A citation to a whole part ("40 C.F.R. pt. 60") names no section and is not read.
 */
export function cfrCitations(text: string): LawCitation[] {
  return cfrFound(text).map((f) => f.cite);
}

// A rule's levels are letters or short numbers: "(2018)" after a rule is a year. A letter straight after the
// number ("71A") is another rule, which is not read.
// Texas adds levels between two others with a hyphen: "(a-1)", "(b-2)".
const LEVELS = String.raw`((?:\((?:[a-zA-Z]{1,5}|\d{1,2}|[a-zA-Z]{1,2}-\d{1,2})\))*)`;
const RULE_NUMBER = String.raw`(\d{1,4}(?:\.\d{1,2})?)(?![A-Za-z0-9])`;
// "Fed. R. Civ. P. 12(b)(6)", "Fed.R.Evid. 702", "FRCP 26(f)", "Federal Rule of Civil Procedure 56(a)".
const RULE_SHORT = new RegExp(String.raw`\bFed\.\s?R\.\s?(Civ|App|Evid|Crim|Bankr)\.(?:\s?P(?:roc)?\.)?\s*(?:Rule\s+)?${RULE_NUMBER}${LEVELS}`, "gi");
const RULE_INITIALS = new RegExp(String.raw`\b(FRCP|FRAP|FRE|FRCrP|FRBP)\s+(?:Rule\s+)?${RULE_NUMBER}${LEVELS}`, "g");
const RULE_LONG = new RegExp(String.raw`\bFederal\s+Rules?\s+of\s+(Civil|Appellate|Criminal|Bankruptcy)\s+Procedure\s+${RULE_NUMBER}${LEVELS}|\bFederal\s+Rules?\s+of\s+(Evidence)\s+${RULE_NUMBER}${LEVELS}`, "g");
const SET_OF: Readonly<Record<string, RuleSet>> = {
  civ: "frcp", civil: "frcp", frcp: "frcp",
  app: "frap", appellate: "frap", frap: "frap",
  evid: "fre", evidence: "fre", fre: "fre",
  crim: "frcrp", criminal: "frcrp", frcrp: "frcrp",
  bankr: "frbp", bankruptcy: "frbp", frbp: "frbp",
};

/** A federal court rule a text cites, with where it is written. */
export interface RuleCitationFound {
  start: number;
  end: number;
  cite: LawCitation;
}

/**
 * The federal court rules a text cites, in order, each with its place in the text. "Rule 12(b)(6)" alone names
 * no set of rules and is not read.
 */
export function ruleCitationsFound(text: string): RuleCitationFound[] {
  const out: RuleCitationFound[] = [];
  for (const pattern of [RULE_SHORT, RULE_INITIALS, RULE_LONG]) {
    for (const m of text.matchAll(pattern)) {
      const parts = m.slice(1).filter((p) => p !== undefined);
      const set = SET_OF[parts[0]!.toLowerCase()];
      if (!set) continue;
      // Only the bankruptcy rules have four digits: "Federal Rules of Evidence 2011" is a year.
      if (set !== "frbp" && Number(parts[1]) >= 1000) continue;
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        cite: { corpus: set, title: RULES_TITLE, section: parts[1]!, subsections: [...(parts[2] ?? "").matchAll(/\(([a-zA-Z0-9]{1,5})\)/g)].map((s) => s[1]!) },
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The federal court rules a text cites, in order. */
export function ruleCitations(text: string): LawCitation[] {
  return ruleCitationsFound(text).map((f) => f.cite);
}

// A code's name as a pattern: "Bus. & Prof." also reads "Bus & Prof", "Bus. and Prof.", "Gov’t".
const formPattern = (form: string): string =>
  form
    .split(/\s+/)
    .map((word) => (word === "&" || word === "and" ? "(?:&|and)" : word.replace(/[.'’]/g, "").replace(/[a-zA-Z]+/g, (w) => w) + (/\.$/.test(word) ? String.raw`\.?` : "")).replace("Govt", "Gov['’]?t"))
    .join(String.raw`\s*`);
const norm = (name: string): string => name.toLowerCase().replace(/\band\b/g, "&").replace(/[^a-z&]/g, "");
const CA_BY_FORM = new Map<string, string>(Object.entries(CA_CODES).flatMap(([key, code]) => code.forms.map((form) => [norm(form), key] as const)));
const CA_FORMS = [...new Set(Object.values(CA_CODES).flatMap((c) => c.forms))].sort((a, b) => b.length - a.length).map(formPattern).join("|");
// The California Style Manual's own short forms, cited without the state's name: each has a full stop in it.
const CA_SHORT = [...new Set(Object.values(CA_CODES).flatMap((c) => c.forms))].filter((f) => f.includes(".")).sort((a, b) => b.length - a.length).map(formPattern).join("|");
// "425.16", "437c", "1203.1ab". A hyphen and a digit after it ("2-314") is another way of numbering, which is not read.
const STATE_NUMBER = String.raw`(\d+(?:\.\d+)*[a-z]{0,2})(?![A-Za-z0-9]|-\d)`;
const STATE_LEVELS = String.raw`(?:,?\s*subd(?:ivision)?s?\.?\s*(?=\())?${LEVELS}`;
const SECTION_MARK = String.raw`(?:§{1,2}|sec(?:tion|s)?\.?)`;
// "Cal. Civ. Proc. Code § 425.16(b)(1)", "Cal. Code Civ. Proc. § 437c", "California Penal Code section 187".
const CA_NAMED = new RegExp(
  String.raw`\b(?:Cal\.\s*|California\s+)(?:Code\s+(?:of\s+)?(Civ\.?\s+Proc\.?|Civil\s+Procedure)|(${CA_FORMS})\s*Code)(?:\s+Ann\.)?,?\s*${SECTION_MARK}\s*${STATE_NUMBER}${STATE_LEVELS}`,
  "gi",
);
// "Code Civ. Proc., § 425.16, subd. (b)(1)", "Pen. Code, § 187": the state's own style, which names no state. Read
// only with its comma and its short form, and never after another state's abbreviation ("Tex. Gov. Code").
const CA_STYLE = new RegExp(String.raw`\b(?:Code\s+(Civ\.\s+Proc\.)|(${CA_SHORT})\s+Code),\s*§{1,2}\s*${STATE_NUMBER}${STATE_LEVELS}`, "g");

const TX_BY_FORM = new Map<string, string>(Object.entries(TX_CODES).flatMap(([key, code]) => code.forms.map((form) => [norm(form), key] as const)));
const TX_FORMS = [...new Set(Object.values(TX_CODES).flatMap((c) => c.forms))].sort((a, b) => b.length - a.length).map(formPattern).join("|");
// "16.003", "311.005", "42A.001", "17.46", "411.0765".
const TX_NUMBER = String.raw`(\d+[A-Za-z]?\.\d+[A-Za-z]?)(?![A-Za-z0-9]|-\d)`;
// "Tex. Civ. Prac. & Rem. Code § 16.003(a)", "TEX. PENAL CODE ANN. § 19.02(b)(1)", "Tex. Code Crim. Proc. art. 38.23(a)",
// "Texas Family Code section 6.001". Always with the state: Texas's code names are other states' too.
const TX_NAMED = new RegExp(
  String.raw`\bTex(?:\.\s*|as\s+)(?:Code\s+(?:of\s+)?(Crim\.?\s*Proc\.?|Criminal\s+Procedure)|(${TX_FORMS})\s*Code)(?:\s+Ann\.)?,?\s*(§{1,2}|sec(?:tion|s)?\.?|arts?\.|articles?)\s*${TX_NUMBER}${LEVELS}`,
  "gi",
);

// What may stand before a code named without its state when the code is another state's, or a longer code's
// name ("Tex. Bus. & Com. Code", "Texas Gov. Code", "Nevada Code Civ. Proc."): a state, or "&" or "and".
const STATES_BEFORE =
  "Alabama|Ala|Alaska|Arizona|Ariz|Arkansas|Ark|Colorado|Colo|Connecticut|Conn|Delaware|Del|D\\.?C|Florida|Fla|Georgia|Ga|Hawaii|Haw|Idaho|Illinois|Ill|Indiana|Ind|Iowa|Kansas|Kan|Kentucky|Ky|Louisiana|La|Maine|Me|Maryland|Md|Massachusetts|Mass|Michigan|Mich|Minnesota|Minn|Mississippi|Miss|Missouri|Mo|Montana|Mont|Nebraska|Neb|Nevada|Nev|New\\s+Hampshire|N\\.?H|New\\s+Jersey|N\\.?J|New\\s+Mexico|N\\.?M|New\\s+York|N\\.?Y|North\\s+Carolina|N\\.?C|North\\s+Dakota|N\\.?D|Ohio|Oklahoma|Okla|Oregon|Or|Pennsylvania|Pa|Rhode\\s+Island|R\\.?I|South\\s+Carolina|S\\.?C|South\\s+Dakota|S\\.?D|Tennessee|Tenn|Texas|Tex|Utah|Vermont|Vt|Virginia|Va|Washington|Wash|West\\s+Virginia|W\\.?\\s?Va|Wisconsin|Wis|Wyoming|Wyo|U\\.?S|United\\s+States|Federal|Fed|Model|Uniform|Unif";
const OTHER_STATE = new RegExp(String.raw`(?:&|\band|\b(?:${STATES_BEFORE})\.?)\s*$`, "i");

// A New York law's name as a pattern. Initials take their full stops or leave them ("C.P.L.R.", "CPLR", "N-PCL").
const isInitials = (form: string): boolean => /^[A-Z-]+$/.test(form.replace(/\./g, ""));
const nyFormPattern = (form: string): string =>
  isInitials(form)
    ? [...form.replace(/\./g, "")].map((ch) => (ch === "-" ? "-?" : String.raw`${ch}\.?`)).join("")
    : form
        .split(/\s+/)
        .map((word) => (word === "&" || word === "and" ? "(?:&|and)" : word.replace(/\./g, String.raw`\.?`).replace(/['’]/g, "['’]?").replace(/,/g, ",?")))
        .join(String.raw`\s*`);
const NY_BY_FORM = new Map<string, string>(Object.entries(NY_LAWS).flatMap(([key, law]) => law.forms.map((form) => [norm(form), key] as const)));
const nyForms = (keep: (law: StateCode, form: string) => boolean): string =>
  [...new Set(Object.values(NY_LAWS).flatMap((law) => law.forms.filter((form) => keep(law, form))))].sort((a, b) => b.length - a.length).map(nyFormPattern).join("|");
// "125.25", "240", "5-701", "2805-d", "5-1.1", "13-0901", "349-c", "5-1501B". Never a part of a longer number.
const NY_NUMBER = String.raw`(\d+[A-Za-z]?(?:[-.](?:\d+[A-Za-z]?|[A-Za-z]{1,5}(?![A-Za-z])))*)(?![A-Za-z0-9]|[-.]\d)`;
const NY_MARK = String.raw`(§{1,2}|[Ss]ections?|SECTIONS?|[Ss]ecs?\.|R\.|[Rr]ules?|RULES?)`;
const nyPattern = (keep: (law: StateCode) => boolean): string =>
  String.raw`(?:(${nyForms((law, form) => keep(law) && isInitials(form))})|(${nyForms((law, form) => keep(law) && !isInitials(form))})\s*(?:\(McKinney\))?)\s*${NY_MARK}?\s*${NY_NUMBER}`;
// "N.Y. Penal Law § 125.25(1)(a)", "N.Y. C.P.L.R. 3212(b)", "New York Labor Law § 240(1)", "NY Gen. Bus. Law § 349".
const NY_NAMED = new RegExp(String.raw`\b(?:N\.\s?Y\.|NY|New\s+York)\s*(?:State\s+)?${nyPattern(() => true)}`, "gi");
// "Penal Law § 125.25 (1) (a)", "Labor Law § 240 (1)", "CPLR 3211 (a) (7)": the state's own courts name no state.
const NY_STYLE = new RegExp(String.raw`\b${nyPattern((law) => !law.named)}`, "g");
// What may stand before a law named without its state when it is another's: a state, or a code it is a part of
// ("Md. Code Ann., Elec. Law § 1-101").
// Read as written: "or" before a citation is not Oregon.
const NY_NOT_BEFORE = new RegExp(String.raw`(?:\b(?:${STATES_BEFORE})\.?|\b(?:Code|Ann\.|Stat\.|Laws),?)\s*$`);
// The levels cited below a section, as the Bluebook writes them ("(1)(a)") and as New York's courts do ("(1) (a)",
// "[1] [a]", ", subd. 1"). A word in parentheses ("(NYLL)", "(West)") is not a level.
const NY_TAIL = /^(?:,?\s*subd(?:ivision)?s?\.?\s*(\d{1,3}(?:-[a-z])?)?(?![A-Za-z0-9]))?((?:\s?[([](?:\d{1,3}(?:-[a-z])?|[a-z]{1,2}|[ivxl]{2,5}|[A-Z]|[IVXL]{2,5})[)\]])*)/;

function nyCitationsFound(text: string): RuleCitationFound[] {
  const out: RuleCitationFound[] = [];
  for (const pattern of [NY_NAMED, NY_STYLE]) {
    for (const m of text.matchAll(pattern)) {
      const form = m[1] ?? m[2] ?? "";
      const key = NY_BY_FORM.get(norm(form));
      if (!key) continue;
      const mark = m[3] ?? "";
      const number = m[4]!;
      // A law's name is written with a capital ("under New York labor law, section 3 of the lease" names no section),
      // and "the CPLR. 30 days later" ends a sentence: initials take all their full stops or none.
      if (m[1] === undefined ? !/^[A-Z]/.test(form) : /^[A-Za-z-]+\.$/.test(form)) continue;
      if (pattern === NY_STYLE && NY_NOT_BEFORE.test(text.slice(Math.max(0, m.index - 24), m.index))) continue;
      if (out.some((o) => o.start < m.index + m[0].length && m.index < o.end)) continue;
      const end = m.index + m[0].length;
      const tail = NY_TAIL.exec(text.slice(end, end + 80));
      const levels = [...(tail?.[1] ? [tail[1]] : []), ...[...(tail?.[2] ?? "").matchAll(/[([]([a-zA-Z0-9-]{1,6})[)\]]/g)].map((l) => l[1]!)];
      if (mark === "") {
        // Without a mark the number must stand on the law's own line, and look like a section: initials are not
        // followed by a year ("ECL 2020 amendments"; the C.P.L.R. and the S.C.P.A. have sections numbered so), and
        // a law's name by a number with a point, a hyphen or a level ("Penal Law 120.05", "Labor Law 240(1)").
        if (/\n/.test(m[0])) continue;
        if (m[1] !== undefined ? /^(?:19|20)\d\d$/.test(number) && key !== "cvp" && key !== "scp" : !/[.-]/.test(number) && levels.length === 0) continue;
      }
      out.push({
        start: m.index,
        end: end + (levels.length > 0 ? tail![0].length : 0),
        cite: { corpus: "ny", title: key, section: number.toLowerCase(), subsections: levels, ...(/^(?:§§|sections|secs\.?|rules)$/i.test(mark) ? { range: true } : {}) },
      });
    }
  }
  return out;
}

// Florida's statutes by name: "Fla. Stat.", "Fla. Stat. Ann.", "Florida Statutes", "F.S." (not the end of longer initials).
const FL_NAME = String.raw`(?:F(?:la|LA)\.?\s*S(?:tat|TAT)\.?(?:\s*A(?:nn|NN)\.?)?|F(?:lorida|LORIDA)\s+S(?:tatutes?|TATUTES?)(?:\s+Annotated)?|(?<![A-Za-z]\.)F\.\s?S\.(?:\s?A\.)?)`;
// "768.28", "95.11", "1001.42": a chapter, a point and the section's own digits. Never a part of a longer number.
const FL_NUMBER = String.raw`(\d{1,4}\.\d{1,7})(?![0-9A-Za-z]|\.\d)`;
const FL_MARK = String.raw`(§{1,2}|(?<![A-Za-z])(?:[Ss]ections?|[Ss]ecs?\.|ss?\.))`;
// The levels below a section as Florida writes them: "(9)(a)", and a subparagraph after them, "(3)(a)1." or "(3)(a)1.a.".
const FL_LEVELS = String.raw`((?:\((?:\d{1,3}|[a-z]{1,3}|[A-Z]{1,4})\))*(?:(?<=\))\d{1,2}\.(?:[a-z]\.)?(?=[\s,;:)]|$))?)`;
// "Fla. Stat. § 768.28(5)", "Fla. Stat. Ann. § 95.11(3)(a) (West 2026)", "Florida Statutes section 768.79", "F.S. 768.28".
const FL_FIRST = new RegExp(String.raw`\b${FL_NAME}\s*(?:\(\d{4}\)\s*)?,?\s*${FL_MARK}?\s*${FL_NUMBER}${FL_LEVELS}`, "g");
// "§ 768.28(5), Fla. Stat. (2026)", "section 768.28, Florida Statutes", "s. 95.11(3)(a), F.S.", and a list of them
// ("ss. 768.16-768.26, Fla. Stat.", "§ 768.28(6)(a), (7), Fla. Stat."), of which the first is the one read.
const FL_LAST = new RegExp(
  String.raw`${FL_MARK}\s*${FL_NUMBER}${FL_LEVELS}((?:\s*(?:,|-|\u2013|\u2014|and|&|or|through|to)\s*(?:(?:§\s*)?\d{1,4}\.\d{1,7}(?:\(\w{1,4}\))*|(?:\(\w{1,4}\))+)){0,8})\s*,?\s*(?:of\s+the\s+)?${FL_NAME}`,
  "g",
);

// What stands before a section mark when the number after it is another body's: "29 C.F.R.", "Cal. Civ. Code".
const FL_NOT_BEFORE = /(?:C\.\s?F\.\s?R\.|U\.\s?S\.\s?C\.(?:\s?A\.)?|Code|Stat\.|Laws?|Ann\.|R\.|P\.),?\s*$/;

function flCitationsFound(text: string): RuleCitationFound[] {
  const out: RuleCitationFound[] = [];
  for (const pattern of [FL_FIRST, FL_LAST]) {
    for (const m of text.matchAll(pattern)) {
      if (out.some((o) => o.start < m.index + m[0].length && m.index < o.end)) continue;
      const mark = m[1] ?? "";
      const end = m.index + m[0].length;
      let [start, section, written] = [m.index, m[2]!, m[3] ?? ""];
      // "29 C.F.R. § 1604.11 and § 760.10, Fla. Stat.": the first number is another body's, and the last before the name is Florida's.
      if (pattern === FL_LAST && FL_NOT_BEFORE.test(text.slice(Math.max(0, m.index - 30), m.index))) {
        const last = [...(m[4] ?? "").matchAll(/(\d{1,4}\.\d{1,7})((?:\(\w{1,4}\))*)/g)].pop();
        if (!last) continue;
        [start, section, written] = [end - m[0].length + m[0].lastIndexOf(last[0]), last[1]!, last[2] ?? ""];
      }
      const levels = [...written.matchAll(/\(([^)]+)\)|(\d{1,2})\.|([a-z])\./g)].map((l) => l[1] ?? l[2] ?? l[3]!);
      out.push({
        start,
        end,
        cite: { corpus: "fl", title: "fs", section, subsections: levels, ...(/^(?:§§|sections|secs\.|ss\.)$/i.test(mark) || (m[4] ?? "") !== "" ? { range: true } : {}) },
      });
    }
  }
  return out;
}

/** A state-code section a text cites, with where it is written. */
export function stateCitationsFound(text: string): RuleCitationFound[] {
  const out: RuleCitationFound[] = [];
  for (const pattern of [CA_NAMED, CA_STYLE, TX_NAMED]) {
    const corpus: StateCorpus = pattern === TX_NAMED ? "tx" : "ca";
    for (const m of text.matchAll(pattern)) {
      const key = corpus === "tx" ? (m[1] ? "cr" : TX_BY_FORM.get(norm(m[2] ?? ""))) : m[1] ? "ccp" : CA_BY_FORM.get(norm(m[2] ?? ""));
      if (!key) continue;
      // Texas's pattern has the mark before the number as a group of its own. Only the Code of Criminal Procedure
      // has articles: "Tex. Ins. Code art. 21.21" is an old law outside the codes.
      const [number, levels] = corpus === "tx" ? [m[4]!, m[5] ?? ""] : [m[3]!, m[4] ?? ""];
      if (corpus === "tx" && /^art/i.test(m[3]!) !== (key === "cr")) continue;
      if (pattern === CA_STYLE && OTHER_STATE.test(text.slice(Math.max(0, m.index - 24), m.index))) continue;
      if (out.some((o) => o.start < m.index + m[0].length && m.index < o.end)) continue;
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        cite: { corpus, title: key, section: number.toLowerCase(), subsections: [...levels.matchAll(/\(([a-zA-Z0-9-]{1,6})\)/g)].map((l) => l[1]!) },
      });
    }
  }
  return [...out, ...nyCitationsFound(text), ...flCitationsFound(text)].sort((a, b) => a.start - b.start);
}

/** The court rules and state-code sections a text cites, which the citation extractor reads in part or not at all. */
export function ownCitationsFound(text: string): RuleCitationFound[] {
  return [...ruleCitationsFound(text), ...stateCitationsFound(text)].sort((a, b) => a.start - b.start);
}

const allFound = (text: string): Found[] => [...uscFound(text), ...cfrFound(text), ...ownCitationsFound(text).map((f) => ({ at: f.start, cite: f.cite }))].sort((a, b) => a.at - b.at);

/** The citation a text opens with, when it opens with one: a citation further on is another's. */
export function lawCitationAtStart(text: string): LawCitation | undefined {
  const first = allFound(text)[0];
  return first && first.at === text.search(/\S/) ? first.cite : undefined;
}

/** The statute, regulation and court-rule citations in a text, in the order they appear. */
export function lawCitations(text: string): LawCitation[] {
  return allFound(text).map((f) => f.cite);
}

/** A citation as lawyers write it: "42 U.S.C. § 1983(b)(1)", "29 C.F.R. § 1604.11(a)". */
export function lawCitationText(cite: Pick<LawCitation, "title" | "section"> & { corpus?: LawCitation["corpus"]; subsections?: readonly string[] }): string {
  // Florida writes its third and fourth levels without parentheses: "§ 95.11(3)(a)1.a.".
  const bare = (s: string, i: number, all: readonly string[]): boolean => cite.corpus === "fl" && ((i === 2 && /^\d+$/.test(s)) || (i === 3 && /^[a-z]$/.test(s) && /^\d+$/.test(all[2] ?? "")));
  const levels = (cite.subsections ?? []).map((s, i, all) => (bare(s, i, all) ? `${s}.` : `(${s})`)).join("");
  if (cite.corpus && isRuleSet(cite.corpus)) return `${RULE_SETS[cite.corpus].cited} ${cite.section}${levels}`;
  const code = cite.corpus ? stateCode(cite.corpus, cite.title) : undefined;
  // Texas writes a chapter's letter in capitals: "art. 42A.001".
  if (code) return `${[code.cited, code.mark ?? "§"].filter((part) => part !== "").join(" ")} ${cite.corpus === "tx" ? cite.section.toUpperCase() : cite.section}${levels}`;
  return `${cite.title} ${cite.corpus === "cfr" ? "C.F.R." : "U.S.C."} § ${cite.section}${levels}`;
}

/** Where the publisher shows the section, for a reader to open. */
export function lawSectionUrl(cite: Pick<LawCitation, "title" | "section"> & { corpus?: LawCitation["corpus"] }): string {
  if (cite.corpus && isRuleSet(cite.corpus)) return "https://www.uscourts.gov/rules-policies/current-rules-practice-procedure";
  if (cite.corpus === "tx") {
    const code = encodeURIComponent(cite.title.toUpperCase());
    return `https://statutes.capitol.texas.gov/Docs/${code}/htm/${code}.${encodeURIComponent(cite.section.split(".")[0]!.toUpperCase())}.htm#${encodeURIComponent(cite.section.toUpperCase())}`;
  }
  if (cite.corpus === "ny") return `https://www.nysenate.gov/legislation/laws/${encodeURIComponent(cite.title.toUpperCase())}/${encodeURIComponent(cite.section.toUpperCase())}`;
  if (cite.corpus === "fl") {
    // The Legislature files a chapter's pages by its hundred: chapter 768 is under "0700-0799/0768".
    const chapter = Number(cite.section.split(".")[0]);
    const pad = (n: number): string => String(n).padStart(4, "0");
    const low = Math.floor(chapter / 100) * 100;
    return `https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=${pad(low)}-${pad(low + 99)}/${pad(chapter)}/Sections/${pad(chapter)}.${encodeURIComponent(cite.section.split(".")[1] ?? "")}.html`;
  }
  if (cite.corpus === "ca") return `https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=${encodeURIComponent(cite.title.toUpperCase())}&sectionNum=${encodeURIComponent(cite.section)}`;
  if (cite.corpus === "cfr") return `https://www.ecfr.gov/current/title-${encodeURIComponent(cite.title)}/section-${encodeURIComponent(cite.section)}`;
  return `https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title${encodeURIComponent(cite.title)}-section${encodeURIComponent(cite.section)}&num=0&edition=prelim`;
}
