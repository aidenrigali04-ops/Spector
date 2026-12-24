/*
 * Who has to be there when each paper is signed, in four states. Read at each state's own code in December 2026; the
 * page links to the section it came from.
 */

export const PAPERS = { will: "Will", power: "Power of attorney", health: "Health care proxy", trust: "Living trust" } as const;
export type Paper = keyof typeof PAPERS;
export const STATES = { ca: "California", fl: "Florida", ny: "New York", tx: "Texas" } as const;
export type State = keyof typeof STATES;

/** Whether a chair is needed, one of two ways to do it, worth having, or not at the table. */
export type Chair = "yes" | "or" | "better" | "no";

export interface Signing {
  witnesses: Chair;
  notary: Chair;
  agent?: true;
  /** Who's at the table, in a sentence. */
  who: string;
  note: string;
  law: { name: string; href: string }[];
}

const ca = (n: string) => `https://california.public.law/codes/probate_code_section_${n}`;
const fl = (n: string) => `https://m.flsenate.gov/Statutes/${n}`;
const NY_WILL = "https://newyork.public.law/laws/n.y._estates,_powers_and_trusts_law_section_3-2.1";
const NY_TRUST = "https://newyork.public.law/laws/n.y._estates,_powers_and_trusts_law_section_7-1.17";
const NY_POWER = "https://newyork.public.law/laws/n.y._general_obligations_law_section_5-1501b";
const NY_PROXY = "https://newyork.public.law/laws/n.y._public_health_law_section_2981";
const tx = (n: string) => `https://statutes.capitol.texas.gov/Docs/${n}`;

export const SIGNINGS: Record<Paper, Record<State, Signing>> = {
  will: {
    ca: {
      witnesses: "yes",
      notary: "no",
      who: "Your client and two witnesses, all there at the same time.",
      note: "If one of the two is left something, the law presumes they pressed for it.",
      law: [
        { name: "Probate Code § 6110", href: ca("6110") },
        { name: "§ 6112", href: ca("6112") },
      ],
    },
    fl: {
      witnesses: "yes",
      notary: "better",
      who: "Your client and two witnesses, who sign in front of each other.",
      note: "A notary makes the will self-proving, so nobody has to find the witnesses years later.",
      law: [
        { name: "Fla. Stat. § 732.502", href: fl("732.502") },
        { name: "§ 732.503", href: fl("732.503") },
      ],
    },
    ny: {
      witnesses: "yes",
      notary: "no",
      who: "Your client and at least two witnesses.",
      note: "Both witnesses have to sign within one 30-day period, and add their addresses.",
      law: [{ name: "EPTL § 3-2.1", href: NY_WILL }],
    },
    tx: {
      witnesses: "yes",
      notary: "better",
      who: "Your client and two witnesses, each at least 14 years old.",
      note: "A notary makes the will self-proving, so nobody has to find the witnesses years later.",
      law: [{ name: "Estates Code §§ 251.051, 251.104", href: tx("ES/htm/ES.251.htm") }],
    },
  },
  power: {
    ca: {
      witnesses: "or",
      notary: "yes",
      who: "Your client and a notary. Or two witnesses in the notary’s place.",
      note: "Choose the notary if it might ever be used to sell the house.",
      law: [{ name: "Probate Code § 4121", href: ca("4121") }],
    },
    fl: {
      witnesses: "yes",
      notary: "yes",
      who: "Your client, two witnesses and a notary.",
      note: "The statute asks for all of them, so book them together.",
      law: [{ name: "Fla. Stat. § 709.2105", href: fl("709.2105") }],
    },
    ny: {
      witnesses: "yes",
      notary: "yes",
      agent: true,
      who: "Your client, two witnesses and a notary, who can be one of the two. The agent signs as well.",
      note: "The agent can sign on another day, in front of a notary too.",
      law: [{ name: "General Obligations Law § 5-1501B", href: NY_POWER }],
    },
    tx: {
      witnesses: "no",
      notary: "yes",
      who: "Your client and a notary.",
      note: "It also has to say that it goes on working if your client becomes ill.",
      law: [{ name: "Estates Code § 751.0021", href: tx("ES/htm/ES.751.htm") }],
    },
  },
  health: {
    ca: {
      witnesses: "yes",
      notary: "or",
      who: "Your client and two witnesses. Or a notary in their place.",
      note: "The agent can’t be a witness, and one of the two must be no relation and inherit nothing.",
      law: [
        { name: "Probate Code § 4673", href: ca("4673") },
        { name: "§ 4674", href: ca("4674") },
      ],
    },
    fl: {
      witnesses: "yes",
      notary: "no",
      who: "Your client and two adult witnesses.",
      note: "The person being named can’t be one, and one of the two can’t be the spouse or a blood relative.",
      law: [{ name: "Fla. Stat. § 765.202", href: fl("765.202") }],
    },
    ny: {
      witnesses: "yes",
      notary: "no",
      who: "Your client and two adult witnesses.",
      note: "The person being named can’t be one of them.",
      law: [{ name: "Public Health Law § 2981", href: NY_PROXY }],
    },
    tx: {
      witnesses: "yes",
      notary: "or",
      who: "Your client and two adult witnesses. Or a notary in their place.",
      note: "One of the two can’t be the agent, a relative, an heir or the doctor.",
      law: [{ name: "Health and Safety Code §§ 166.003, 166.154", href: tx("HS/htm/HS.166.htm") }],
    },
  },
  trust: {
    ca: {
      witnesses: "no",
      notary: "no",
      who: "Only your client.",
      note: "A trust that holds land has to be in writing and signed. The deed that puts the house in it still needs a notary.",
      law: [{ name: "Probate Code § 15206", href: ca("15206") }],
    },
    fl: {
      witnesses: "yes",
      notary: "no",
      who: "Your client and two witnesses, as for a will.",
      note: "It’s the part that gives things away at death that needs them.",
      law: [{ name: "Fla. Stat. § 736.0403", href: fl("736.0403") }],
    },
    ny: {
      witnesses: "or",
      notary: "yes",
      who: "Your client and a notary. Or two witnesses in the notary’s place.",
      note: "If your client isn’t the only trustee, one of the others signs as well.",
      law: [{ name: "EPTL § 7-1.17", href: NY_TRUST }],
    },
    tx: {
      witnesses: "no",
      notary: "no",
      who: "Only your client.",
      note: "The terms have to be in writing, with your client’s signature. The deed that puts the house in it still needs a notary.",
      law: [{ name: "Property Code § 112.004", href: tx("PR/htm/PR.112.htm") }],
    },
  },
};
