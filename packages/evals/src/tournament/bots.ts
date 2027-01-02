/**
 * The bots: kinds of lawyer, each asking the same legal question its own way. A bot changes the words, never the law,
 * so what a right answer holds stays known. Deterministic: the same bot asks the same thing every run.
 */
export interface Bot {
  id: string;
  ask(question: string): string;
}
const lower = (q: string) => q.charAt(0).toLowerCase() + q.slice(1);
const bare = (q: string) => lower(q).replace(/\?$/, "");
/** Two letters swapped in every fourth long word, as a hurried typist does. */
const typos = (q: string) => {
  let n = 0;
  return q.replace(/[A-Za-z]{6,}/g, (w) => (n++ % 4 === 0 ? w.slice(0, 2) + w[3] + w[2] + w.slice(4) : w));
};
const bot = (id: string, ask: Bot["ask"]): Bot => ({ id, ask });

export const BOTS: readonly Bot[] = [
  bot("plain", (q) => q),
  bot("rushed-partner", (q) => `need this in 5 min. ${lower(q)} just the controlling case`),
  bot("typos", (q) => typos(q)),
  bot("all-lower", (q) => q.toLowerCase().replace(/\?$/, "")),
  bot("associate-memo", (q) => `I am writing a memo for a partner on this point and need the governing authority and anything against us. ${q}`),
  bot("plaintiff-side", (q) => `I represent the plaintiff. ${q} What will the other side cite?`),
  bot("defense-side", (q) => `We are defending. ${q} What is the best case for the other side and how do we get around it?`),
  bot("client-story", (q) => `My client came in yesterday very upset about what happened to them in March. They have some paperwork but not all of it, and a cousin who saw part of it. Before I call them back: ${lower(q)}`),
  bot("paralegal", (q) => `The attorney asked me to find out the following and I'm not sure where to start: ${q}`),
  bot("skeptic", (q) => `I think I already know the answer, but show me the authority. ${q}`),
  bot("opponent-brief", (q) => `Opposing counsel's brief says the answer is obvious and cites nothing. ${q} Is there a limit or exception they left out?`),
  bot("hearing-tomorrow", (q) => `Hearing tomorrow morning at 9. ${q} I need something I can hand up to the judge.`),
  bot("bar-student", (q) => `Explain with the leading cases: ${lower(q)}`),
  bot("fragment", (q) => `${bare(q).split(" ").filter((w) => !/^(?:a|an|the|is|are|can|does|do|when|what|must|how|to|of|for|be|at|in)$/.test(w)).join(" ")} leading case + exceptions`),
  bot("spoken", (q) => `So, um, quick question, ${bare(q)}, like what's the actual rule and is there a way around it`),
  bot("second-language", (q) => `Hello, please to help with one legal question. ${q} Please with the court decisions.`),
  bot("appeal", (q) => `We lost below and are deciding whether to appeal. ${q} Cite what controls and what hurts us.`),
];
