/** What a letter can be about, as the end of "I'm writing about". The ids are the database's too (site_inquiries.topic). */
export const TOPICS = [
  { id: "price", label: "a price for my firm", prompt: "What do you use now, and what would you like to be different?" },
  { id: "move", label: "moving my firm to Spector", prompt: "What are you moving from, and roughly how much is in it?" },
  { id: "how", label: "how Spector works", prompt: "What would you like to know?" },
  { id: "problem", label: "something that isn’t working", prompt: "What were you doing, and what happened instead?" },
  { id: "profile", label: "a page in the directory", prompt: "Whose page is it, and what’s wrong or missing?" },
  { id: "privacy", label: "security or my data", prompt: "What would you like to ask?" },
  { id: "lawyer", label: "finding a lawyer", prompt: "What are you looking for?" },
  { id: "other", label: "something else", prompt: "Go ahead." },
] as const;

export type TopicId = (typeof TOPICS)[number]["id"];
export const TOPIC_IDS = TOPICS.map((t) => t.id) as [TopicId, ...TopicId[]];
/** Someone who came to sign up before it opened (sign-up/closed-sign-up.tsx). In the same list, and not a choice on the letter. */
export const ACCESS = "access";
export type LetterTopic = TopicId | typeof ACCESS;
export const topicLabel = (id: LetterTopic) => (id === ACCESS ? "sign-up, once it opens" : TOPICS.find((t) => t.id === id)!.label);
export const isTopic = (id: string | null): id is TopicId => TOPICS.some((t) => t.id === id);

/** A firm asking for a price or a move says how big it is; that's enough to answer, so its message can be empty. */
export const aboutFirm = (id: TopicId) => id === "price" || id === "move";

export const FIRM_SIZES = [
  { id: "1", label: "just me" },
  { id: "2-5", label: "2 to 5 people" },
  { id: "6-20", label: "6 to 20 people" },
  { id: "21-100", label: "21 to 100 people" },
  { id: "100+", label: "more than 100 people" },
] as const;
