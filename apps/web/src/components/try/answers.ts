import type { Answer } from "@spector/core";
import { CASE_FILE } from "./data/case-file";
import { termsFor } from "./data/work";
import { AGREEMENT_TEMPLATES } from "./data/templates";
import { addDays, longDate, money, nearDate, shortDate, workday } from "./dates";
import { toDoc } from "./markup";
import { clientName, invoiceTotal, isOverdue, matterName } from "./store";
import type { Agreement, Demo, Doc } from "./types";

/**
 * What Spector says in the demo. No model is called at `/try`: these answers were written ahead of time about the
 * sample documents, and every quote in them is checked against the document by a test (answers.test.ts). The lists
 * (what's due, who owes, who hasn't signed) are worked out from the sample as the visitor has changed it.
 */

export interface CiteRow {
  cite: string;
  status: "verified" | "mismatch" | "not_found";
  says: string;
  /** What the brief wrote and what the opinion says, when they differ. */
  wrote?: string;
  opinion?: string;
}
export interface ListRow {
  title: string;
  detail: string;
  at: string;
  tone: "danger" | "warn" | "plain";
  href: string;
}

export type Reply =
  | { kind: "answer"; doc: string; answer: Answer }
  | { kind: "check"; doc: string; lead: string; rows: CiteRow[] }
  | { kind: "list"; list: (d: Demo) => { lead: string; rows: ListRow[] } }
  | { kind: "doc"; lead: string; make: (d: Demo) => Omit<Doc, "id" | "updated" | "comments" | "suggestions"> }
  | { kind: "agreement"; lead: string; make: (d: Demo) => Omit<Agreement, "id" | "updated"> };

export interface Recorded {
  id: string;
  ask: string;
  /** The question holds one word of every group. */
  when: RegExp[];
  reply: Reply;
  next: string[];
}

const q = (quote: string) => ({ kind: "document" as const, quote });
const none = { kind: "none" as const };

export const RECORDED: Recorded[] = [
  {
    id: "cites", ask: "Check the citations in our opposition brief",
    when: [/\b(cit(e|es|ed|ation|ations)|authorit|cases? (in|cited))/i],
    reply: { kind: "check", doc: "opposition", lead: "I checked all three citations in the opposition. Two need you before this is filed.", rows: [
      { cite: "Harlow Marine Co. v. Pine Ridge Supply, 512 F.3d 881, 884 (1st Cir. 2008)", status: "not_found", says: "I couldn’t find a case by this name. Take it out, or send me where it came from." },
      { cite: "Ashcroft v. Iqbal, 556 U.S. 662, 678 (2009)", status: "mismatch", says: "The case and page are right. The quote isn’t word for word.", wrote: "threadbare recitals of a cause of action, supported by conclusory statements", opinion: "Threadbare recitals of the elements of a cause of action, supported by mere conclusory statements" },
      { cite: "Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007)", status: "verified", says: "The case, the page and the quote all match." },
    ] },
    next: ["notice", "due", "settle"],
  },
  {
    id: "motion", ask: CASE_FILE.prompt,
    when: [/\b(motion|dismiss\w*|this (case|file|pdf|document|brief)|the (case|pdf)|weak\w*|opposition should|(their|coastline’s) arguments?|summar\w*)/i],
    reply: { kind: "answer", doc: CASE_FILE.doc, answer: {
      bottomLine: "The motion is weak. Its best argument quotes the liability cap and leaves out the exception that defeats it.",
      why: [
        { point: "The motion starts Section 5 in the middle. In the supply agreement the sentence begins “Except for breach of Section 3”, which is the warranty Bellhaven is suing on. The cap doesn’t apply.", source: q("neither party’s liability will exceed the amounts paid under this agreement in the six months before the claim arose") },
        { point: "Coastline admits it got our letter. Section 4 asks for a description of the breach, and nothing in it asks for lot numbers.", source: q("Coastline does not dispute that it received a letter from Bellhaven’s counsel by email.") },
        { point: "Who hired the inspector goes to how much weight the report gets. That’s a question for trial, not a reason to dismiss.", source: q("the report was prepared by an inspector Bellhaven chose") },
      ],
      missing: [
        { flag: "Coastline leans on its own manager’s declaration, which isn’t part of the complaint. Object, and ask the Court to leave it out.", severity: "high", source: q("states that every crate left its site in good condition") },
        { flag: "They want the case dismissed for good. Ask for leave to amend, in case the Court agrees with any point.", severity: "medium", source: q("dismiss the complaint with prejudice") },
        { flag: "The pier is their best fact. Have the inspector explain how salt exposure after delivery was ruled out.", severity: "medium", source: q("at a warehouse that stands on a pier") },
      ],
      nextStep: "Lead the opposition with Section 5 and quote the whole sentence. Our draft in Docs doesn’t raise it yet.",
      notInRecord: false,
    } },
    next: ["cites", "cap", "settle"],
  },
  {
    id: "leasereply", ask: "Draft a reply to Harbor Point about repairs",
    when: [/\b(draft|write|reply|respond|letter|email)/i, /\b(harbor point|landlord|repairs?|pier 4|roof)/i],
    reply: { kind: "doc", lead: "Here’s a letter to Harbor Point that offers a split on repairs. It’s saved in Docs as a draft, and it goes nowhere until you send it.", make: (d) => ({
      title: "Letter to Harbor Point on repairs", kind: "Letter", client: "bellhaven", matter: "pier4", owner: "dana", status: "Draft",
      body: toDoc(`# Repairs at Pier 4

${longDate(d.today)}

Harbor Point Properties

Re: Bellhaven Marine Supply Inc., Pier 4 warehouse

Thank you for agreeing to a cap on rent increases. Repairs are the last large point between us.

Section 4 of your draft puts every repair on Bellhaven, including the roof, the foundation and the structure. We suggest this split:

- Harbor Point repairs the roof, the foundation and the structure
- Bellhaven repairs everything inside, including the loading doors and the lighting
- Bellhaven pays for structural damage it causes

If that works, we can send a clean copy for signature by ${longDate(workday(d.today, 5))}.

Sincerely,

Dana Okafor
Marrow & Lisle LLP`) }) },
    next: ["lease", "waiting"],
  },
  {
    id: "update", ask: "Write a client update for Elena Vasquez",
    when: [/\b(draft|write|update|letter|email)/i, /\b(elena|vasquez)/i],
    reply: { kind: "doc", lead: "Here’s an update for Elena, from the matter’s documents and calendar. It’s a draft in Docs for you to read first.", make: (d) => ({
      title: "Update for Elena Vasquez", kind: "Letter", client: "vasquez", matter: "halden", owner: "dana", status: "Draft",
      body: toDoc(`# Where your case stands

${longDate(d.today)}

Dear Elena:

## What happened

Halden sent a separation agreement that pays $18,500. We’ve read it closely, and we don’t think you should sign it as written.

## Why

- It has you give up claims that haven’t happened yet
- It would keep you out of the food industry in New England for two years
- It gives you only seven days to decide

## What’s next

We’ve drafted a reply that asks for $41,000, a shorter release, no ban on where you work, and a fair reference.

## What we need from you

Please tell us if $41,000 is a number you’d accept, and send us your last performance review.

Dana Okafor`) }) },
    next: ["halden", "due"],
  },
  {
    id: "engage", ask: "Prepare an engagement letter for Marisol Dean",
    when: [/\b(prepare|draft|write|create|send|make)/i, /\b(engagement|marisol|dean|fee agreement)/i],
    reply: { kind: "agreement", lead: "The engagement letter for Marisol Dean is ready to read. I filled it from their intake and your usual rates. Nobody gets it until you approve and send it.", make: (d) => {
      const t = AGREEMENT_TEMPLATES.find((x) => x.id === "a-engagement")!;
      const c = d.clients.find((x) => x.id === "dean");
      return {
        name: t.name, template: t.id, client: "dean", matter: "deposit", status: "draft", approval: null, value: 1500, body: t.body,
        terms: { ...termsFor(d.today, "dean", "deposit"), "Engagement.Scope": "recovering your $3,200 security deposit from Alder Property Group", "Fee.Retainer": "$1,500" },
        signers: [
          { key: "client", name: c?.contact ?? "Marisol Dean", email: c?.email ?? "", status: "pending", on: null },
          { key: "firm", name: "Dana Okafor", email: "dana@marrowlisle.example", status: "pending", on: null },
        ],
        history: [{ on: d.today, what: "Spector prepared this from Engagement letter" }],
      };
    } },
    next: ["waiting", "due"],
  },
  {
    id: "lease", ask: "What are the risks in the Pier 4 lease?",
    when: [/\b(pier|warehouse|harbor point|lease)/i],
    reply: { kind: "answer", doc: "pier4lease", answer: {
      bottomLine: "Don’t sign this draft yet. Rent can rise without a limit, and Bellhaven pays for the roof.",
      why: [
        { point: "The landlord can raise the rent every January by whatever it likes.", source: q("Landlord may increase the rent each January by any amount it considers reasonable.") },
        { point: "Bellhaven would pay for structural repairs, which usually fall to the building’s owner.", source: q("Tenant is responsible for all repairs, including the roof, the foundation and the building’s structure.") },
        { point: "One late payment could end the lease in under a week.", source: q("Landlord may end this lease after giving Tenant five days’ written notice.") },
      ],
      missing: [
        { flag: "The lease renews for five more years by itself. Bellhaven has to say no about six months before it ends.", severity: "high", source: q("unless Tenant gives written notice at least one hundred eighty days before it ends") },
        { flag: "The landlord can walk in at any time, with customer stock on the floor.", severity: "medium", source: q("Landlord may enter the premises at any time without notice.") },
        { flag: "The lease can’t move with the business if Bellhaven sells part of it.", severity: "low", source: q("Tenant may not assign this lease or sublet any part of the premises.") },
      ],
      nextStep: "Open the lease in Docs. Four suggested edits are waiting there for you to accept or turn down.",
      notInRecord: false,
    } },
    next: ["leasereply", "waiting"],
  },
  {
    id: "halden", ask: "What’s wrong with Halden’s separation offer?",
    when: [/\b(halden|separation|elena|vasquez|severance)/i],
    reply: { kind: "answer", doc: "separation", answer: {
      bottomLine: "Elena shouldn’t sign it as written. It gives up too much for $18,500.",
      why: [
        { point: "The release covers claims that haven’t happened yet.", source: q("known or unknown, including claims Employee may bring in the future") },
        { point: "It would shut Elena out of the food industry across New England for two years.", source: q("For twenty-four months, Employee will not work for any business in the food industry in New England.") },
        { point: "The confidentiality clause has no exceptions, not even for a lawyer or a government agency.", source: q("with anyone for any reason") },
      ],
      missing: [
        { flag: "The offer runs out after seven days. Ask for more time in writing now.", severity: "high", source: q("Employee has seven days to sign.") },
        { flag: "Payment depends on returning the laptop and phone. Save anything about the leave request first.", severity: "medium", source: q("Employee will return her laptop, keys and phone before any payment is made.") },
      ],
      nextStep: "Read the draft reply to Halden in Docs. It asks for $41,000 and a narrower release.",
      notInRecord: false,
    } },
    next: ["update", "due"],
  },
  {
    id: "settle", ask: "What did Jordan Pike say about settling?",
    when: [/\b(settle|settling|settlement|jordan|pike)/i],
    reply: { kind: "list", list: () => ({ lead: "Jordan would sign today for the price of the crates and half of Bellhaven’s legal fees. That’s from your notes on the last call.", rows: [
      { title: "Price of the crates", detail: "340 crates at $148 comes to $50,320", at: "Demand letter", tone: "plain", href: "/try/docs/demand" },
      { title: "Half of the legal fees", detail: "“The price of the crates and half of our legal fees.”", at: "Your notes", tone: "plain", href: "/try/meetings/m-pike" },
      { title: "Not in the ask: lost orders", detail: "Two boatyards cancelled, about $18,000. Nobody has raised this with Coastline.", at: "Your notes", tone: "warn", href: "/try/meetings/m-pike" },
    ] }) },
    next: ["notice", "cap", "cites"],
  },
  {
    id: "consent", ask: "Which Northgate contracts need consent?",
    when: [/\b(northgate|consent|ridgeway|diligence|gatewise)/i],
    reply: { kind: "answer", doc: "consentmemo", answer: {
      bottomLine: "Two of the 31 contracts need consent: the Harbor Bank loan and the Gatewise software.",
      why: [
        { point: "Selling the company puts the bank loan in default.", source: q("Section 9 makes any change of ownership a default.") },
        { point: "Gatewise can say no, and its software opens the gates at all four sites.", source: q("Gatewise can refuse, and its system runs the gates at all four sites.") },
      ],
      missing: [
        { flag: "Replacing Gatewise takes about six weeks, so an answer is needed well before closing.", severity: "high", source: q("a new system takes about six weeks to install") },
        { flag: "Three other contracts ask for notice after closing.", severity: "low", source: q("Three of them ask for notice after closing") },
      ],
      nextStep: "Call Gatewise this week. The seller has already said it will pay off the bank.",
      notInRecord: false,
    } },
    next: ["due", "unpaid"],
  },
  {
    id: "nda", ask: "Is the Quayside NDA fair to Tidewater?",
    when: [/\b(quayside|nda|nondisclosure|confidential)/i],
    reply: { kind: "answer", doc: "quaysidenda", answer: {
      bottomLine: "No. It protects only Quayside, and each breach would cost Tidewater €100,000.",
      why: [
        { point: "Only what Quayside marks is confidential. Tidewater’s robot designs get no protection.", source: q("Confidential information means information that Quayside marks as confidential.") },
        { point: "The penalty is fixed, however small the breach.", source: q("Tidewater will pay Quayside €100,000 for each breach.") },
        { point: "Ten years is long for product information.", source: q("These duties last for ten years after this agreement ends.") },
      ],
      missing: [{ flag: "Any dispute would be heard in Hamburg, under German law.", severity: "medium", source: q("The courts of Hamburg have exclusive jurisdiction.") }],
      nextStep: "Send our own mutual NDA instead. It’s in Agreements, signed by Kai and waiting on Quayside.",
      notInRecord: false,
    } },
    next: ["waiting", "fathom"],
  },
  {
    id: "fathom", ask: "What does Fathom get to approve?",
    when: [/\b(fathom|term sheet|series a|investor|tidewater)/i],
    reply: { kind: "answer", doc: "termsheet", answer: {
      bottomLine: "Three things: a sale of the company, debt over $500,000, and shares that rank ahead of Series A.",
      why: [
        { point: "The term sheet lists them together.", source: q("Fathom’s approval is needed to sell the company, take on more than $500,000 in debt, or issue senior shares.") },
        { point: "Fathom also fills one of five board seats.", source: q("Fathom fills one, and one is independent.") },
      ],
      missing: [{ flag: "Founders would start vesting again. We suggested credit for two years already worked.", severity: "medium", source: q("The term sheet asks founders to vest their shares again over four years.") }],
      nextStep: "Ask Kai for three names for the independent seat before the next call with Fathom.",
      notInRecord: false,
    } },
    next: ["nda", "unpaid"],
  },
  {
    id: "cap", ask: "Is Coastline’s liability capped?",
    when: [/\b(cap|capped|limit|liab\w*|damages)/i],
    reply: { kind: "answer", doc: "supply", answer: {
      bottomLine: "Not for this claim. The cap has an exception for the warranty, and corrosion is a warranty claim.",
      why: [
        { point: "The cap doesn’t apply to a breach of Section 3.", source: q("Except for breach of Section 3, neither party’s liability will exceed the amounts paid") },
        { point: "Section 3 is the promise that the fittings won’t corrode.", source: q("all fittings will be free from corrosion and defects in material for twenty-four months after delivery") },
      ],
      missing: [{ flag: "The agreement doesn’t say whether lost profits count. Expect Coastline to fight the $18,000 in cancelled orders.", severity: "medium", source: none }],
      nextStep: "Plead the warranty first in any amended complaint, so the cap stays out of the way.",
      notInRecord: false,
    } },
    next: ["notice", "settle"],
  },
  {
    id: "renew", ask: "When does the supply agreement renew?",
    when: [/\b(renew\w*|expire\w*|end date|supply agreement)/i],
    reply: { kind: "answer", doc: "supply", answer: {
      bottomLine: "After two years, for one more year, unless someone gives notice sixty days before.",
      why: [{ point: "Renewal is automatic.", source: q("It renews for one more year unless either party gives written notice at least sixty days before the term ends.") }],
      missing: [{ flag: "Bellhaven is suing Coastline and probably doesn’t want a third year.", severity: "medium", source: none }],
      nextStep: "Ask Jordan whether to send the notice now. There’s no reason to wait.",
      notInRecord: false,
    } },
    next: ["cap", "notice"],
  },
  {
    id: "notice", ask: "Did we give Coastline proper notice?",
    when: [/\b(notice|cure|coastline|bellhaven)/i],
    reply: { kind: "answer", doc: "supply", answer: {
      bottomLine: "Yes. The demand letter was written notice, and Coastline had its thirty days.",
      why: [
        { point: "The agreement asks for written notice that describes the breach. Ours did.", source: q("must give written notice describing the breach") },
        { point: "It gives the other side thirty days to fix the problem. We filed after that.", source: q("The other party then has thirty days to cure.") },
      ],
      missing: [
        { flag: "Suing early would have been a problem, so attach proof of both dates.", severity: "high", source: q("No action may be filed until the cure period has ended.") },
        { flag: "The courier receipt has no signature. Lean on the email instead.", severity: "medium", source: none },
      ],
      nextStep: "Attach the courier receipt and the email to the opposition as exhibits.",
      notInRecord: false,
    } },
    next: ["cites", "cap"],
  },
  {
    id: "unpaid", ask: "Who hasn’t paid us?",
    when: [/\b(paid|unpaid|owe\w*|invoice\w*|overdue|past due|outstanding|bill\w*|money)/i],
    reply: { kind: "list", list: (d) => {
      const open = d.invoices.filter((i) => i.status === "Sent").sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
      const late = open.filter((i) => isOverdue(i, d.today));
      const sum = open.reduce((n, i) => n + invoiceTotal(i), 0);
      return {
        lead: open.length === 0 ? "Everyone has paid. No invoice is open." : `${open.length} ${open.length === 1 ? "invoice is" : "invoices are"} open, ${money(sum)} in all. ${late.length === 0 ? "None is past due." : `${late.length} ${late.length === 1 ? "is" : "are"} past due.`}`,
        rows: open.map((i) => ({ title: `${clientName(d, i.client)}, ${money(invoiceTotal(i))}`, detail: `Invoice ${i.number} for ${matterName(d, i.matter)}`, at: isOverdue(i, d.today) ? `Was due ${shortDate(i.due!)}` : `Due ${shortDate(i.due!)}`, tone: isOverdue(i, d.today) ? ("danger" as const) : ("plain" as const), href: `/try/invoices/${i.id}` })),
      };
    } },
    next: ["due", "waiting"],
  },
  {
    id: "waiting", ask: "Which agreements are waiting on someone?",
    when: [/\b(agreement\w*|sign\w*|waiting|pending|approv\w*)/i],
    reply: { kind: "list", list: (d) => {
      const open = d.agreements.filter((a) => ["draft", "sent", "viewed"].includes(a.status));
      const mine = open.filter((a) => a.approval).length;
      return {
        lead: open.length === 0 ? "None. Every agreement is finished." : `${open.length} ${open.length === 1 ? "agreement is" : "agreements are"} still open.${mine ? ` ${mine === 1 ? "One is" : `${mine} are`} waiting on you.` : ""}`,
        rows: open.map((a) => {
          const who = a.signers.find((s) => s.status !== "signed");
          return { title: `${a.name}, ${clientName(d, a.client)}`, detail: a.approval ? "Needs your approval before it goes out" : a.status === "draft" ? "Draft, not sent yet" : `Waiting on ${who?.name ?? "a signature"}`, at: a.approval ? "You" : a.status === "draft" ? "Draft" : `Since ${shortDate(a.updated)}`, tone: a.approval ? ("warn" as const) : ("plain" as const), href: `/try/agreements/${a.id}` };
        }),
      };
    } },
    next: ["engage", "unpaid"],
  },
  {
    id: "due", ask: "What’s due in the next two weeks?",
    when: [/\b(due|deadline\w*|week\w*|today|tomorrow|calendar|schedule|coming up)/i],
    reply: { kind: "list", list: (d) => {
      const end = addDays(d.today, 14);
      const rows = d.events.filter((e) => (e.kind === "Deadline" || e.kind === "Hearing") && !e.done && e.day >= d.today && e.day <= end).sort((a, b) => a.day.localeCompare(b.day));
      return {
        lead: rows.length === 0 ? "Nothing is due in the next two weeks." : `${rows.length} ${rows.length === 1 ? "thing is" : "things are"} due by ${shortDate(end)}. The first is ${when(rows[0]!.day, d.today)}.`,
        rows: rows.map((e) => ({ title: e.title, detail: matterName(d, e.matter) || "Firm", at: nearDate(e.day, d.today), tone: e.day <= addDays(d.today, 3) ? ("warn" as const) : ("plain" as const), href: e.matter ? `/try/matters/${e.matter}` : "/try/calendar" })),
      };
    } },
    next: ["unpaid", "waiting", "cites"],
  },
];

/** "today", "tomorrow", "on Dec 25". */
function when(day: string, today: string): string {
  const near = nearDate(day, today);
  return /^T/.test(near) ? near.toLowerCase() : `on ${near}`;
}

export const recorded = (id: string | null): Recorded | null => RECORDED.find((r) => r.id === id) ?? null;

/** The recorded answer a question gets: the exact question, else the first whose words are all there. */
export function answerFor(question: string): Recorded | null {
  const text = question.trim().replace(/'/g, "’").toLowerCase();
  return RECORDED.find((r) => r.ask.toLowerCase() === text) ?? RECORDED.find((r) => r.when.every((w) => w.test(question))) ?? null;
}

/** Shown under the composer, in this order. */
export const STARTERS = ["lease", "cites", "leasereply", "engage", "due", "unpaid"];
