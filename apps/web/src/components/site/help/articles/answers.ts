import { button, choice, field, link, option, picker, region, tab, table, words } from "../controls";
import type { Act, HelpArticle } from "../types";

const QUESTION = "When does this lease end, and can we renew it?";
const LEASE = "Pier 4 warehouse lease.docx";

/** A question put to a document, start to finish, for an article that begins with the answer. */
const ASKED: Act[] = [
  { at: button("Attach a file"), attach: LEASE },
  { at: button("Client") },
  { at: option("Bellhaven Marine Supply Inc. Bellhaven lease renewal") },
  { at: picker("Message Spector"), type: QUESTION },
  { at: button("Send") },
];

export const ANSWERS: HelpArticle[] = [
  {
    slug: "check-citations",
    group: "answers",
    ask: "check the citations in a brief",
    short: "On the home page, press Citations, attach the brief and press Check citations. The cases that don’t exist, or don’t say what the brief says, come first.",
    also: "cite check citation checker fake case made up hallucination hallucinated verify verified cases real quote quotation motion authority shepardize keycite",
    from: "/dashboard",
    steps: [
      { say: "On the home page, press **Citations**.", at: tab("Citations") },
      { say: "Press **Attach** and choose the brief. You can also paste the citations.", at: button("Attach a file"), attach: "Coastline opposition brief.txt" },
      { say: "Press **Check citations**.", at: button("Check citations") },
    ],
    done: { say: "The ones to look at come first. Press one to see what the brief says and what the record says.", at: region("What needs attention") },
    notes: [
      { title: "What the results mean", body: "Verified: every check that ran passed. Mismatch: the case is real, but a name, year, court, page or quotation is different. Not found: there’s no case at that citation. Needs review: a person has to decide." },
      { title: "It isn’t a citator", body: "Spector looks for signs that a case was overruled or questioned, and it can miss them. Read the cases, and run your own citator before you file." },
      { title: "What you can give it", body: "A Word file, a PDF or plain text, up to 4 MB and 150 citations. Statutes, rules and record cites are listed as unchecked." },
    ],
    next: ["see-where-an-answer-came-from", "ask-about-a-document"],
    practise: "/try",
  },
  {
    slug: "ask-about-a-document",
    group: "answers",
    ask: "ask a question about a document",
    short: "On the home page, attach the document, pick the client’s matter and ask. The answer quotes the words it rests on.",
    also: "ai question answer chat lease contract pdf read summarize summary find clause what does it say when does it end",
    from: "/dashboard",
    steps: [
      { say: "On the home page, press **Attach** and choose the document.", at: button("Attach a file"), attach: LEASE },
      { say: "Press **Client** and pick the matter it’s about.", first: [{ at: button("Client") }], at: option("Bellhaven Marine Supply Inc. Bellhaven lease renewal") },
      { say: "Ask in your own words, then press **Send**.", first: [{ at: picker("Message Spector"), type: QUESTION }], at: button("Send") },
    ],
    done: { say: "The answer comes first, then the reasons. Each one says whether its quotation matches the document.", at: region("Why") },
    notes: [
      { title: "When it isn’t in your document", body: "The point is marked “Not from the record”. Check it somewhere else before you rely on it." },
      { title: "Keep what it found", body: "Under the answer, Spector offers facts worth keeping, like the day the lease ends. Press Add and it goes on the matter’s fact sheet." },
      { title: "Who can see the chat", body: "Only you. To pass an answer on, open its Defense Report and save it as a PDF." },
    ],
    next: ["see-where-an-answer-came-from", "check-citations", "change-how-spector-answers"],
    practise: "/try",
  },
  {
    slug: "see-where-an-answer-came-from",
    group: "answers",
    ask: "see where an answer came from",
    short: "Every reason under an answer shows the words it rests on. Press Defense Report for the whole list, ready to print.",
    also: "source sources proof defend defense report quote cite support evidence verify trust accurate accuracy hallucination print",
    from: "/dashboard",
    steps: [
      { say: "Look under the answer. **Why** gives each reason, and says whether its quotation matches the document.", first: ASKED, at: region("Why"), look: true },
      { say: "Press **Defense Report**.", at: link("Defense Report") },
    ],
    done: { say: "It lists every statement with the exact words behind it. Print it, or save it as a PDF for the file.", at: button("Print or save as PDF") },
    notes: [
      { title: "An answer is as strong as its weakest reason", body: "If one reason can’t be confirmed, the answer says so too." },
      { title: "It checks the words, not the judgment", body: "A quotation that matches is really in the document. Whether it answers your question is still yours to decide." },
    ],
    next: ["ask-about-a-document", "check-citations", "see-what-the-ai-was-used-for"],
    practise: "/try",
  },
  {
    slug: "change-how-spector-answers",
    group: "answers",
    ask: "change how Spector answers me",
    short: "In Settings, open Answer preferences. Choose the length, your usual jurisdiction and the citation style, then save.",
    also: "answer preferences length short long jurisdiction state citation style bluebook tone remember memory forget",
    from: "/settings",
    steps: [
      { say: "In Settings, open **Answer preferences**.", at: link("Answer preferences") },
      { say: "Under **Answers**, choose how long you want them.", at: choice("Short") },
      { say: "Write your **Default jurisdiction**. It’s used when a matter doesn’t set one.", at: field("Default jurisdiction"), type: "New Jersey" },
      { say: "Choose a **Citation style**, then press **Save**.", at: button("Save") },
    ],
    done: { say: "It counts from your next question, and only for you.", at: words("Answer settings saved.") },
    notes: [
      { title: "Things to remember", body: "Type /remember in a chat, then what you want Spector to keep in mind. Everything it remembers is listed at the bottom of this page, where you can delete it." },
      { title: "One question, another length", body: "Say so in the question: “in two sentences”, or “in detail”." },
    ],
    next: ["ask-about-a-document", "choose-my-notifications"],
  },
  {
    slug: "see-what-the-ai-was-used-for",
    group: "answers",
    ask: "see what the AI was used for",
    short: "In Settings, open AI work log. It lists every AI call: who asked, what it was for and what it cost.",
    also: "ai work log usage cost spend record audit supervise supervision ethics policy who used compliance track",
    from: "/settings",
    before: [
      { at: button("New chat", { begins: true }) },
      { at: picker("Message Spector"), type: "Write a short note telling a client their hearing moved to next Tuesday." },
      { at: button("Send") },
      { at: link("Defense Report"), look: true },
    ],
    steps: [{ say: "In Settings, open **AI work log**.", at: link("AI work log") }],
    done: { say: "The newest is at the top, with what the firm has spent this month above it.", at: table("AI calls") },
    notes: [
      { title: "Who sees what", body: "Owners and admins see the whole firm’s. Everyone else sees their own." },
      { title: "It can’t be changed", body: "Nobody can edit or delete an entry, so it’s a record you can point to if a client or a court asks." },
      { title: "What people did", body: "That’s the Audit log, just below it in Settings: who did what at the firm, and when." },
    ],
    next: ["see-where-an-answer-came-from", "invite-my-team"],
  },
];
