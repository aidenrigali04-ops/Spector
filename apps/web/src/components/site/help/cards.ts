import { ARTICLES } from "./articles";
import pictures from "./pictures.json";
import type { HelpArticle, HelpGroup, Pictures, Shot } from "./types";

/* The articles as the pages need them: put with their pictures, and in the order they're listed. */

export const HELP = "/help";
export const helpPath = (slug: string) => `${HELP}/${slug}`;

export const GROUPS: Record<HelpGroup, string> = {
  start: "Getting started",
  clients: "Clients and matters",
  documents: "Documents",
  agreements: "Agreements",
  invoices: "Time and invoices",
  calendar: "Calendar and meetings",
  answers: "Answers and citations",
  page: "Your public page",
};

/** What the front page needs of an article, and nothing more: this crosses to the browser. */
export interface HelpCard {
  slug: string;
  /** Ends the question "How do I …". */
  ask: string;
  short: string;
  also: string;
  /** Where to begin: the first step's picture. */
  shot: Shot;
  zoom?: number;
}

const PICTURES = pictures as unknown as Record<string, Pictures>;
export const picturesOf = (slug: string): Pictures => PICTURES[slug] ?? { taken: "", shots: [] };

export const helpAt = (slug: string): HelpArticle | undefined => ARTICLES.find((a) => a.slug === slug);
export const inGroup = (group: HelpGroup) => ARTICLES.filter((a) => a.group === group);
export const cardOf = ({ slug, ask, short, also, steps }: HelpArticle): HelpCard => ({ slug, ask, short, also, shot: picturesOf(slug).shots[0]!, ...(steps[0]!.zoom ? { zoom: steps[0]!.zoom } : {}) });

/** A step's words, with what's on the screen marked: [["Press ", false], ["Send", true], [".", false]]. */
export type Said = [words: string, onScreen: boolean][];
export const said = (say: string): Said => say.split("**").flatMap((words, i) => (words ? [[words, i % 2 === 1] as [string, boolean]] : []));
export const plainly = (say: string) => say.replaceAll("**", "");
