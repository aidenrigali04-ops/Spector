/*
 * What /ai-for-lawyers is made of: three citations, one of them invented, and nine prompts. The invented one was cited in
 * Mata v. Avianca, Inc. (S.D.N.Y. 2023); what's said about it is in the court's own order, and the other two are at Cornell.
 */
export const MATA_ORDER = "https://law.justia.com/cases/federal/district-courts/new-york/nysdce/1:2022cv01461/575368/54";

export interface QuizCase {
  name: string;
  cite: string;
  /** What it was cited for. */
  point: string;
  real: boolean;
  /** What the check found, once the reader has chosen. */
  found: string;
  href?: string;
}
export const QUIZ: [QuizCase, QuizCase, QuizCase] = [
  {
    name: "El Al Israel Airlines, Ltd. v. Tsui Yuan Tseng",
    cite: "525 U.S. 155 (1999)",
    point: "If the Warsaw Convention doesn’t let a passenger recover for an injury, local law can’t either.",
    real: true,
    found: "Real. The Supreme Court decided it on January 12, 1999.",
    href: "https://www.law.cornell.edu/supct/html/97-475.ZS.html",
  },
  {
    name: "Varghese v. China Southern Airlines Co., Ltd.",
    cite: "925 F.3d 1339 (11th Cir. 2019)",
    point: "A bankruptcy stay stops the clock on the Montreal Convention’s deadline to sue.",
    real: false,
    found: "There’s no such case. That page of the reporter belongs to J.D. v. Azar, from another court.",
  },
  {
    name: "Zicherman v. Korean Air Lines Co.",
    cite: "516 U.S. 217 (1996)",
    point: "The Warsaw Convention doesn’t let a family recover for loss of society when a relative dies.",
    real: true,
    found: "Real, from January 16, 1996. The same filing cited a made-up 2008 version of it.",
    href: "https://www.law.cornell.edu/supct/html/94-1361.ZS.html",
  },
];

export interface PracticePrompt {
  practice: string;
  /** Square brackets mark what the reader fills in. */
  prompt: string;
  check: string;
}
export const PROMPTS: PracticePrompt[] = [
  {
    practice: "Litigation",
    prompt: "I represent [party]. List every numbered allegation in the attached complaint. Table: number, the claim in short form, and what I’d need to know to admit or deny it. If one paragraph makes two claims, split it.",
    check: "Count the rows against the complaint. In federal court, an allegation you don’t deny is usually admitted.",
  },
  {
    practice: "Contracts",
    prompt: "I represent [party] in the attached [agreement]. List the terms most likely to cost my client money or limit its options, up to ten. Table: section, what it says in plain English, the risk, and a fix. Worst first.",
    check: "Open each section it cites, and read the ones on either side.",
  },
  {
    practice: "Personal injury",
    prompt: "Build a timeline from the attached medical records. Table: date, provider, finding, page. Mark any date the records disagree on, and list every page you couldn’t read.",
    check: "Start with the dates that disagree. The defense will.",
  },
  {
    practice: "Family law",
    prompt: "From the attached financial statement, list each monthly expense with its amount and page. Put one-time costs in a separate list. Don’t estimate anything the statement doesn’t say.",
    check: "Add up the column yourself. These tools slip on sums.",
  },
  {
    practice: "Employment",
    prompt: "I represent the employee. Compare the attached termination letter with the attached handbook. Quote each step the handbook asked for before a firing, and say whether the letter shows it was done. If the letter is silent, say so.",
    check: "Make sure it’s the handbook that applied that month.",
  },
  {
    practice: "Estates",
    prompt: "Read the attached will as the person most likely to contest it. Quote each gift that could be read two ways, and each person named without a backup.",
    check: "Look up your state’s rule on gifts to someone who has died. The will may leave it to the statute.",
  },
  {
    practice: "Real estate",
    prompt: "Pull every deadline, renewal and notice from the attached lease. Table: event, date or trigger, notice required, section. Flag any that depend on a date the lease doesn’t give.",
    check: "Count each notice date by hand before it goes on your calendar.",
  },
  {
    practice: "Criminal defense",
    prompt: "Using only the attached police report, sort every statement by its source: what the officer saw, what a witness said, and what the officer concluded. Quote each one with its page.",
    check: "Compare it with the body camera footage, and don’t stop at the report.",
  },
  {
    practice: "Client letters",
    prompt: "Write [client] an update from these notes, under 200 words, with no legal terms. Say what happened, what it means, what’s next and what we need from them. [Paste your notes]",
    check: "Read it as the client would. Cut anything you wouldn’t say on the phone.",
  },
];
