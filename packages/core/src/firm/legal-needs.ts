import { US_STATES, type PracticeAreaId } from "./profile";

/*
 * What someone looking for a lawyer types, read without any model: "my landlord won't return my deposit in Newark" is
 * Real estate, and Newark. Only plain, common ways of saying things are here. What isn't recognised is searched for as
 * typed, and the page always says how it read the words, with a way to undo it.
 */

/** One plain situation for each area, as a client would say it. */
export const SITUATIONS: readonly { area: PracticeAreaId; says: string }[] = [
  { area: "family", says: "Divorce, custody or support" },
  { area: "personal_injury", says: "Hurt in an accident" },
  { area: "criminal_defense", says: "Arrested or charged" },
  { area: "real_estate", says: "A landlord, lease or home sale" },
  { area: "employment", says: "Fired, underpaid or mistreated at work" },
  { area: "immigration", says: "A visa, green card or citizenship" },
  { area: "estate_planning", says: "A will, a trust or someone's estate" },
  { area: "bankruptcy", says: "Debt you can't pay" },
  { area: "business", says: "Starting or running a business" },
  { area: "litigation", says: "Suing someone, or being sued" },
  { area: "tax", says: "Trouble with the IRS or a tax bill" },
  { area: "intellectual_property", says: "Protecting a name, a work or an idea" },
];

/** Tried in order: the particular before the general (a work injury is an injury before it's about work). */
const NEEDS: readonly [PracticeAreaId, RegExp][] = [
  ["criminal_defense", /\b(arrest(ed)?|criminal|dui|dwi|misdemeanou?r|felony|expunge\w*|shoplift\w*|drug charges?|charged with|bail|in jail|probation)\b/],
  ["immigration", /\b(immigration|immigrants?|visas?|green card|deport\w*|asylum|citizenship|naturali[sz]\w*|h-?1b|daca|work permit|undocumented)\b/],
  ["bankruptcy", /\b(bankrupt\w*|chapter (7|11|13)|debts?|creditors?|debt collectors?|garnish\w*|foreclos\w*)\b/],
  ["family", /\b(divorc\w*|custody|child support|alimony|spousal support|prenup\w*|postnup\w*|adopt(ion|ing)?|paternity|visitation|separation agreement|legal separation|family (law|court)|domestic (violence|abuse)|restraining order|order of protection|protective order|guardianship)\b/],
  ["personal_injury", /\b(injur\w*|accidents?|car (crash|wreck)|crash(ed)?|slip and fall|slipped|malpractice|dog bite|bitten|hurt|wrongful death|whiplash|workers'? comp\w*)\b/],
  ["employment", /\b(fired|laid off|layoffs?|wrongful(ly)? terminat\w*|terminated|unpaid (wages|overtime)|overtime|wages|employers?|employment|my (boss|job)|harass(ed|ment) at work|workplace|discriminat\w*|severance|non-?compete)\b/],
  ["real_estate", /\b(landlords?|tenants?|evict\w*|leases?|security deposit|deposit|rent|zoning|real estate|property line|(buy|buying|sell|selling) (a|my|our) (home|house|condo|apartment)|home sale|closing on|hoa|mortgage)\b/],
  ["estate_planning", /\b(a will|my will|wills|living will|probate|estate plan\w*|inherit\w*|trusts?|power of attorney|executor|passed away|died)\b/],
  ["tax", /\b(irs|tax(es)?|audit(ed)?|back taxes|tax lien)\b/],
  ["intellectual_property", /\b(trademarks?|patents?|copyright\w*|intellectual property|invent(ion|ed)|plagiari\w*|logo)\b/],
  ["business", /\b(llc|incorporat\w*|start(ing)? a (business|company)|my (business|company|startup)|startup|business (law|partner)|partnership|operating agreement|contracts?|franchise|shareholders?)\b/],
  ["litigation", /\b(sued|suing|sue|lawsuits?|litigation|small claims|served (with )?papers|summons)\b/],
];

const DANGER = /\b(domestic (violence|abuse)|abus(e|ed|ive|ing)|restraining order|order of protection|protective order|hits? me|hitting me|threaten\w* (me|to (hurt|kill))|stalk\w*|afraid of my)\b/;

/** Languages people ask for by name. */
export const COMMON_LANGUAGES = [
  "Arabic", "Armenian", "Bengali", "Cantonese", "Chinese", "Farsi", "French", "German", "Greek", "Gujarati", "Haitian Creole", "Hebrew", "Hindi", "Italian",
  "Japanese", "Korean", "Mandarin", "Polish", "Portuguese", "Punjabi", "Russian", "Somali", "Spanish", "Swahili", "Tagalog", "Turkish", "Ukrainian", "Urdu", "Vietnamese", "Yiddish",
] as const;

export interface LegalNeed {
  area: PracticeAreaId | null;
  /** A state named in the words ("in New Jersey"). */
  state: string | null;
  language: string | null;
  /** The words suggest someone may be hurting them: the page puts help first. */
  danger: boolean;
  /** What's left once the area, state and language are taken out. */
  rest: string;
}

const has = (text: string, phrase: string) => new RegExp(`\\b${phrase}\\b`).test(text);

export function readLegalNeed(q: string): LegalNeed {
  let rest = q.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  const danger = DANGER.test(rest);
  const found = NEEDS.find(([, words]) => words.test(rest));
  if (found) rest = rest.replace(new RegExp(found[1].source, "g"), " ");
  // The longest name first, so West Virginia isn't read as Virginia.
  const state = [...US_STATES].sort((a, b) => b.name.length - a.name.length).find((s) => has(rest, s.name.toLowerCase())) ?? null;
  if (state) rest = rest.replace(state.name.toLowerCase(), " ");
  const language = COMMON_LANGUAGES.find((l) => has(rest, l.toLowerCase())) ?? null;
  if (language) rest = rest.replace(language.toLowerCase(), " ");
  return { area: found?.[0] ?? null, state: state?.code ?? null, language, danger, rest: rest.replace(/\s+/g, " ").trim() };
}

// ───────────────────────────── working with clients ─────────────────────────────

export const MEETS = [
  { id: "office", label: "In person" },
  { id: "video", label: "Video" },
  { id: "phone", label: "Phone" },
] as const;
export type MeetId = (typeof MEETS)[number]["id"];

export const CONSULT_LENGTHS = [15, 30, 45, 60] as const;
export const CONSULT_FEE_MAX = 5000;

/** What each way of charging means, for someone who has never hired a lawyer. */
export const FEE_MEANS: Record<string, string> = {
  hourly: "You pay for the time they spend.",
  flat: "One price for the work, agreed first.",
  contingency: "Their fee is a share of what you recover.",
  retainer: "You pay an amount up front, and work is billed against it.",
  subscription: "A set price each month.",
};

/** "Free, 30 minutes", "$150, 60 minutes", "Free"; null when the lawyer hasn't said. */
export function consultLine(fee?: number | null, minutes?: number | null): string | null {
  if (fee === null || fee === undefined) return null;
  const price = fee === 0 ? "Free" : `$${fee.toLocaleString("en-US")}`;
  return minutes ? `${price}, ${minutes} minutes` : price;
}
