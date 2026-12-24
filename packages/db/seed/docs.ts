/**
 * The firm's documents, as data: 36 of them for Hale & Ortiz LLP on its matters, and the full text of
 * the five starter templates. Pure, like generate.ts: `generateDocs(firm, now)` counts every time
 * back from `now` (the moment the seed runs, or a fixed moment in tests), so Rachel's Docs home always has
 * something under Today, Yesterday, Previous 7 days, Previous 30 days and Earlier. The Hale & Ortiz
 * writer (R6) will write it; the starters' text ships in the documents migration.
 *
 * Each document is composed from a pool of clauses for its type (an NDA, an opposition brief, a lease
 * amendment...) with the matter's own client and names filled in. Everything here is made up: every
 * email address is on a reserved `.example` domain and every phone number is in 555-0100 to 555-0199.
 */
import { startOfDayBefore } from "@spector/core";
import { bold, doc, heading, MERGE_FIELD, numbered, para, type DocJSON } from "@spector/core/docs";
import type { MemberKey, SyntheticFirm } from "./generate";

const TZ = "America/New_York";
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const FIRM_NAME = "Hale & Ortiz LLP";

export interface SeedDocState {
  member: MemberKey;
  starred: boolean;
  lastOpenedAt: string | null;
}

export interface SeedDoc {
  title: string;
  /** The client's name, as in the clients table. */
  client: string;
  /** The matter's number. */
  matter: string;
  owner: MemberKey;
  updatedBy: MemberKey;
  createdAt: string;
  updatedAt: string;
  content: DocJSON;
  /** What each person has of it: who starred it, who opened it when. */
  state: SeedDocState[];
  removedAt: string | null;
  removedBy: MemberKey | null;
}

/**
 * Matters the Hale & Ortiz writer must create (R6), by number: hand-made ones the generated firm doesn't
 * carry, which some of these documents are filed on.
 */
export const HAND_MATTERS: Record<string, { client: string; name: string }> = {
  "1001.009": { client: "Acme Corp", name: "Office lease renewal" },
  "1001.014": { client: "Acme Corp", name: "Vendor NDA" },
  "1030.003": { client: "Smith Dental Group PLLC", name: "Smith v. Jones" },
  "1059.001": { client: "Helen Greer", name: "Estate plan" },
  "1080.002": { client: "Orbit Robotics Inc.", name: "Series A financing" },
  "1150.001": { client: "Maria Lopez", name: "Employment claim" },
};

const MEMBERS: Record<MemberKey, string> = {
  rachel: "Rachel Lee",
  marcus: "Marcus Ortiz",
  priya: "Priya Shah",
  daniel: "Daniel Kim",
  sofia: "Sofia Alvarez",
};
const emailOf = (m: MemberKey) => `${MEMBERS[m].toLowerCase().replace(" ", ".")}@haleortiz.example`;

// ───────────────────────────── the text ─────────────────────────────

type Section = { h: string; pool: string[] };
interface Kind {
  intro: string[];
  sections: Section[];
  closing: string[];
  /** What {amount} means in this kind of document. */
  amounts?: string[];
  /** Whether {other} is a person (an employee) rather than a company. */
  person?: true;
}

const NDA: Kind = {
  intro: [
    'This Mutual Non-Disclosure Agreement (the "Agreement") is entered into as of {date} between {client} and {other} (each a "Party"), in connection with a possible commercial relationship between them concerning {matter}.',
    "Each Party expects to share confidential information with the other so that both can evaluate that relationship. Each wishes to protect what it shares, and the Parties agree as follows.",
  ],
  sections: [
    {
      h: "Definitions",
      pool: [
        '"Confidential Information" means all non-public information that one Party (the "Discloser") gives the other (the "Recipient"), in any form, that is marked confidential or that a reasonable person would understand to be confidential from its nature and the circumstances of disclosure, including business plans, pricing, customer lists, source code, designs and financial statements.',
        "Confidential Information does not include information that the Recipient can show is or becomes public through no act or omission of the Recipient, was lawfully known to the Recipient before disclosure, is lawfully received from a third party free of any duty of confidentiality, or is developed independently without use of the Discloser's information.",
        '"Representatives" means a Party\'s officers, employees, attorneys, accountants and professional advisers who need to know Confidential Information for the Purpose and who are bound by duties of confidentiality at least as protective as those in this Agreement.',
        '"Purpose" means the Parties\' evaluation and negotiation of a possible transaction relating to {matter}, and no other use.',
      ],
    },
    {
      h: "Obligations of the Recipient",
      pool: [
        "The Recipient will use the Discloser's Confidential Information only for the Purpose and will not disclose it to anyone other than its Representatives, each of whom it will direct to comply with this Agreement and for whose breach it remains responsible.",
        "The Recipient will protect Confidential Information with at least the care it uses for its own information of similar importance, and in no event less than reasonable care.",
        "The Recipient will tell the Discloser promptly in writing on learning of any unauthorized use or disclosure, and will cooperate to regain possession of the information and to prevent further misuse.",
        "If the law or a court order requires the Recipient to disclose Confidential Information, it will give the Discloser prompt notice, where the law allows, so that the Discloser may seek a protective order, and will disclose only the portion that it is legally required to disclose.",
        "The Recipient will not reverse engineer any software, sample or prototype it receives, and will make copies of Confidential Information only as the Purpose requires, each copy keeping the Discloser's proprietary legends.",
      ],
    },
    {
      h: "Term and return of information",
      pool: [
        "This Agreement applies to Confidential Information disclosed during {term} from the date above. Each Party's obligations continue for three years after the last disclosure, and for any trade secret for as long as it remains a trade secret under applicable law.",
        "Either Party may end further disclosures on thirty days' written notice to the other. Ending disclosures does not end the Recipient's duties for information already received.",
        "Within {days} days after the Discloser asks in writing, the Recipient will return or destroy the Discloser's Confidential Information and confirm that it has done so in writing, except that it may keep copies that the law requires it to keep and copies held in routine electronic backups, which stay subject to this Agreement.",
        "All Confidential Information remains the property of the Discloser. Nothing in this Agreement grants the Recipient any license or other right in it, and the Discloser makes no warranty about its accuracy or completeness.",
      ],
    },
    {
      h: "General terms",
      pool: [
        "This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules, and the state and federal courts located in New York County have exclusive jurisdiction over any dispute arising from it.",
        "Each Party agrees that a breach of this Agreement may cause the Discloser irreparable harm for which money damages would be an inadequate remedy, and that the Discloser may seek an injunction without posting a bond, in addition to any other remedy.",
        "Neither Party is obliged to disclose any particular information or to enter into any transaction with the other, and each may end its discussions at any time.",
        "This Agreement is the Parties' entire agreement about its subject and replaces earlier discussions on it. It may be changed only in a writing signed by both Parties, and may be signed in counterparts, including by electronic signature.",
      ],
    },
  ],
  closing: [
    "Signed by the Parties' authorized representatives as of the date above.",
    "{client}: Signature ____________________  Name ____________________  Title ____________________",
    "{other}: Signature ____________________  Name ____________________  Title ____________________",
  ],
};

const ENGAGEMENT: Kind = {
  amounts: ["$5,000", "$7,500", "$10,000", "$15,000"],
  intro: [
    "Dear {client}:",
    "Thank you for choosing {firm}. This letter confirms the terms on which we will represent you in {matter}. Please read it carefully, sign where indicated and return it to us. Our work begins when we have your signed copy and the retainer described below.",
  ],
  sections: [
    {
      h: "Scope of the engagement",
      pool: [
        'We will represent you in {matter} (the "Matter"). Our engagement is limited to the Matter. It does not include appeals, tax advice, or any other matter unless we agree to it in writing.',
        "{author} will be primarily responsible for your Matter. Other lawyers and paralegals of the firm may assist when that serves you well and keeps fees reasonable.",
        "We will keep you reasonably informed, answer your questions promptly and consult you on significant decisions. The decision whether to settle, and on what terms, is always yours.",
        "We cannot guarantee any outcome. Anything we say about the likely result is our professional opinion only and is not a promise.",
        "You agree to give us complete and accurate information, to respond promptly to our requests, and to tell us right away of any change in your address, contact details or the facts.",
      ],
    },
    {
      h: "Fees, retainer and billing",
      pool: [
        "Our fees are based on the time we spend, at the hourly rates in effect when the work is done. {author}'s rate is $525 an hour, associates' rates are $375 and paralegals' are $185, and time is recorded in tenths of an hour.",
        "We ask for an advance retainer of {amount}. We hold it in our attorney trust account and apply it to our invoices, and we will ask you to replenish it when it falls below one third of its original amount.",
        "Expenses such as court filing fees, transcripts, couriers and experts are billed at our cost. We will ask for your approval before incurring any single expense above $1,000.",
        "We invoice monthly, itemized by date, timekeeper and task, and invoices are payable within thirty days. Please raise any question about an invoice within thirty days of receiving it so that we can resolve it promptly.",
        "If we disagree about a fee, you may have the right to arbitration under Part 137 of the Rules of the Chief Administrator of the Courts of the State of New York. We will give you the details on request.",
      ],
    },
    {
      h: "Ending the engagement and your file",
      pool: [
        "You may end our engagement at any time by written notice. You remain responsible for fees and expenses incurred up to that date.",
        "We may withdraw as the Rules of Professional Conduct allow, for example if our invoices go unpaid or you insist on a course we consider improper. We would give you reasonable notice and take steps to protect your interests.",
        "Unless we agree otherwise, our engagement ends when we have completed the work described above and sent our final invoice.",
        "We keep your file for seven years after the Matter closes and may then destroy it without further notice, unless you ask us for it first.",
        "Email is convenient but not perfectly secure. Please tell us if you would like us to use another method for sensitive documents.",
      ],
    },
  ],
  closing: [
    "If these terms are acceptable, please sign below and return a copy to us with the retainer.",
    "Agreed and accepted: {client}",
    "By ____________________  Date ____________________",
  ],
};

const DEMAND: Kind = {
  amounts: ["$48,250", "$126,400", "$212,900"],
  intro: [
    "{date}",
    "VIA EMAIL AND OVERNIGHT COURIER",
    "Re: {client} and {other}: {matter}",
    "Dear Sir or Madam:",
    "This firm represents {client} in the matter above. We write to demand that {other} pay the amount described below, and cure the breaches we describe, within {days} days of the date of this letter.",
  ],
  sections: [
    {
      h: "The facts",
      pool: [
        "{client} agreed in writing to provide goods and services to {other} on the terms of the parties' agreement, and {client} has performed every material obligation it undertook.",
        "{other} accepted delivery and the benefit of that performance, and did not object to the quality or timing of any of it before the invoices became overdue.",
        "Despite repeated written and oral requests, including emails from {client}'s accounting staff, {other} has not paid the outstanding invoices, which total {amount} before interest and costs.",
        "On two occasions {other}'s representatives acknowledged the debt and promised payment. No payment followed.",
        "Interest on the overdue amount runs under the agreement and under CPLR 5004 at the statutory rate of nine percent a year.",
      ],
    },
    {
      h: "Our client's claims",
      pool: [
        "{other}'s failure to pay is a breach of contract. {client} is entitled to the unpaid balance, interest and, where the agreement provides for it, the reasonable attorneys' fees and costs it incurs to collect.",
        "In the alternative, {other} has been unjustly enriched by keeping the benefit of {client}'s performance without paying for it, and in equity and good conscience it should not be allowed to do so.",
        "{other}'s conduct may support further claims, and {client} reserves all of them.",
        "This letter is not a complete statement of the facts or of {client}'s claims, and nothing in it waives any right or remedy, all of which are reserved.",
      ],
    },
    {
      h: "What {client} requires",
      pool: [
        "Within {days} days of the date of this letter, pay {amount} by wire transfer. We will send wire instructions on request, which you should confirm by telephone before sending funds.",
        "Preserve all documents, emails, text messages and other records about the agreement, {client}'s performance and the invoices, including those on personal devices and accounts. Destroying them after you receive this letter may lead to sanctions.",
        "Direct all communications about this matter to the undersigned, and do not contact {client} or its staff directly.",
        "If we do not receive payment in full, we are authorized to begin an action without further notice and to seek all available relief.",
        "{client} would prefer to resolve this without litigation. If you or your counsel would like to talk, please call us at (212) 555-0100.",
      ],
    },
  ],
  closing: ["Very truly yours,"],
};

const OPPOSITION: Kind = {
  intro: [
    "SUPREME COURT OF THE STATE OF NEW YORK, COUNTY OF NEW YORK",
    "{matter}: Memorandum of law in opposition to the motion for summary judgment",
    "{client}, by its attorneys {firm}, submits this memorandum of law in opposition to the motion of {other} for summary judgment, and asks that the motion be denied in its entirety.",
  ],
  sections: [
    {
      h: "Preliminary statement",
      pool: [
        "Summary judgment is a drastic remedy that deprives a party of its day in court. The movant must first make a prima facie showing of entitlement to judgment as a matter of law, tendering sufficient evidence to demonstrate the absence of any material issue of fact. Alvarez v. Prospect Hosp., 68 N.Y.2d 320, 324 (1986); Winegrad v. New York Univ. Med. Ctr., 64 N.Y.2d 851, 853 (1985).",
        "The movant has not made that showing. Its own submissions disclose disputes about performance, about notice and about damages, and each is material.",
        "Even if the movant had met its burden, {client}'s sworn opposition and exhibits raise triable issues that only a factfinder can resolve. Issue-finding, not issue-determination, is the court's function on this motion. Sillman v. Twentieth Century-Fox Film Corp., 3 N.Y.2d 395, 404 (1957).",
      ],
    },
    {
      h: "Statement of disputed facts",
      pool: [
        "The movant says it performed in full. {client} has testified, and its records show, that performance was late and incomplete in at least three respects set out in its counterstatement of material facts.",
        "The movant relies on an affidavit from an officer who lacks personal knowledge of the events described. Statements about them are hearsay and cannot carry the movant's burden.",
        "The documents the movant attaches are unauthenticated or incomplete: several emails leave out the replies that follow them, and the replies contradict the movant's account.",
        "Two witnesses whose testimony is central have not yet been deposed, and the facts essential to {client}'s opposition are within the movant's exclusive knowledge.",
      ],
    },
    {
      h: "Argument",
      pool: [
        "Point I. Triable issues of fact preclude summary judgment on liability, because the parties' sworn accounts of the decisive events conflict and credibility cannot be resolved on a motion. Zuckerman v. City of New York, 49 N.Y.2d 557, 562 (1980).",
        "Point II. The movant's damages calculation depends on assumptions its own business records contradict, so even the amount of any recovery is in dispute.",
        "Point III. In the alternative, the motion should be denied or deferred under CPLR 3212(f), because discovery is incomplete and facts essential to justify opposition exist but cannot yet be stated.",
        "Point IV. To the extent the record supports it, the court should search the record under CPLR 3212(b) and grant summary judgment to {client} on the movant's counterclaim.",
      ],
    },
    {
      h: "Conclusion",
      pool: [
        "For these reasons {client} respectfully requests that the court deny the motion in its entirety or, in the alternative, defer decision under CPLR 3212(f), and grant such other relief as is just.",
      ],
    },
  ],
  closing: ["Dated: New York, New York, {date}", "Respectfully submitted,"],
};

const DISMISS: Kind = {
  intro: [
    "SUPREME COURT OF THE STATE OF NEW YORK, COUNTY OF NEW YORK",
    "{matter}: Memorandum of law in support of the motion to dismiss the complaint",
    "{client}, by its attorneys {firm}, moves under CPLR 3211(a)(1) and (a)(7) for an order dismissing the complaint of {other} for failure to state a cause of action, and for such other relief as the court finds just.",
  ],
  sections: [
    {
      h: "Preliminary statement",
      pool: [
        "The complaint pleads conclusions, not facts. On this motion the court accepts the facts alleged as true and gives the plaintiff every favorable inference, but allegations that are bare legal conclusions, or that documentary evidence flatly contradicts, are not entitled to that consideration. Leon v. Martinez, 84 N.Y.2d 83, 87-88 (1994).",
        "The first cause of action, for breach of contract, does not identify a single provision of the agreement that {client} is said to have breached.",
        "The remaining causes of action restate the contract claim in other words and are barred because a written agreement governs the subject.",
      ],
    },
    {
      h: "Background",
      pool: [
        "The facts below come from the complaint and the agreement attached to it, and are assumed true for this motion only.",
        "The agreement contains an integration clause, a limit on each party's liability and a requirement that a party claiming breach give written notice and thirty days to cure.",
        "The complaint alleges no written notice and no opportunity to cure, and it alleges no loss that the agreement does not exclude.",
      ],
    },
    {
      h: "Argument",
      pool: [
        "Point I. The contract claim fails. A claim for breach of contract requires an agreement, the plaintiff's own performance, the defendant's breach and resulting damages, and the complaint pleads the last three only in conclusory terms.",
        "Point II. The tort claims are duplicative. A tort claim that merely restates a claim for breach of contract, without a duty independent of the contract, is not viable.",
        "Point III. The documentary evidence conclusively refutes the claims. The agreement's notice-and-cure clause is a condition of suit that the plaintiff did not satisfy, and CPLR 3211(a)(1) requires dismissal.",
        "Point IV. The unjust enrichment claim is barred, because a valid written contract governs the subject matter of the dispute and the plaintiff may not recover in quasi-contract for it.",
      ],
    },
    {
      h: "Conclusion",
      pool: [
        "For these reasons {client} respectfully requests that the court dismiss the complaint in its entirety, with prejudice, and grant such other relief as is just.",
      ],
    },
  ],
  closing: ["Dated: New York, New York, {date}", "Respectfully submitted,"],
};

const LEASE: Kind = {
  amounts: ["$14,800", "$21,500", "$32,000"],
  intro: [
    "FIRST AMENDMENT TO LEASE",
    'This First Amendment to Lease (the "Amendment") is made as of {date} between {other} ("Landlord") and {client} ("Tenant"), and amends the lease between them for the premises described in {matter} (the "Lease"). Capitalized terms not defined here have the meanings the Lease gives them.',
  ],
  sections: [
    {
      h: "Term and rent",
      pool: [
        'The Term is extended for {term} (the "Extension Term") beginning on the day after the current expiration date, on the terms of the Lease as amended by this Amendment.',
        "Base Rent during the Extension Term is {amount} per month, increasing by three percent on each anniversary of the first day of the Extension Term.",
        "Landlord grants Tenant one month of abated Base Rent at the start of the Extension Term, provided Tenant is not then in default beyond any notice and cure period.",
        "Landlord will keep holding Tenant's security deposit on the terms of the Lease and of Section 7-103 of the New York General Obligations Law.",
        "Tenant's share of operating expenses and real estate taxes continues as the Lease provides, except that annual increases in controllable operating expenses will not exceed five percent over the prior year.",
      ],
    },
    {
      h: "Premises and use",
      pool: [
        "Landlord's approval of Tenant's alterations will not be unreasonably withheld, conditioned or delayed, and an alteration is deemed approved if Landlord does not respond within fifteen business days after a complete request.",
        "The permitted use remains general office use and now includes ancillary storage and a pantry for Tenant's staff.",
        "Landlord will finish its planned work on the building lobby and elevators within ninety days, and if it does not, Tenant will receive a day-for-day credit against Base Rent.",
        "Before marketing any adjacent space on Tenant's floor to others, Landlord will offer it to Tenant, who will have fifteen business days to accept on the terms offered.",
        "Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months' written notice and payment of the unamortized cost of Landlord's allowance and commission.",
      ],
    },
    {
      h: "General provisions",
      pool: [
        "Except as this Amendment changes it, the Lease is unchanged and remains in full force. If the Lease and this Amendment conflict, this Amendment controls.",
        "Each party confirms that it has authority to sign this Amendment, and Landlord confirms that any consent its mortgagee requires has been obtained.",
        "Each party states that it dealt with no broker about this Amendment other than one it has named to the other in writing, and will indemnify the other against any other broker's claim.",
        "Landlord confirms that the Lease is in effect, that rent is paid through the month in which this Amendment is signed, and that it knows of no default by Tenant.",
        "This Amendment is governed by New York law and may be signed in counterparts, including by electronic signature.",
      ],
    },
  ],
  closing: [
    "Landlord: {other}  By ____________________  Date ____________________",
    "Tenant: {client}  By ____________________  Date ____________________",
  ],
};

const ESTATE: Kind = {
  intro: [
    "This summary describes the documents prepared for {client} in {matter} and what must happen at the signing. Please compare it with your instructions to us and tell us of anything that does not match your wishes before the signing date.",
  ],
  sections: [
    {
      h: "Documents prepared",
      pool: [
        "A Last Will and Testament that leaves your estate as you instructed, names your executor and a successor, and, because you have minor grandchildren, sets out how a trustee may hold their shares.",
        "A revocable living trust to hold your investment accounts and your home, with successor trustees named, so that those assets can pass without a probate proceeding in New York.",
        "A Power of Attorney on the New York statutory short form, with the modifications you chose, authorizing your agent to manage your finances if you cannot.",
        "A Health Care Proxy and a living will under Article 29-C of the Public Health Law, stating who speaks for you on medical decisions and what care you would and would not want.",
        "A HIPAA authorization so that the people you name can speak to your doctors and see your records.",
      ],
    },
    {
      h: "Decisions recorded",
      pool: [
        "The residuary estate passes in equal shares to your children. A child under thirty receives a share in trust, with distributions for health, education and support, and the balance outright at thirty.",
        "Your first choice of executor and trustee is named, with a successor in each role if the first cannot or will not serve.",
        "Gifts of tangible personal property follow a separate written memorandum that you may change without redoing the will, and the will refers to it.",
        "Your fiduciaries may access your digital accounts, files and devices to the extent the law allows, so that nothing of value is lost.",
        "To fund the trust you will need to retitle your brokerage and bank accounts, and we will prepare a deed for your home to be recorded after signing.",
      ],
    },
    {
      h: "Signing instructions",
      pool: [
        "The will must be signed at its end in front of at least two witnesses, who must sign within thirty days, as EPTL 3-2.1 requires. Our staff will serve as witnesses so that no beneficiary is involved.",
        "Please bring a government-issued photo ID. Do not sign or date any document before we meet.",
        "We will also have you and the witnesses sign a self-proving affidavit before a notary, so that probate will not need the witnesses' later testimony.",
        "After signing we will give you conformed copies, keep the originals in the firm's vault, and put a review on the calendar in three years or sooner after any major change in your family or finances.",
      ],
    },
  ],
  closing: ["Please call with any question before the signing."],
};

const MEMO: Kind = {
  amounts: ["$25,000", "$40,000", "$60,000"],
  intro: [
    "To: File, {matter}",
    "From: {author}",
    "Date: {date}",
    "Re: {client}: summary of the issues and recommended next steps",
    "This memorandum records where {matter} stands, my assessment of {client}'s position on the documents we have, and what I recommend we do next. It is privileged and prepared in anticipation of a possible dispute.",
  ],
  sections: [
    {
      h: "Question presented",
      pool: [
        "Is {client} likely to prevail on its principal position, and what are the realistic range of outcomes and the cost of getting there, given the documents we have and the arguments {other} is likely to make?",
        "Short answer: yes on the core question, with real risk on the amount. I recommend we pursue a negotiated resolution from a position of strength while preparing the case in parallel.",
      ],
    },
    {
      h: "Facts and analysis",
      pool: [
        "The key events come from {client}'s emails and records. Several are corroborated by third-party documents, and a few rest only on the recollection of one witness at {client}.",
        "New York courts enforce a written agreement according to the plain meaning of its terms and look to outside evidence only if the language is ambiguous. On the clauses that matter here I read the language as favoring {client}.",
        "{client}'s strongest point is the sequence of written communications, which shows notice and an opportunity to act that {other} did not use.",
        "The weakest points are a gap of several weeks in the correspondence and one email in which {client}'s own staff appears to agree to a change. We should speak to that witness before we rely on the sequence.",
        "{other} will challenge the amount on causation and on mitigation. We should prepare a simple model that ties each figure to a document.",
      ],
    },
    {
      h: "Recommendations",
      pool: [
        "Send a short letter this week proposing a call between principals and counsel before either side commits to a position in writing.",
        "Issue a written hold notice to {client}'s staff, and collect the email accounts and files of the three people closest to the events.",
        "Prepare a one-page chronology and a damages schedule that we can use in a mediation or in a motion.",
        "Budget the next phase at about {amount} in fees and expenses, and reassess after {other}'s response.",
        "Ask {client} at the next call what range of settlement it would accept, so that we know our authority before the first discussion.",
      ],
    },
  ],
  closing: [
    "Open points: confirm the dates in the chronology with the client, and check the notice provisions again before we write to the other side.",
  ],
};

const SETTLEMENT: Kind = {
  amounts: ["$85,000", "$150,000", "$310,000"],
  intro: [
    "CONFIDENTIAL SETTLEMENT COMMUNICATION: INADMISSIBLE UNDER CPLR 4547",
    "{date}",
    "Re: {matter}: proposal to resolve",
    "Dear Counsel:",
    "We write for {client} with a proposal to resolve all claims between {client} and {other} in this matter without further cost to either side.",
  ],
  sections: [
    {
      h: "Proposed terms",
      pool: [
        "{other} will pay {client} {amount} in a single payment within {days} days after both sides sign a written settlement agreement.",
        "Each side will release the other from all claims arising from or relating to the matter through the date of signing, other than obligations under the settlement agreement.",
        "Each side will bear its own attorneys' fees and costs.",
        "The terms of the settlement will be confidential, except as the law requires and except to each side's lawyers, tax advisers and insurers, and each side will agree to a mutual and limited non-disparagement clause.",
        "The settlement will state that it is a compromise and not an admission of liability by anyone.",
      ],
    },
    {
      h: "Why this proposal is fair",
      pool: [
        "{client}'s claim is strong on liability for the reasons in our earlier correspondence, and this proposal is meaningfully below the damages {client} would seek at trial, plus interest.",
        "Litigating will cost each side more than the difference between our positions, and the time to trial in this court is long.",
        "The figure reflects a discount for speed and certainty, which {client} is willing to give once and only now.",
      ],
    },
    {
      h: "Timing and next steps",
      pool: [
        "This proposal stays open for {days} days from the date of this letter, after which it is withdrawn without further notice.",
        "If it is acceptable in principle, we will circulate a draft settlement agreement within three business days.",
        "Both sides should keep preserving documents. Nothing in this letter extends any deadline or waives any right.",
        "Please call us at (212) 555-0100 to discuss.",
      ],
    },
  ],
  closing: ["Very truly yours,"],
};

const EMPLOYMENT: Kind = {
  amounts: ["$145,000", "$172,000", "$210,000"],
  person: true,
  intro: [
    'This Employment Agreement (the "Agreement") is made as of {date} between {client} (the "Company") and {other} (the "Employee"). The Company wishes to employ the Employee, and the Employee wishes to accept, on the terms below. It relates to {matter}.',
  ],
  sections: [
    {
      h: "Position and term",
      pool: [
        "The Employee will serve as Senior Operations Manager, reporting to the Company's chief executive, and will perform the duties the Company assigns that are consistent with that position.",
        "Employment is at will. Either party may end it on thirty days' written notice, and the Company may pay salary in place of notice.",
        "The Employee will work full time for the Company, may not take outside work that competes with it, and may serve on the board of another organization only with the Company's written approval.",
        "The Employee will work from the Company's New York office, with up to two remote days a week by arrangement with the Employee's manager.",
      ],
    },
    {
      h: "Compensation and benefits",
      pool: [
        "Base salary is {amount} a year, paid under the Company's regular payroll practice and reviewed each year.",
        "The Employee is eligible for an annual bonus with a target of twenty percent of base salary, based on Company and individual goals, paid by March 15 if the Employee is employed on the payment date.",
        "The Employee may take part in the Company's health plans and 401(k) plan on the same terms as other employees, and receives twenty days of paid time off a year plus holidays and the paid sick leave that the New York City Earned Safe and Sick Time Act requires.",
        "The Company will reimburse reasonable business expenses on submission of receipts, and will give the Employee the written pay notice that Section 195 of the New York Labor Law requires.",
      ],
    },
    {
      h: "Confidentiality, work product and restrictions",
      pool: [
        "The Employee will keep the Company's confidential information in confidence, use it only for the Company's business and return it when employment ends.",
        "Work product the Employee creates within the scope of employment belongs to the Company, and the Employee assigns it to the Company, except as Section 203-f of the New York Labor Law protects the Employee's own inventions.",
        "For twelve months after employment ends the Employee will not solicit the Company's employees or its customers with whom the Employee had material contact in the last two years.",
        "Nothing in this Agreement stops the Employee from reporting possible violations of law to a government agency or from discussing or disclosing the underlying facts of unlawful conduct in the workplace.",
      ],
    },
    {
      h: "Ending employment",
      pool: [
        "The Company may end employment immediately for cause, meaning serious misconduct, fraud, a material breach of this Agreement not cured within ten days of notice, or conviction of a felony.",
        "If the Company ends employment without cause, it will pay six months of base salary as severance in regular installments, on condition that the Employee signs a release and keeps to the continuing obligations in this Agreement.",
        "On any ending of employment the Company will pay accrued salary and unused paid time off as its policy and the law require.",
        "This Agreement is governed by New York law, and the state and federal courts located in New York County have exclusive jurisdiction over disputes under it.",
      ],
    },
  ],
  closing: [
    "Company: {client}  By ____________________  Date ____________________",
    "Employee: {other}  Signature ____________________  Date ____________________",
  ],
};

const SERVICES: Kind = {
  intro: [
    'This Services Agreement (the "Agreement") is made as of {date} between {client} ("Customer") and {other} ("Provider"), in connection with {matter}. Provider will perform services for Customer as described in statements of work that both sign (each a "SOW").',
  ],
  sections: [
    {
      h: "Services and fees",
      pool: [
        "Provider will perform the services in each SOW with professional skill and care, in line with industry standards, and by the dates in the SOW.",
        "Customer will pay the fees in each SOW. Provider will invoice monthly and invoices are payable within thirty days. Overdue amounts bear interest at one percent a month or the highest lawful rate, if lower.",
        "Either Party may propose a change to a SOW, but a change takes effect only when both sign a written change order, and Provider will not begin changed work before then.",
        "Customer has ten business days after delivery to review each deliverable and to give written notice of defects. A deliverable of which Customer gives no notice in that time is deemed accepted.",
        "Provider may use subcontractors only with Customer's written consent and remains responsible for their work.",
      ],
    },
    {
      h: "Ownership and confidentiality",
      pool: [
        "Customer owns the deliverables once it has paid for them in full. Provider keeps its pre-existing materials and licenses them to Customer to the extent the deliverables need them.",
        "Each Party will protect the other's confidential information with reasonable care, use it only to give or receive the services, and keep doing so for five years after this Agreement ends.",
        "Provider will not use Customer's data to benefit any third party, will follow applicable data protection law, and will tell Customer of any security incident that affects its data within seventy-two hours.",
        "Neither Party will use the other's name or logo in publicity without its written consent.",
      ],
    },
    {
      h: "Risk and responsibility",
      pool: [
        "Provider warrants that the services will conform to the SOW for ninety days after delivery. Its remedy for a breach is to re-perform the services or to refund the fees for them.",
        "Provider will indemnify Customer against third-party claims that a deliverable infringes that party's intellectual property rights.",
        "Except for indemnity, breach of confidentiality and willful misconduct, each Party's total liability under this Agreement is limited to the fees paid in the twelve months before the claim arose.",
        "Neither Party is liable to the other for lost profits or for indirect or consequential damages.",
        "Provider will keep commercial general liability insurance of $1,000,000 and professional liability insurance of $2,000,000 throughout the term.",
      ],
    },
    {
      h: "Term and general terms",
      pool: [
        "This Agreement lasts {term} and renews for successive one-year periods unless a Party gives sixty days' written notice not to renew.",
        "Either Party may end this Agreement if the other materially breaches it and does not cure within thirty days of written notice. Customer may also end it for convenience on thirty days' notice and pay for work done to that date.",
        "The Parties are independent contractors. Neither may assign this Agreement without the other's consent, except to a successor in a merger or sale of substantially all of its business.",
        "This Agreement is governed by New York law. The Parties will try to resolve disputes first by mediation, and then in the state and federal courts located in New York County.",
      ],
    },
  ],
  closing: [
    "Customer: {client}  By ____________________  Date ____________________",
    "Provider: {other}  By ____________________  Date ____________________",
  ],
};

type KindName =
  | "nda"
  | "engagement"
  | "demand"
  | "opposition"
  | "dismiss"
  | "lease"
  | "estate"
  | "memo"
  | "settlement"
  | "employment"
  | "services";
const KINDS: Record<KindName, Kind> = {
  nda: NDA,
  engagement: ENGAGEMENT,
  demand: DEMAND,
  opposition: OPPOSITION,
  dismiss: DISMISS,
  lease: LEASE,
  estate: ESTATE,
  memo: MEMO,
  settlement: SETTLEMENT,
  employment: EMPLOYMENT,
  services: SERVICES,
};

/** The title a kind of document gets, from its client, its matter and the other side. */
const TITLES: Record<KindName, (c: Ctx) => string> = {
  nda: (c) => `Mutual NDA, ${c.client} and ${c.other}`,
  engagement: (c) => `Engagement letter, ${c.client}`,
  demand: (c) => `Demand letter to ${c.other}`,
  opposition: (c) => `Opposition to motion, ${c.matter}`,
  dismiss: (c) => `Motion to dismiss, ${c.matter}`,
  lease: (c) => `Lease amendment, ${c.client}`,
  estate: (c) => `Estate plan summary, ${c.client}`,
  memo: (c) => `Memo: ${c.matter}`,
  settlement: (c) => `Settlement letter, ${c.matter}`,
  employment: (c) => `Employment agreement, ${c.client}`,
  services: (c) => `Services agreement, ${c.client} and ${c.other}`,
};

interface Ctx {
  client: string;
  other: string;
  matter: string;
  author: string;
  email: string;
  date: string;
  firm: string;
  amount: string;
  days: string;
  term: string;
}

const COMPANIES = [
  "Harbor Point Holdings LLC",
  "Pinecrest Supply Co.",
  "Meridian Courier Inc.",
  "Northwind Traders Ltd.",
  "Brightwater Logistics LLC",
  "Copperline Partners LP",
  "Ashford & Vale Inc.",
  "Stonebridge Facilities LLC",
];
const PEOPLE = [
  "Jordan Whitfield",
  "Taylor Brennan",
  "Morgan Castellano",
  "Casey Lindqvist",
  "Riley Okafor",
  "Dana Marchetti",
];

const fill = (text: string, ctx: Ctx): string =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = (ctx as unknown as Record<string, string | undefined>)[key];
    if (value === undefined) throw new Error(`Unknown placeholder {${key}} in seed document text.`);
    return value;
  });

/** A document's body: its title, the kind's opening, each section's numbered clauses and its closing. */
function compose(kind: Kind, ctx: Ctx, title: string, rng: (() => number) | null): DocJSON {
  const f = (t: string) => fill(t, ctx);
  const blocks: DocJSON[] = [heading(1, title), ...kind.intro.map((t) => para(f(t)))];
  for (const s of kind.sections) {
    // A document uses most of a section's clauses, not always the same ones.
    const drop = rng && s.pool.length > 3 && rng() < 0.5 ? Math.floor(rng() * s.pool.length) : -1;
    blocks.push(heading(2, f(s.h)), numbered(s.pool.filter((_, i) => i !== drop).map(f)));
  }
  blocks.push(...kind.closing.map((t) => para(f(t))));
  blocks.push(para(bold(ctx.author)), para(ctx.firm), para(ctx.email), para("(212) 555-0100"));
  return doc(...blocks);
}

/**
 * The five starters: the same clauses, every one kept, with merge fields where a document made from them fills in
 * the client, the matter, the firm and the lawyer; the rest (the other party, an amount, a term) are fields the
 * writer fills. The keys are the Agreements' variables (packages/core/src/agreements/variables.ts).
 */
const FIELDS: Ctx = {
  client: "Client.Name",
  other: "Counterparty.Name",
  matter: "Matter.Name",
  author: "Lawyer.Name",
  email: "Lawyer.Email",
  date: "Agreement.Date",
  firm: "Firm.Name",
  amount: "Terms.Amount",
  days: "Terms.Days",
  term: "Terms.Term",
};
/** Composed with each field as a marker in the text, then split into text and field nodes. */
const MARK = "\u0000";
const BLANKS = Object.fromEntries(
  Object.entries(FIELDS).map(([name, key]) => [name, `${MARK}${key}${MARK}`]),
) as unknown as Ctx;
const MARKED = new RegExp(`${MARK}([^${MARK}]+)${MARK}`);
function withFields(node: DocJSON): DocJSON {
  if (!node.content) return node;
  const content = node.content.flatMap((child): DocJSON[] => {
    if (child.type !== "text" || typeof child.text !== "string" || !MARKED.test(child.text)) return [withFields(child)];
    // Odd pieces are field keys; the field keeps the text's marks (a bold signature).
    return child.text.split(new RegExp(`${MARK}([^${MARK}]+)${MARK}`)).flatMap((piece, i): DocJSON[] => {
      if (i % 2 === 1)
        return [{ type: MERGE_FIELD, attrs: { key: piece }, ...(child.marks ? { marks: child.marks } : {}) }];
      return piece ? [{ ...child, text: piece }] : [];
    });
  });
  return { ...node, content };
}
/** Each starter's id is fixed: the documents migration inserts it, and a later one changes it by id. */
const STARTERS: [string, string, KindName][] = [
  ["d0c57a27-0000-4000-8000-000000000001", "Mutual NDA", "nda"],
  ["d0c57a27-0000-4000-8000-000000000002", "Engagement letter", "engagement"],
  ["d0c57a27-0000-4000-8000-000000000003", "Demand letter", "demand"],
  ["d0c57a27-0000-4000-8000-000000000004", "Motion to dismiss", "dismiss"],
  ["d0c57a27-0000-4000-8000-000000000005", "Lease amendment", "lease"],
];
export const STARTER_TEMPLATES: { id: string; name: string; content: DocJSON }[] = STARTERS.map(
  ([id, name, kind]) => ({ id, name, content: withFields(compose(KINDS[kind], BLANKS, name, null)) }),
);

// ───────────────────────────── the plan ─────────────────────────────

/** A moment: `days` calendar days back and `n` minutes into that day, or, for today, `n` minutes ago. */
type When = readonly [days: number, n: number];
const H = 60;

interface Row {
  kind: KindName;
  /** A matter number, or a practice area to find a fitting matter in. */
  where: string;
  /** The title as it should read, when it's a named document; else it's built from the kind. */
  title?: string;
  /** Added to a built title. */
  tag?: string;
  owner: MemberKey;
  updated: When;
  /** When Rachel last opened it; never, if left out. */
  rachel?: When;
  starred?: MemberKey[];
  /** Others who opened it, besides the owner (who opened it when they saved it). */
  opened?: Partial<Record<MemberKey, When>>;
  removed?: { by: MemberKey; at: When };
}

/** Today's, then yesterday's, then older ones. Rachel's stars are the three marked. */
const PLAN: Row[] = [
  {
    kind: "nda",
    where: "1001.014",
    title: "Vendor NDA v3, Northwind markup",
    owner: "rachel",
    updated: [0, 25],
    rachel: [0, 25],
    starred: ["rachel"],
  },
  {
    kind: "opposition",
    where: "1030.003",
    title: "Opposition to MSJ, draft",
    owner: "priya",
    updated: [0, 120],
    rachel: [0, 100],
  },
  {
    kind: "demand",
    where: "Commercial",
    tag: "v2",
    owner: "marcus",
    updated: [0, 250],
    rachel: [0, 230],
    opened: { priya: [0, 200] },
  },
  { kind: "memo", where: "Corporate", owner: "daniel", updated: [0, 330] },
  {
    kind: "engagement",
    where: "Family",
    tag: "draft",
    owner: "priya",
    updated: [1, 15 * H],
    rachel: [1, 16 * H],
  },
  {
    kind: "services",
    where: "Commercial",
    tag: "redline",
    owner: "rachel",
    updated: [1, 11 * H],
    rachel: [1, 11 * H],
    starred: ["marcus"],
  },
  { kind: "settlement", where: "Litigation", tag: "offer", owner: "marcus", updated: [1, 17 * H] },
  {
    kind: "employment",
    where: "Employment",
    tag: "draft",
    owner: "rachel",
    updated: [1, 9 * H + 30],
    rachel: [1, 14 * H],
  },
  {
    kind: "lease",
    where: "1001.009",
    title: "Lease counter, rev 2",
    owner: "marcus",
    updated: [5, 10 * H],
    rachel: [5, 15 * H],
  },
  {
    kind: "estate",
    where: "1059.001",
    title: "Estate plan, signing set",
    owner: "priya",
    updated: [6, 11 * H],
    rachel: [6, 12 * H],
    starred: ["priya"],
  },
  {
    kind: "dismiss",
    where: "Litigation",
    tag: "draft",
    owner: "rachel",
    updated: [2, 16 * H],
    rachel: [2, 16 * H + 20],
    starred: ["rachel"],
  },
  {
    kind: "memo",
    where: "Real estate",
    tag: "research",
    owner: "daniel",
    updated: [3, 14 * H],
    rachel: [3, 15 * H],
  },
  { kind: "nda", where: "Corporate", tag: "v2", owner: "marcus", updated: [3, 10 * H] },
  {
    kind: "demand",
    where: "Employment",
    owner: "priya",
    updated: [4, 13 * H],
    rachel: [4, 17 * H],
  },
  {
    kind: "engagement",
    where: "Trusts & estates",
    owner: "priya",
    updated: [4, 9 * H + 45],
    rachel: [7, 10 * H],
  },
  {
    kind: "lease",
    where: "Real estate",
    tag: "amendment 1",
    owner: "marcus",
    updated: [6, 15 * H],
    rachel: [6, 16 * H],
  },
  {
    kind: "settlement",
    where: "Employment",
    owner: "rachel",
    updated: [7, 12 * H],
    rachel: [7, 13 * H],
  },
  { kind: "memo", where: "Litigation", owner: "rachel", updated: [9, 10 * H], rachel: [9, 11 * H] },
  {
    kind: "services",
    where: "Commercial",
    owner: "marcus",
    updated: [12, 14 * H],
    rachel: [12, 15 * H],
  },
  {
    kind: "opposition",
    where: "Litigation",
    tag: "draft 2",
    owner: "priya",
    updated: [14, 11 * H],
    rachel: [15, 9 * H],
    starred: ["rachel"],
  },
  {
    kind: "engagement",
    where: "Corporate",
    owner: "rachel",
    updated: [16, 13 * H],
    rachel: [16, 13 * H + 30],
  },
  { kind: "employment", where: "Employment", owner: "marcus", updated: [18, 10 * H] },
  {
    kind: "estate",
    where: "Trusts & estates",
    owner: "priya",
    updated: [20, 12 * H],
    rachel: [21, 10 * H],
  },
  {
    kind: "demand",
    where: "Real estate",
    owner: "marcus",
    updated: [22, 16 * H],
    rachel: [23, 9 * H],
  },
  { kind: "settlement", where: "Family", owner: "priya", updated: [24, 15 * H] },
  {
    kind: "memo",
    where: "Commercial",
    owner: "daniel",
    updated: [27, 11 * H],
    rachel: [28, 14 * H],
  },
  {
    kind: "lease",
    where: "Real estate",
    owner: "marcus",
    updated: [29, 10 * H],
    rachel: [30, 12 * H],
  },
  {
    kind: "nda",
    where: "Intellectual property",
    owner: "rachel",
    updated: [38, 15 * H],
    rachel: [36, 10 * H],
  },
  {
    kind: "services",
    where: "Corporate",
    owner: "marcus",
    updated: [47, 13 * H],
    rachel: [45, 16 * H],
  },
  {
    kind: "engagement",
    where: "Employment",
    owner: "priya",
    updated: [62, 11 * H],
    rachel: [60, 14 * H],
  },
  {
    kind: "dismiss",
    where: "Litigation",
    owner: "rachel",
    updated: [75, 14 * H],
    rachel: [75, 15 * H],
  },
  {
    kind: "estate",
    where: "Trusts & estates",
    tag: "review",
    owner: "priya",
    updated: [90, 10 * H],
  },
  { kind: "memo", where: "Family", owner: "rachel", updated: [130, 12 * H], rachel: [128, 9 * H] },
  {
    kind: "settlement",
    where: "Commercial",
    tag: "counter",
    owner: "marcus",
    updated: [210, 16 * H],
    rachel: [205, 11 * H],
  },
  // In the trash: one removed 3 days ago, one 29 days ago.
  {
    kind: "demand",
    where: "Commercial",
    tag: "superseded",
    owner: "daniel",
    updated: [8, 13 * H],
    rachel: [8, 14 * H],
    removed: { by: "rachel", at: [3, 16 * H] },
  },
  {
    kind: "engagement",
    where: "Real estate",
    tag: "old terms",
    owner: "marcus",
    updated: [45, 10 * H],
    removed: { by: "marcus", at: [29, 11 * H] },
  },
];

/** Matters that suit a kind of document, by name. A kind with none takes any in the area. */
const FITS: Partial<Record<KindName, RegExp>> = {
  lease: /lease/i,
  estate: /plan|will|trust/i,
  employment: /employment agreement|severance|non-compete|wage|discrimination/i,
  opposition: / v\. /,
  dismiss: / v\. /,
  services: /agreement|license|contract|distribution/i,
  nda: /agreement|license|acquisition|supply|secret/i,
  settlement: /severance|wage|discrimination|divorce|custody|support|prenup| v\. |claim/i,
  demand: /contract|supply|license|agreement|claim|lease/i,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function minutesSinceMidnight(at: Date): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return get("hour") * 60 + get("minute");
}

/**
 * A moment counted back from `now`. Days back are calendar days in the firm's time zone, so "5 days
 * ago" is on the date five days before today's; for today, minutes ago, shortened if need be so the
 * moment stays on today's date.
 */
function when(now: Date, [days, n]: When): Date {
  if (days > 0) return new Date(startOfDayBefore(now, days, TZ).getTime() + n * MIN);
  const m = Math.min(n, Math.floor((minutesSinceMidnight(now) * n) / (n + 60)));
  return new Date(now.getTime() - m * MIN);
}

const dateText = (at: Date) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "long" }).format(at);

export function generateDocs(firm: SyntheticFirm, now: Date): SeedDoc[] {
  const rng = mulberry32(20261206);
  const matterOf = (number: string) => {
    const generated = firm.matters.find((m) => m.number === number);
    if (generated) return { client: generated.client, name: generated.name };
    const hand = HAND_MATTERS[number];
    if (!hand) throw new Error(`Matter ${number} is not in the seeded firm.`);
    return hand;
  };
  const open = firm.matters
    .filter((m) => m.status !== "closed")
    .sort((a, b) => a.number.localeCompare(b.number));
  const used = new Set<string>();
  let spread = 1;
  const pickMatter = (row: Row): string => {
    if (/^\d+\.\d+$/.test(row.where)) return row.where;
    const inArea = open.filter((m) => m.practiceArea === row.where);
    const fitting = inArea.filter((m) => FITS[row.kind]?.test(m.name));
    const pool = fitting.length ? fitting : inArea;
    for (let i = 0; i < pool.length; i++) {
      const m = pool[(spread * 3 + i) % pool.length]!;
      if (!used.has(`${row.kind}|${m.number}`)) {
        used.add(`${row.kind}|${m.number}`);
        spread++;
        return m.number;
      }
    }
    throw new Error(`No matter left in ${row.where} for a ${row.kind}.`);
  };

  return PLAN.map((row): SeedDoc => {
    const kind = KINDS[row.kind];
    const number = pickMatter(row);
    const matter = matterOf(number);
    const updated = when(now, row.updated);
    const ctx: Ctx = {
      client: matter.client,
      other: (kind.person ? PEOPLE : COMPANIES)[
        Math.floor(rng() * (kind.person ? PEOPLE : COMPANIES).length)
      ]!,
      matter: matter.name,
      author: MEMBERS[row.owner],
      email: emailOf(row.owner),
      date: dateText(updated),
      firm: FIRM_NAME,
      amount:
        (kind.amounts ?? ["$25,000"])[Math.floor(rng() * (kind.amounts ?? [""]).length)] ??
        "$25,000",
      days: ["ten", "fourteen", "thirty"][Math.floor(rng() * 3)]!,
      term: ["two years", "three years", "five years"][Math.floor(rng() * 3)]!,
    };
    const title = row.title ?? `${TITLES[row.kind](ctx)}${row.tag ? `, ${row.tag}` : ""}`;
    // Opened by the owner when they saved it; by Rachel when the plan says so; by anyone else the row names.
    const opens = new Map<MemberKey, Date>([[row.owner, updated]]);
    if (row.rachel) opens.set("rachel", when(now, row.rachel));
    for (const [member, at] of Object.entries(row.opened ?? {}) as [MemberKey, When][])
      opens.set(member, when(now, at));
    const starred = new Set(row.starred ?? []);
    const members = [...new Set<MemberKey>([...opens.keys(), ...starred])];
    const attorneys: MemberKey[] = ["rachel", "marcus", "priya"];
    const editor =
      rng() < 0.3 ? attorneys.filter((m) => m !== row.owner)[Math.floor(rng() * 2)]! : row.owner;
    const earliest = Math.min(updated.getTime(), ...[...opens.values()].map((d) => d.getTime()));
    const created = new Date(
      earliest - (1 + Math.floor(rng() * 30)) * DAY - Math.floor(rng() * 600) * MIN,
    );
    return {
      title,
      client: matter.client,
      matter: number,
      owner: row.owner,
      updatedBy: editor,
      createdAt: created.toISOString(),
      updatedAt: updated.toISOString(),
      content: compose(kind, ctx, title, rng),
      state: members.map((member) => ({
        member,
        starred: starred.has(member),
        lastOpenedAt: opens.get(member)?.toISOString() ?? null,
      })),
      removedAt: row.removed ? when(now, row.removed.at).toISOString() : null,
      removedBy: row.removed?.by ?? null,
    };
  });
}
