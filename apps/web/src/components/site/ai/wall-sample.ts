import type { ChatAnswer } from "@spector/core";

/*
 * The hero of /ai-for-law-firms: two people at the site's sample firm (the one on /product/security) ask the same two
 * questions. Who can open a matter follows the app's own three settings. Everyone and everything here is invented.
 */
export type Desk = "dana" | "theo";
export const DESKS: { id: Desk; name: string; first: string; initials: string; tint: "navy" | "grey"; line: string }[] = [
  { id: "dana", name: "Dana Hale", first: "Dana", initials: "DH", tint: "navy", line: "Runs the case against Harbor Point" },
  { id: "theo", name: "Theo Brandt", first: "Theo", initials: "TB", tint: "grey", line: "Worked for Harbor Point until 2024" },
];

export type MatterId = "ellis" | "bakery" | "marsh" | "okafor";
export interface WallMatter {
  id: MatterId;
  name: string;
  access: "Walled" | "Open to firm";
  /** Who's on its team, when that decides who can open it. */
  team?: Desk[];
}
export const MATTERS: WallMatter[] = [
  { id: "ellis", name: "Ellis v. Harbor Point", access: "Walled", team: ["dana"] },
  { id: "bakery", name: "Vale Bakery lease", access: "Open to firm" },
  { id: "marsh", name: "Marsh estate plan", access: "Open to firm" },
  { id: "okafor", name: "Okafor site claim", access: "Open to firm" },
];
export const canOpen = (who: Desk, m: WallMatter) => m.access === "Open to firm" || (m.team ?? []).includes(who);

const quote = (q: string) => ({ kind: "document" as const, quote: q });
export interface WallAsk {
  id: string;
  ask: string;
  matter: MatterId;
  from: string;
  passage: string;
  answer: ChatAnswer;
}
export const WALL_ASKS: WallAsk[] = [
  {
    id: "offer",
    ask: "What has Harbor Point offered?",
    matter: "ellis",
    from: "Letter from Harbor Point’s lawyer, December 15",
    passage: "Harbor Point will pay $18,000 to resolve every claim, known or unknown, if Ellis accepts before the mediation on January 8.",
    answer: {
      bottomLine: "$18,000, if Ellis accepts before the mediation on January 8.",
      why: [{ point: "It’s in writing, from their lawyer.", source: quote("Harbor Point will pay $18,000") }],
      missing: [{ flag: "It also ends claims nobody has looked at yet.", severity: "high", source: quote("every claim, known or unknown") }],
      nextStep: "Ask Ellis before January 8, and ask Harbor Point for a narrower release.",
      notInRecord: false,
    },
  },
  {
    id: "lease",
    ask: "When can Vale Bakery end its lease?",
    matter: "bakery",
    from: "Vale Bakery lease, Section 12",
    passage: "Tenant may end this lease after March 31, 2028, on ninety days’ written notice and by paying two months’ rent.",
    answer: {
      bottomLine: "After March 31, 2028, with ninety days’ notice.",
      why: [{ point: "Section 12 lets the tenant leave before the lease runs out.", source: quote("Tenant may end this lease after March 31, 2028") }],
      missing: [{ flag: "Leaving early costs two months’ rent.", severity: "medium", source: quote("by paying two months’ rent") }],
      nextStep: "Ask the owner whether they want to leave, and when.",
      notInRecord: false,
    },
  },
];

/** What someone gets who can't open the matter: the answer for a matter that isn't there. */
export const NOTHING: ChatAnswer = {
  kind: "general",
  text: "I don’t have anything about an offer from Harbor Point. If you have something in writing, attach it and ask again.",
  general: true,
  citations: [],
  quotes: [],
};
