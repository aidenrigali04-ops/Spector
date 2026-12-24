import type { FirmPage } from "./firm-page";
import { FEE_MEANS } from "./legal-needs";
import type { Certification, MemberProfile, ProfileCopy } from "./member-profile";
import { US_STATES } from "./profile";

/*
 * S7: what the states' rules on lawyer advertising ask of a lawyer's page, and a firm's (docs/phases/s-site-and-directory.md).
 *
 * `adNotes` tells a lawyer what to look at while they write; the lawyer decides, since the page is their advertisement.
 * `firmAdNotes` does the same for a firm's own page.
 * The rest is what a page says by itself. Every rule here was read on the day below, in the state's own words. They
 * change (New York's did in June 2026, California's in January), so read them again each year and move the date.
 */
export const AD_RULES_READ = "2026-12-24";

/** An office's address, any way to reach the lawyer, or the town the office is in. */
type Reach = "address" | "contact" | "town";

interface StateAdRules {
  /** The word "specialist" itself needs a certificate here, proof, or a sentence beside it. `expert` when the rule names that word too. */
  specialist?: { rule: string; needs: "certificate" | "proof" | "sentence"; expert?: true };
  /** Whose certificates count, when that isn't simply any the American Bar Association or a state has accredited. */
  certifier?: { rule: string; only: string };
  /** What the page has to say about where the lawyer is. */
  reach?: { rule: string; needs: readonly Reach[] };
  /** A contingent fee has to say who pays the costs of a lost case. */
  costs?: string;
  /** How long a copy is kept after it comes down. */
  keep?: { rule: string; years: number };
}

const at = (rule: string, ...needs: Reach[]) => ({ rule, needs });
const cert = (rule: string, expert?: true) => ({ rule, needs: "certificate" as const, ...(expert ? { expert } : {}) });
const only = (rule: string, only: string) => ({ rule, only });
const kept = (rule: string, years: number) => ({ rule, years });
const CA_ADS = "Business and Professions Code § 6157.2";

/** States that ask for none of this beyond "not false or misleading" (Utah, Virginia, Washington, D.C.) aren't listed. */
export const STATE_AD_RULES: Record<string, StateAdRules> = {
  AL: { specialist: cert("Rule 7.4"), certifier: only("Rule 7.4", "from organizations the Alabama State Bar has approved"), reach: at("Rule 7.2", "town"), costs: "Rule 7.2", keep: kept("Rule 7.2", 6) },
  AK: { specialist: cert("Rule 7.4"), reach: at("Rule 7.2", "address") },
  AZ: { certifier: only("ER 7.1", "that meet Arizona Supreme Court Rule 44"), reach: at("ER 7.1", "contact") },
  AR: { reach: at("Rule 7.2", "town"), keep: kept("Rule 7.2", 5) },
  CA: { certifier: only("Rule 7.4", "from the State Bar’s Board of Legal Specialization or an organization the State Bar accredits"), reach: at("Rule 7.2", "address"), costs: CA_ADS },
  CO: { reach: at("Rule 7.2", "contact") },
  CT: { specialist: cert("Rule 7.4A"), reach: at("Rule 7.2", "contact"), costs: "Rule 7.2", keep: kept("Rule 7.2", 3) },
  DE: { reach: at("Rule 7.2", "address") },
  FL: { specialist: { rule: "Rule 4-7.14", needs: "proof", expert: true }, reach: at("Rule 4-7.12", "town"), costs: "Rule 4-7.14", keep: kept("Rule 4-7.19", 3) },
  GA: { reach: at("Rule 7.2", "contact") },
  IA: { reach: at("Rule 32:7.2", "contact") },
  ID: { certifier: only("Rule 7.4", "from organizations the Idaho State Bar has approved"), reach: at("Rule 7.2", "address"), keep: kept("Rule 7.2", 2) },
  IL: { specialist: cert("Rule 7.4", true), reach: at("Rule 7.2", "address") },
  IN: { specialist: cert("Rule 7.4"), certifier: only("Rule 7.4", "from organizations accredited by its Commission for Continuing Legal Education"), reach: at("Rule 7.2", "address"), keep: kept("Rule 7.2", 6) },
  KS: { keep: kept("Rule 7.2", 2) },
  KY: { keep: kept("SCR 3.130(7.20)", 2) },
  LA: { reach: at("Rule 7.2", "town"), costs: "Rule 7.2", keep: kept("Rule 7.7", 5) },
  MD: { costs: "Rule 19-307.2", keep: kept("Rule 19-307.2", 3) },
  ME: { reach: at("Rule 7.2", "address") },
  MI: { keep: kept("Rule 7.2", 2) },
  MN: { specialist: { rule: "Rule 7.2", needs: "sentence" }, reach: at("Rule 7.2", "contact") },
  MO: { costs: "Rule 4-7.1", keep: kept("Rule 4-7.2", 2) },
  MS: { reach: at("Rule 7.2", "town"), keep: kept("Rule 7.2", 3) },
  MT: { reach: at("Rule 7.2", "contact"), costs: "Rule 7.1" },
  NC: { specialist: cert("Rule 7.2"), reach: at("Rule 7.2", "contact") },
  ND: { reach: at("Rule 7.2", "address") },
  NE: { reach: at("§ 3-507.2", "address") },
  NH: { specialist: cert("Rule 7.4"), reach: at("Rule 7.2", "address") },
  NJ: { keep: kept("RPC 7.2", 3) },
  NM: { reach: at("Rule 16-702", "contact") },
  NV: { specialist: cert("Rule 7.4", true), certifier: only("Rule 7.4", "from organizations the State Bar of Nevada has approved"), costs: "Rule 7.2" },
  NY: { reach: at("Rule 7.1", "contact") },
  OH: { specialist: cert("Rule 7.4"), reach: at("Rule 7.2", "address") },
  OK: { reach: at("Rule 7.2", "address") },
  OR: { reach: at("Rule 7.2", "contact") },
  PA: { specialist: { rule: "Rule 7.2", needs: "proof" }, reach: at("Rule 7.2", "town", "contact"), costs: "Rule 7.2" },
  RI: { reach: at("Rule 7.2", "address"), costs: "Rule 7.2" },
  SC: { specialist: cert("Rule 7.4", true), certifier: only("Rule 7.4", "approved under South Carolina’s specialization rules"), reach: at("Rule 7.2", "address"), costs: "Rule 7.2", keep: kept("Rule 7.2", 2) },
  SD: { specialist: cert("Rule 7.4"), reach: at("Rule 7.2", "address"), costs: "Rule 7.2", keep: kept("Rule 7.2", 2) },
  TN: { reach: at("Rule 7.1", "contact"), keep: kept("Rule 7.1", 2) },
  TX: { certifier: only("Rule 7.02", "from the Texas Board of Legal Specialization or an organization it accredits"), reach: at("Rule 7.02", "town"), costs: "Rule 7.02" },
  VT: { reach: at("Rule 7.2", "address") },
  WI: { reach: at("SCR 20:7.2", "address") },
  WV: { reach: at("Rule 7.2", "address") },
  WY: { reach: at("Rule 7.2", "address") },
};

const nameOf = (code: string) => US_STATES.find((s) => s.code === code)?.name ?? code;

/** "Ohio", "Ohio and Indiana", "Ohio, Indiana and Alabama". */
export function stateNames(codes: readonly string[]): string {
  const names = codes.map(nameOf);
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The states whose rules a page answers to: where the person is admitted, or says they are, and where they work. */
export function adStates(admissions: readonly { state: string; status?: string }[], state?: string | null): string[] {
  return [...new Set([...admissions.filter((a) => a.status !== "rejected").map((a) => a.state), ...(state ? [state] : [])])];
}

/** The longest any of these states asks for a copy to be kept, and which one. */
export function keepLongest(states: readonly string[]): { state: string; name: string; years: number; rule: string } | null {
  let longest: { state: string; name: string; years: number; rule: string } | null = null;
  for (const state of states) {
    const keep = STATE_AD_RULES[state]?.keep;
    if (keep && keep.years > (longest?.years ?? 0)) longest = { state, name: nameOf(state), ...keep };
  }
  return longest;
}

// ───────────────────────────── what to look at before publishing ─────────────────────────────

export type AdField = "headline" | "bio" | "experience" | "certifications" | "fees" | "contact";

export interface AdNote {
  id: "certified" | "specialist" | "promise" | "comparison" | "fee" | "award" | "amount" | "certifier" | "costs" | "reach";
  field: AdField;
  /** Which experience entry, from 0. */
  entry?: number;
  /** The words it's about, as they were typed. */
  words?: string;
  /** What to know, in a sentence or two. */
  says: string;
  /** The same field with other words in it, and what they are. */
  fix?: { label: string; text: string };
  /** Nothing is published until this is settled. Everything else the lawyer may keep. */
  must?: true;
}

/** What each note was about, for the owner or admin who approves a page after its lawyer kept the words. */
export const AD_NOTE_ABOUT: Record<AdNote["id"], string> = {
  certified: "Says they’re certified, with nobody named",
  specialist: "Uses a word some states keep for certified lawyers",
  promise: "May read as a promise about the result",
  comparison: "Compares them with other lawyers",
  fee: "Mentions the fee but not who pays the costs",
  award: "Names an award or a rating",
  amount: "Gives an amount of money",
  certifier: "Their state may not count this certificate",
  costs: "Doesn’t say who pays the costs of a lost case",
  reach: "Leaves out contact details their state asks for",
};

const LAWYER = "(?:lawyers?|attorneys?|law firms?|firms?|litigators?|advocates?|counsel|trial (?:lawyers?|teams?)|representation|legal (?:team|services|help))";
// "Certified in 2019" is a class action. "Certified in family law" is a claim. (No look-behind here: Safari before 16.4 can't read one.)
const CERTIFIED = /\bboard[- ]certified\b|\bcertified (?:[\w'’-]+ ){0,3}(?:specialists?|experts?)\b|\bcertified (?:as a specialist )?in (?:[\w'’-]+ ){0,3}(?:law|advocacy|trials?|litigation|planning)\b/i;
const SPECIALIST = /\bspeciali[sz](?:e|es|ing|ed)(?: in)?\b|\bspecialists?\b/i;
const EXPERT = new RegExp(`\\bexpertise\\b|\\bexperts? (?:in|at|on|legal|${LAWYER})\\b|\\b(?:an?|the|your|recognized|leading) experts?\\b(?! (?:witness|testimony|report|opinion))`, "i");
/** After "guarantee": "I'll return your call the same day" is a promise about how they work, not about the result. */
const NOT_SERVICE = "(?! (?:that )?(?:i|we)(?:['’]ll| will) (?:return|call|reply|respond|answer|listen|speak|talk|meet|get back|be (?:there|on time|available|honest)))";
const PROMISE = new RegExp(
  [
    `\\b(?:i|we) (?:can )?guarantee\\b${NOT_SERVICE}`,
    `\\bguaranteed?${NOT_SERVICE} (?:results?|success|wins?|outcomes?|compensation|settlements?|you|to|that)\\b`,
    "\\b(?:results?|success|satisfaction|win) (?:is |are )?guaranteed\\b",
    "\\b(?:never|haven['’]t|have not) (?:lost|lose)\\b",
    "\\balways win\\b",
    "\\b(?:can['’]t|cannot|won['’]t) lose\\b",
    "\\b(?:i|we)(?:['’]ll| will) win\\b",
    "\\bundefeated\\b",
    "\\brisk[- ]free\\b",
    "\\b(?:success|win|winning) (?:rate|record)\\b",
    "\\b\\d{2,3} ?(?:%|percent) (?:success|of (?:my|our) (?:cases|clients))",
  ].join("|"),
  "i",
);
const COMPARISON = new RegExp(
  `\\b(?:best|top|leading|premier|finest|greatest|number one|no\\. 1|top[- ]rated|highest[- ]rated|most (?:experienced|respected|trusted|successful|aggressive))\\b(?! (?:an?|the|our|my|your|his|her|their|of|on|to|up|way|when|for|with|by|in|at)\\b)(?:[ ,-]+[\\w'’]+){0,3}?[ -]+${LAWYER}\\b|(?:^|\\W)#\\s?1\\b|\\bsecond to none\\b|\\bun(?:matched|rivall?ed|paralleled)\\b|\\bbetter than (?:any|other|most)\\b`,
  "i",
);
const FEE = /\bno (?:fees?|win|recovery)\b[^.!?\n]{0,40}\b(?:unless|until|if|no fee)\b|\b(?:pay|owe) (?:nothing|no fees?)\b[^.!?\n]{0,30}\b(?:unless|until|if)\b|\b(?:don['’]t|never|won['’]t) (?:pay|owe)\b[^.!?\n]{0,30}\b(?:unless|until|if)\b|\bonly (?:get )?paid (?:if|when)\b|\bfree unless\b/i;
const AWARD = /\bsuper ?lawyers?\b|\bbest lawyers(?: in america)?\b|\brising stars?\b|\bAV[- ](?:rated|preeminent)\b|\blawyers? of the year\b|\btop (?:\d+|ten|forty) (?:under|trial|lawyers?|attorneys?)\b|\bmillion dollar advocates\b|\baward[- ]winning\b/i;
const AMOUNT = /\$\s?\d[\d,]*(?:\.\d+)?(?![\d,])(?:\s?(?:thousand|million|billion|[km]\b))?(?!\s?(?:an|per|a) (?:hour|month))/i;
/** Talk of how earlier cases ended. */
const RESULT = /\b(?:won|recovered|secured|obtained|verdicts?|settlements?|acquittals?|acquitted|dismissals?)\b/i;

/** Plainer verbs for the ones that need a certificate, so one press fixes the sentence. */
const PLAINER: [RegExp, string][] = [
  [/\bspeciali[sz]es in\b/i, "focuses on"],
  [/\bspeciali[sz]ing in\b/i, "focusing on"],
  [/\bspeciali[sz]ed in\b/i, "focused on"],
  [/\bspeciali[sz]e in\b/i, "focus on"],
  [/\bexpertise in\b/i, "experience in"],
];

function plainer(text: string): AdNote["fix"] {
  for (const [from, to] of PLAINER) {
    const found = from.exec(text);
    if (!found) continue;
    const words = /^[A-Z]/.test(found[0]) ? to[0]!.toUpperCase() + to.slice(1) : to;
    return { label: `Use “${to}”`, text: text.slice(0, found.index) + words + text.slice(found.index + found[0].length) };
  }
  return undefined;
}

/** "Ohio's Rule 7.4 and Indiana's Rule 7.4", at most two named. */
const rules = (found: readonly [string, string][]) => {
  const named = found.slice(0, 2).map(([s, r]) => `${nameOf(s)}’s ${r}`);
  return found.length > 2 ? `${named.join(", ")} and others` : named.join(" and ");
};

/** The first match that isn't a denial ("not board certified"). */
function claimed(re: RegExp, text: string): RegExpExecArray | null {
  const found = re.exec(text);
  return found && /\bnot (?:an? )?$/i.test(text.slice(0, found.index)) ? null : found;
}

/** Whose page the words are on, and what it already says elsewhere. */
interface Speaker {
  firm?: true;
  /** Somebody is named as having certified them. */
  certified: boolean;
  /** It says who pays the costs of a lost case. */
  costs: boolean;
}

function textNotes(text: string, field: AdField, entry: number | undefined, who: Speaker, states: readonly string[]): AdNote[] {
  const notes: AdNote[] = [];
  const add = (id: AdNote["id"], found: RegExpExecArray | null, says: string, more: Partial<AdNote> = {}) => {
    if (found) notes.push({ id, field, ...(entry === undefined ? {} : { entry }), words: found[0].trim(), says, ...more });
  };
  const certified = claimed(CERTIFIED, text);
  if (certified && !who.certified) {
    if (who.firm) add("certified", certified, "Name the lawyer who is, and who certified them. Nearly every state asks for it.");
    else add("certified", certified, "Name who certified you. Nearly every state asks for it.", { must: true });
  }
  if (!certified && !who.certified) {
    const strict = states.flatMap((s) => (STATE_AD_RULES[s]?.specialist ? [[s, STATE_AD_RULES[s].specialist] as const] : []));
    const word = claimed(SPECIALIST, text);
    const hit = word ?? claimed(EXPERT, text);
    const of = (needs: "certificate" | "proof" | "sentence") => strict.filter(([, r]) => r.needs === needs && (word || r.expert)).map(([s, r]): [string, string] => [s, r.rule]);
    const [certificate, proof, sentence] = [of("certificate"), of("proof"), of("sentence")];
    const says =
      certificate.length > 0
        ? `This word needs a certificate under ${rules(certificate)}.`
        : proof.length > 0
          ? `Use this only if you can prove it, under ${rules(proof)}.${proof.some(([s]) => s === "PA") ? " Pennsylvania also wants it to say you aren’t certified." : ""}`
          : sentence.length > 0
            ? "Minnesota’s Rule 7.2 wants the same paragraph to say you aren’t certified by an organization its Board of Legal Certification accredits."
            : null;
    if (says) add("specialist", hit, says, { fix: plainer(text) });
  }
  add("promise", claimed(PROMISE, text), "This reads as a promise about the result, which states treat as misleading.");
  add("comparison", COMPARISON.exec(AWARD.test(text) ? text.replace(AWARD, "") : text), "This compares you with other lawyers. Keep it only if you can prove it.");
  if (!who.costs) add("fee", FEE.exec(text), `Say who pays the costs if the case is lost${who.firm ? ", beside this" : ". You can set it once, under For clients"}.`);
  if (states.includes("CA")) add("award", AWARD.exec(text), `California allows an award only if nobody paid for it and it didn’t come with a membership (${CA_ADS}).`);
  const amount = AMOUNT.exec(text);
  if (states.includes("NV")) add("amount", amount, "Nevada’s Rule 7.2 wants what the client received. If you give the whole sum, add the fees and costs taken from it.");
  else if (states.includes("TX")) add("amount", amount, "If a verdict was later cut or settled for less, Texas’s Rule 7.01 wants what the client got in the end.");
  return notes;
}

/** What a lawyer should look at before their page goes out, in the order of the form. Nothing for a student: theirs isn't an advertisement for legal work. */
export function adNotes(p: MemberProfile, states: readonly string[]): AdNote[] {
  if (!p.practicingLawyer) return [];
  const shown = (field: MemberProfile["hidden"][number]) => !p.hidden.includes(field);
  const who: Speaker = { certified: p.certifications.length > 0, costs: p.feeModels.includes("contingency") && !!p.contingencyCosts };
  const notes: AdNote[] = [];
  if (shown("headline")) notes.push(...textNotes(p.headline, "headline", undefined, who, states));
  if (shown("bio")) notes.push(...textNotes(p.bio, "bio", undefined, who, states));
  p.experience.forEach((e, i) => notes.push(...textNotes([e.title, e.detail].filter(Boolean).join("\n"), "experience", i, who, states).map((n) => ({ ...n, fix: undefined }))));
  if (p.certifications.length > 0) {
    const picky = states.find((s) => STATE_AD_RULES[s]?.certifier);
    const only = picky ? STATE_AD_RULES[picky]!.certifier! : null;
    if (states.includes("WV")) notes.push({ id: "certifier", field: "certifications", says: "West Virginia’s Rule 7.4 doesn’t let a lawyer be called a certified specialist." });
    else if (picky && only) notes.push({ id: "certifier", field: "certifications", says: `${nameOf(picky)}’s ${only.rule} counts only certificates ${only.only}.` });
  }
  const costs = states.filter((s) => STATE_AD_RULES[s]?.costs).map((s): [string, string] => [s, STATE_AD_RULES[s]!.costs!]);
  if (p.feeModels.includes("contingency") && !p.contingencyCosts && costs.length > 0)
    notes.push({ id: "costs", field: "fees", says: `Say who pays the costs if a case is lost. ${rules(costs)} ${costs.length > 1 ? "ask" : "asks"} for it.` });

  const town = shown("location") && p.city !== "";
  const reach = reachNote({ address: town && p.street !== "", contact: p.phone !== "" || (town && p.street !== "") || shown("email"), town }, "a phone number, an email address or your office’s address", states);
  return reach ? [...notes, { id: "reach", field: "contact", says: reach.says }] : notes;
}

/** What the states ask a page to say about where the office is, and what's still missing. */
function reachNote(has: Record<Reach, boolean>, contact: string, states: readonly string[]): { needs: Reach; says: string } | null {
  const missing = states.flatMap((s) => {
    const r = STATE_AD_RULES[s]?.reach;
    return (r?.needs ?? []).filter((n) => !has[n]).map((needs) => ({ state: s, rule: r!.rule, needs }));
  });
  // An address says the most, so one note covers whatever else is missing.
  const most = (["address", "town", "contact"] as const).find((n) => missing.some((m) => m.needs === n));
  if (!most) return null;
  const by = missing.filter((m) => m.needs === most).map((m): [string, string] => [m.state, m.rule]);
  const what = { address: "your office’s address", town: "the town your office is in", contact }[most];
  return { needs: most, says: `Add ${what}. ${rules(by)} ${by.length > 1 ? "ask" : "asks"} for it.` };
}

/** The field is the one the note is about, or the one to fill in. */
export type FirmAdNote = Omit<AdNote, "field" | "entry" | "must"> & { field: "headline" | "about" | "phone" | "street" | "city" };

/** The same look at what a firm writes on its own page. Nothing here holds it back: a firm has no certificates to name. */
export function firmAdNotes(p: Pick<FirmPage, "headline" | "about" | "phone" | "street" | "city">, states: readonly string[]): FirmAdNote[] {
  const all = `${p.headline}\n${p.about}`;
  const who: Speaker = { firm: true, certified: /\bcertified\b[^.!?\n]{0,160}\bby\b/i.test(all), costs: /\b(?:costs?|expenses?)\b/i.test(all) };
  const address = p.street !== "" && p.city !== "";
  const reach = reachNote({ address, contact: p.phone !== "" || address, town: p.city !== "" }, "a phone number or your office’s address", states);
  return [
    ...(["headline", "about"] as const).flatMap((field) => textNotes(p[field], "bio", undefined, who, states).map((n) => ({ ...n, field }))),
    ...(reach ? [{ id: "reach" as const, field: reach.needs === "contact" ? ("phone" as const) : reach.needs === "town" || p.street ? ("city" as const) : ("street" as const), says: reach.says }] : []),
  ];
}

// ───────────────────────────── what a page says by itself ─────────────────────────────

/** Under anything about how earlier cases ended. One wording that meets each state that asks for a line. */
export const PAST_RESULTS =
  "Past results do not guarantee, warrant or predict future results. Every case is different and must be judged on its own merits, and yours may not end the same or a similar way.";

type AdCopy = Pick<ProfileCopy, "name" | "headline" | "bio" | "experience" | "certifications" | "feeModels" | "contingencyCosts" | "contingencyBase">;
const wordsOf = (c: AdCopy) => [c.headline, c.bio, ...(c.experience ?? []).flatMap((e) => [e.title, e.detail])].filter(Boolean).join("\n");

/** Whether the headline or the text about them talks of money or how a case ended. (Experience always carries the line.) */
export const tellsResults = (c: AdCopy): boolean => {
  const text = [c.headline, c.bio].filter(Boolean).join("\n");
  return AMOUNT.test(text) || RESULT.test(text);
};

/** What a way of charging means, with what this lawyer said about costs. A contingent fee without that leaves out the part people get wrong. */
export function feeMeans(id: string, c: Pick<AdCopy, "contingencyCosts" | "contingencyBase">, states: readonly string[] = []): string {
  if (id !== "contingency") return FEE_MEANS[id] ?? "";
  const share = c.contingencyBase
    ? `Their fee is a share of what you recover, worked out ${c.contingencyBase === "before" ? "before the case’s costs come off" : "after the case’s costs come off"}.`
    : FEE_MEANS.contingency!;
  const costs = {
    client: "If you lose, there’s no fee, but you still pay the costs, like filing fees and experts.",
    firm: "If you lose, there’s no fee and you don’t pay the costs.",
    depends: "If you lose, there’s no fee, but you may still pay the costs. Ask before you sign.",
  };
  return [
    share,
    c.contingencyCosts ? costs[c.contingencyCosts] : "Ask who pays the costs, like filing fees and experts, if you lose.",
    ...(states.includes("NV") ? ["You may have to pay the other side’s fees and costs."] : []),
  ].join(" ");
}

const HAWAII = "The Supreme Court of Hawai‘i grants Hawai‘i certification only to lawyers in good standing who have successfully completed a specialty program accredited by the American Bar Association.";
const ILLINOIS = (what: string) => `The Supreme Court of Illinois does not recognize certifications of specialties in the practice of law, and ${what} is not a requirement to practice law in Illinois.`;
const MISSOURI = "Neither the Supreme Court of Missouri nor The Missouri Bar reviews or approves certifying organizations or specialist designations.";
const RHODE_ISLAND = "The Rhode Island Supreme Court licenses all lawyers in the general practice of law. The court does not license or certify any lawyer as an expert or specialist in any particular field of practice.";

/** "Certified by the National Board of Trial Advocacy", or "Certified by NBTA": a board or a court takes "the". */
export function certifiedBy(c: Pick<Certification, "by">): string {
  const name = c.by.trim().replace(/^the\s+/i, "");
  return `Certified by ${name !== c.by.trim() || /\b(?:board|association|court|bar|college|academy|institute|council|commission|society|foundation|center)\b/i.test(name) ? "the " : ""}${name}`;
}

/** What stands beside one certification: who approves the organization that gave it. */
export function certificationStanding(c: Certification): string {
  if (c.approved === "aba") return "This organization is accredited by the American Bar Association.";
  if (c.approved === "state") return "This certification is given or approved by a state’s court or bar.";
  // The words Massachusetts' Rule 7.2 gives for this, which say it for everyone.
  return "The certifying organization is a private organization, whose standards for certification are not regulated by a state authority or the American Bar Association.";
}

/** The sentences some states want under any certification. */
export function certificationLines(certs: readonly Certification[], states: readonly string[]): string[] {
  if (certs.length === 0) return [];
  const none = (s: string) => certs.some((c) => c.approved !== "aba") && states.includes(s);
  return [
    ...(states.includes("IL") ? [ILLINOIS("a certificate")] : []),
    ...(states.includes("MO") ? [MISSOURI] : []),
    ...(states.includes("RI") ? [RHODE_ISLAND] : []),
    ...(states.includes("HI") ? [HAWAII] : []),
    ...(none("ND") ? ["There is no procedure in North Dakota for approving certifying organizations."] : []),
    ...(none("VT") ? ["There is no procedure in Vermont for approving certifying organizations."] : []),
    ...(states.includes("OK") ? ["Certifications from other states are not recognized by the Supreme Court of the State of Oklahoma."] : []),
  ];
}

/** The foot of a lawyer's page: what is left for the whole of it. */
export function closingLines(c: AdCopy, states: readonly string[]): string[] {
  return linesUnder(wordsOf(c), { results: tellsResults(c) && !c.experience?.length, certified: !!c.certifications?.length }, states);
}

/** The foot of a firm's page. */
export function firmClosingLines(p: { headline: string | null; about: string | null }, states: readonly string[]): string[] {
  const text = [p.headline, p.about].filter(Boolean).join("\n");
  return linesUnder(text, { results: AMOUNT.test(text) || RESULT.test(text), certified: false }, states);
}

function linesUnder(text: string, has: { results: boolean; certified: boolean }, states: readonly string[]): string[] {
  const award = AWARD.test(text);
  return [
    ...(has.results ? [PAST_RESULTS] : []),
    ...(states.includes("NJ") && (award || COMPARISON.test(text)) ? ["No aspect of this advertisement has been approved by the Supreme Court of New Jersey."] : []),
    ...(states.includes("IL") && award && !has.certified ? [ILLINOIS("an award or recognition")] : []),
    ...(states.includes("MO") && SPECIALIST.test(text) && !has.certified ? [MISSOURI] : []),
    ...(states.includes("MO") ? ["The choice of a lawyer is an important decision and should not be based solely upon advertisements."] : []),
  ];
}
