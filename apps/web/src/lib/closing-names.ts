import type { CheckKind } from "./closing";

/** What a check is about, for a sentence: "asked you to see to the open tasks". */
export const CHECK_NAMES: Record<CheckKind, string> = {
  tasks: "the open tasks",
  dates: "the dates and deadlines",
  agreements: "the unsigned agreements",
  discovery: "the discovery requests",
  offers: "the open offers",
  waiting: "what's still asked for or promised",
  releases: "the documents on their way out",
  cover: "the cover",
  billing: "the billing",
  held_money: "the money held for it",
  closing_letter: "the closing letter",
  originals: "the client's original documents",
  hold: "the legal hold",
};
