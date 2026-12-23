import type { Answer } from "@spector/core";

/*
 * The engagement letter on /features/ai-contract-drafting: one firm's template, three of its clients, and what Spector
 * says about the letter. A test holds every quote to the template's own words (ai.test.ts).
 */
const q = (quote: string) => ({ kind: "document" as const, quote });

export const LETTER = `# Engagement letter

{{Date.Today}}

Dear {{Contact.Name}}:

Thank you for choosing {{Firm.Name}}. This letter sets out the terms on which we’ll represent {{Client.Name}}.

## 1. What we’ll do

We’ll represent you in {{Engagement.Scope}}. This letter doesn’t cover any other matter unless we agree to it in writing.

## 2. Our fee

{{Lawyer.Name}} will lead your matter. We bill for our time in tenths of an hour, at {{Fee.HourlyRate}} an hour. We ask for a deposit of {{Fee.Retainer}}, which we hold in our trust account and apply to our invoices.

## 3. Invoices

We send an invoice each month. Each is due within 30 days.

## 4. What we need from you

Please give us complete and accurate information, tell us when something changes, and answer us promptly when we ask.

## 5. Ending the engagement

You may end our representation at any time. We may withdraw when the rules of professional conduct allow it. Otherwise our work ends when the matter described in Section 1 is finished.

Please sign below to agree to these terms.`;

const firm = { "Date.Today": "January 4, 2027", "Firm.Name": "Marrow & Lisle LLP" };
/** `rate` is the lead lawyer’s usual one: the field is blank until someone puts it in. */
export const CLIENTS: { name: string; matter: string; rate: string; values: Record<string, string> }[] = [
  {
    name: "Marisol Dean",
    matter: "A security deposit",
    rate: "$450",
    values: { ...firm, "Contact.Name": "Marisol Dean", "Client.Name": "you", "Engagement.Scope": "recovering your $3,200 security deposit from Alder Property Group", "Lawyer.Name": "Dana Okafor", "Fee.Retainer": "$1,500" },
  },
  {
    name: "Harbor & Pine Café",
    matter: "A ten-year lease",
    rate: "$310",
    values: { ...firm, "Contact.Name": "Owen Marsh", "Client.Name": "Harbor & Pine Café LLC", "Engagement.Scope": "negotiating your ten-year lease at Wharf Street", "Lawyer.Name": "Priya Natarajan", "Fee.Retainer": "$3,500" },
  },
  {
    name: "Noor Hassan",
    matter: "A parenting plan",
    rate: "$450",
    values: { ...firm, "Contact.Name": "Noor Hassan", "Client.Name": "you", "Engagement.Scope": "reaching a parenting plan with Adil Hassan", "Lawyer.Name": "Dana Okafor", "Fee.Retainer": "$3,000" },
  },
];

/** The three things the app offers to ask about an agreement, and an answer to each. */
export const LETTER_ASKS: { ask: string; answer: Answer }[] = [
  {
    ask: "What could the client object to?",
    answer: {
      bottomLine: "The open-ended fee. The letter gives a rate and a deposit, with no idea of the total.",
      why: [
        { point: "Any client will ask what this could cost in all. An estimate, or a point where you’ll check in, answers it first.", source: q("We bill for our time in tenths of an hour") },
        { point: "Nothing says what happens if an invoice is late.", source: q("Each is due within 30 days.") },
      ],
      missing: [{ flag: "It doesn’t say that deposit money left at the end goes back to the client.", severity: "medium", source: q("which we hold in our trust account and apply to our invoices") }],
      nextStep: "Add an estimate to Section 2, and a line that returns what’s left of the deposit.",
      notInRecord: false,
    },
  },
  {
    ask: "Is anything missing from it?",
    answer: {
      bottomLine: "Three things worth adding: the client’s file, a fee dispute, and who else may work on it.",
      why: [
        { point: "It says when the work ends, and nothing about the client’s file afterward.", source: q("our work ends when the matter described in Section 1 is finished") },
        { point: "Only the lead lawyer is named. If a paralegal will bill time, give that rate too.", source: q("will lead your matter. We bill for our time") },
      ],
      missing: [{ flag: "Some states have their own rules for fee disputes. Check yours before this goes out.", severity: "high", source: { kind: "none" } }],
      nextStep: "Take the file and fee-dispute clauses from your clause library.",
      notInRecord: false,
    },
  },
  {
    ask: "Explain this in plain words",
    answer: {
      bottomLine: "You pay by the hour, out of money we hold for you, and you can leave whenever you like.",
      why: [
        { point: "The deposit stays yours until we’ve earned it.", source: q("which we hold in our trust account and apply to our invoices") },
        { point: "You don’t need a reason to end it.", source: q("You may end our representation at any time.") },
      ],
      missing: [{ flag: "We can stop too, within the limits the ethics rules set.", severity: "medium", source: q("We may withdraw when the rules of professional conduct allow it.") }],
      nextStep: "Read Section 1 closely. It’s the only work this letter covers.",
      notInRecord: false,
    },
  },
];

/** Three confidentiality clauses, as a chat answer gives them, with what a lawyer checks before using each. The wording is the clause guide's (/clauses/confidentiality). */
export const CLAUSE_ASKS: { ask: string; clause: string; check: [string, string, string] }[] = [
  {
    ask: "Write a mutual confidentiality clause for a services agreement",
    clause:
      "“Confidential Information” means non-public information that one party (the “Discloser”) gives the other (the “Recipient”) in connection with this agreement and that is marked confidential or that a reasonable person would understand to be confidential, including pricing, customer data, product plans and security information. The Recipient will use it only to perform or exercise rights under this agreement, protect it with at least reasonable care, and share it only with employees, contractors and advisers who need it and are bound to protect it. These duties last [three] years after this agreement ends, and for trade secrets as long as they qualify as trade secrets under applicable law.",
    check: ["Set the number of years. Three is a starting point, not a rule.", "Decide whether reasonable care is enough for customer data.", "Add the usual exceptions, such as information that’s already public."],
  },
  {
    ask: "One way, for a client who’s hiring a contractor",
    clause:
      "Contractor will keep Client’s non-public information confidential, use it only to provide the Services, and not disclose it to anyone except personnel who need it for the Services and are bound by similar duties. Contractor will not enter it into any artificial intelligence tool that retains it or uses it to train models. Contractor will tell Client within [two] business days after learning of any unauthorized access, and will return or delete the information within [30] days after the Services end, except for copies kept in routine backups or as law requires, which stay protected.",
    check: ["Make sure your agreement defines Client, Contractor and Services the same way.", "Ask whether the contractor can report within two days.", "Check the AI sentence against the tools the contractor already uses."],
  },
  {
    ask: "For an employee, keeping what the law protects",
    clause:
      "During and after employment, Employee will not use or disclose the Company’s trade secrets or confidential business information, such as customer pricing, source code, unreleased products and financial plans, except to do Employee’s job. Confidential information does not include wages, hours or working conditions. Nothing here prevents Employee from reporting possible violations of law to a government agency, receiving an award for doing so, or discussing unlawful conduct in the workplace. Under 18 U.S.C. § 1833(b), an individual is not liable for disclosing a trade secret in confidence to a government official or an attorney solely to report or investigate a suspected violation of law, or in a sealed filing in a lawsuit.",
    check: ["Look up the law where the employee works. States differ on these.", "Keep the § 1833(b) notice in, and read the statute. Spector doesn’t check statutes.", "Leave wages, hours and working conditions outside the clause."],
  },
];
