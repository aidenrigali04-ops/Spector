/*
 * What a help article is made of (S22). An article is data, and it's used twice: the site reads it out, and
 * e2e/help-steps.spec.ts carries every step out in the product, checks that the words in it are on the screen, and
 * takes its pictures. So a button that's renamed fails a test before it misleads anyone.
 */

/** A control as a person finds it: what kind it is, and the words on it (or read out for it). */
export interface Control {
  role:
    | "article"
    | "button"
    | "checkbox"
    | "combobox"
    | "dialog"
    | "group"
    | "heading"
    | "link"
    | "listitem"
    | "menuitem"
    | "menuitemradio"
    | "option"
    | "radio"
    | "region"
    | "row"
    | "searchbox"
    | "spinbutton"
    | "status"
    | "switch"
    | "tab"
    | "table"
    /** Plain words, found by the words themselves. */
    | "text"
    | "textbox";
  name: string;
  /** The name only begins this way: the rest is a count, a date or a shortcut. */
  begins?: true;
  /** The one inside this dialog, region or menu. */
  inside?: Control;
  /** Which of several alike, from 0. The first by default. */
  nth?: number;
}

/** One thing done in the product. Nothing but `at`: press it. */
export interface Act {
  at: Control;
  /** Typed into it. A date box takes "yesterday" or "next Wednesday at 10:00", worked out when the pictures are taken. */
  type?: string;
  /** Chosen from it, when it's the browser's own list. */
  choose?: string;
  /** A file from e2e/help-files put into the file field beside it. */
  attach?: string;
  /** Pressed with it in focus. */
  key?: string;
  /** Selected, the whole paragraph of it. */
  select?: true;
  /** Typed where the cursor already is. */
  write?: string;
  /** Only waited for: the test touches nothing. */
  look?: true;
}

export interface HelpStep extends Act {
  /** What to do. Words between ** are on the screen exactly as written. */
  say: string;
  /** Its control only shows under the pointer, so the pointer goes there before the picture. */
  hover?: true;
  /** Done before the picture is taken, with no picture of their own: opening a menu, filling in the rest of a form. */
  first?: Act[];
  /** How close the picture comes. 1 is the product's own size. */
  zoom?: number;
}

export type HelpGroup = "start" | "clients" | "documents" | "agreements" | "invoices" | "calendar" | "answers" | "page";

export interface HelpArticle {
  slug: string;
  group: HelpGroup;
  /** Ends the question "How do I …": "add a client". */
  ask: string;
  /** The answer in a sentence or two, for someone who knows their way around, and for a search result. */
  short: string;
  /** Other words people use for it. Only the search reads these. */
  also: string;
  /** Where the test begins. */
  from: `/${string}`;
  /** Who does it in the test, by first name, when it isn't Dana. */
  as?: string;
  /** Done at the firm before the first step, so there's something to show. The reader isn't told. */
  before?: Act[];
  steps: HelpStep[];
  /** What it looks like when it's done. */
  done: Omit<HelpStep, "look" | "type" | "choose" | "attach" | "key" | "select" | "write">;
  /** What else is worth knowing: who may do it, what happens next, what to do if it goes wrong. */
  notes: { title: string; body: string }[];
  /** What people ask next. */
  next: string[];
  /** The same place in the sample firm, open to anyone. */
  practise?: `/try${string}`;
}

/** A picture of the product's window (1280 by 800), and where on it to look: left, top, width, height. */
export interface Shot {
  src: string;
  box: [x: number, y: number, w: number, h: number];
}

/** What the recorder writes for an article: a picture for each step, the last one for when it's done. */
export interface Pictures {
  /** The day they were taken, as 2026-12-23. */
  taken: string;
  shots: Shot[];
}
