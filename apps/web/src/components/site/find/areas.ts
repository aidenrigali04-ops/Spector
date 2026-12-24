import { PRACTICE_AREAS, US_STATES, type PracticeAreaId } from "@spector/core";

/*
 * What the find pages say (/find-a-lawyer/family and the rest), for someone who has never hired a lawyer. It's general
 * information for every state, so nothing here tells anyone what to do in their own case. Each deadline was read on the
 * official page it links to in December 2026. The people, companies and numbers on the papers are invented.
 */

/** What a paper in the folder looks like, and the words on it. */
export type Look =
  | { kind: "certificate"; over: string; title: string; lines: string[]; foot: string }
  | { kind: "table"; title: string; who?: string; rows: [string, string][]; total?: [string, string] }
  | { kind: "form"; number: string; title: string; fields: [string, string][] }
  | { kind: "note"; title: string; lines: string[] }
  | { kind: "photo"; lines: string[] }
  | { kind: "letter"; from: string; re: string; body: string; box?: [string, string] }
  | { kind: "contract"; title: string; clauses: [string, string][] }
  | { kind: "card"; title: string; rows: [string, string][] }
  | { kind: "passport" }
  | { kind: "date"; title: string; day: string; at: string }
  | { kind: "messages"; lines: ["me" | "them", string][] }
  | { kind: "figure" }
  | { kind: "caption"; court: string; sides: [string, string]; no: string; title: string }
  | { kind: "booklet"; title: string; by: string }
  | { kind: "report"; no: string; at: string };

export interface Paper {
  name: string;
  why: string;
  look: Look;
}

export interface Blocks {
  n: number;
  unit: "day" | "week";
  ends: [string, string];
}

export type FeeId = "hourly" | "flat" | "contingency" | "retainer";

export interface FindArea {
  id: PracticeAreaId;
  slug: string;
  /** What goes between "Find a" and "lawyer". */
  word: string;
  lead: string;
  /** What to bring. The first stands in the middle of the fan, the next two beside it. */
  papers: [Paper, Paper, Paper, Paper, Paper];
  /** Whether you need one, from "you may manage" to "call today". */
  need: [when: string, then: string][];
  /** The time limit people miss, and a body that says all of it by itself. `blocks` draws it, one block for each day or week, and `ends` is what the first and last are. `said` puts `big` in quotation marks: it's something to say. */
  clock: { big: string; said?: true; body: string; blocks?: Blocks; source: { name: string; href: string }; /** What it answers, when that isn't how long there is. */ asks?: string };
  /** How they usually charge, the usual way first. */
  fees: [FeeId, ...FeeId[]];
  cost: string;
  ask: string[];
}

const RETURN: Look = { kind: "form", number: "1040", title: "U.S. Individual Income Tax Return", fields: [["Tax year", "2025"], ["Wages", "58,240"], ["Other income", "3,665"], ["Total income", "61,905"]] };

export const FIND_AREAS: FindArea[] = [
  {
    id: "family",
    slug: "family",
    word: "family",
    lead: "For divorce, custody, support, and the agreements that come before and after.",
    papers: [
      { name: "Marriage certificate", why: "When and where you married.", look: { kind: "certificate", over: "State of New York", title: "Certificate of Marriage", lines: ["Dana Ruiz", "Marcus Ruiz"], foot: "June 14, 2014" } },
      { name: "Your last three pay stubs", why: "Support is worked out from income.", look: { kind: "table", title: "Earnings statement", who: "Harbor Street Bakery", rows: [["Regular, 80 hours", "2,160.00"], ["Overtime, 4 hours", "162.00"], ["Federal tax", "−214.10"], ["State tax", "−96.40"], ["Social Security, Medicare", "−177.63"]], total: ["Net pay", "$1,833.87"] } },
      { name: "Bank, loan and house papers", why: "What you own and owe, and in whose name.", look: { kind: "table", title: "Mortgage statement", who: "Linden Savings Bank", rows: [["Balance", "214,600.12"], ["Interest rate", "4.25%"], ["Escrow", "312.40"]], total: ["Due November 1", "$1,486.00"] } },
      { name: "Your last two tax returns", why: "They show what a pay stub doesn’t.", look: RETURN },
      { name: "A page of dates", why: "When you separated, and where the children have lived.", look: { kind: "note", title: "Dates", lines: ["March 2, Marcus moved out", "April 10, kids with me on school nights", "August, sold the boat"] } },
    ],
    need: [
      ["You agree on everything, and there’s little to divide", "Your court’s own forms may be enough."],
      ["There’s a house, a pension or a business", "Have one read the deal before you sign it."],
      ["You can’t agree about the children", "Talk to one before you move out or file."],
      ["You’ve been served with papers", "Call this week. There’s a date to answer by."],
      ["You’re afraid of them", "Today. In danger, call 911. Day or night, 1-800-799-7233."],
    ],
    clock: {
      big: "30 days",
      body: "In California you usually have 30 days to answer divorce papers, from the day you’re served. Every state sets its own, so look for the number on yours.",
      blocks: { n: 30, unit: "day", ends: ["You’re served", "Your answer is due"] },
      source: { name: "California Courts", href: "https://selfhelp.courts.ca.gov/divorce/respond-options" },
    },
    fees: ["hourly", "retainer", "flat"],
    cost: "Usually by the hour, out of an amount you pay up front. When you both agree, some do it for one price.",
    ask: ["What’s likely to happen with the children, the house and support?", "Can we settle this without a trial?", "What will it cost in all, and what could make it cost more?", "Who will I talk to, and how fast do they answer?"],
  },
  {
    id: "personal_injury",
    slug: "personal-injury",
    word: "personal injury",
    lead: "For when someone else’s carelessness hurt you: a crash, a fall, a mistake in a hospital.",
    papers: [
      { name: "The police or incident report", why: "Who, where, and what was written down that day.", look: { kind: "report", no: "26-11804", at: "Court St at Smith St" } },
      { name: "Medical bills and records", why: "Every visit, even the first one.", look: { kind: "table", title: "Patient statement", who: "Mercy Street Hospital", rows: [["Emergency room", "1,840.00"], ["X-ray, left wrist", "412.00"], ["Splint", "96.00"]], total: ["You owe", "$2,348.00"] } },
      { name: "Letters from an insurer", why: "Above all, anything they want you to sign.", look: { kind: "letter", from: "Northgate Insurance", re: "Claim 448-20913", body: "We are prepared to offer $1,500 in full and final settlement of your claim. Please sign and return the enclosed release." } },
      { name: "Photos", why: "The place, the damage, the injury. Write the date on each.", look: { kind: "photo", lines: ["Rear bumper", "Nov 8, 6:10 p.m."] } },
      { name: "Insurance cards", why: "Yours and theirs.", look: { kind: "card", title: "Auto insurance", rows: [["Policy", "NG 771 04 8826"], ["Insured", "Jordan Ellis"], ["Valid to", "March 2027"]] } },
    ],
    need: [
      ["Nobody was hurt, only the car", "The insurers can usually settle it."],
      ["You’ve seen a doctor, and the bills keep coming", "Talk to one before you agree on a number."],
      ["The insurer says it was your fault", "Let a lawyer answer them."],
      ["They’ve sent a release to sign", "Don’t sign yet. It usually ends your claim."],
      ["It was a city bus, a police car or a public hospital", "Call this week. Those deadlines come much sooner."],
    ],
    clock: {
      big: "2 years",
      body: "In California you usually have two years to sue over an injury, from the day it happened. Other states set their own. A claim against a city or the state has to be made much earlier.",
      blocks: { n: 104, unit: "week", ends: ["You’re hurt", "Last week to sue"] },
      source: { name: "California Courts", href: "https://selfhelp.courts.ca.gov/civil-lawsuit/statute-limitations" },
    },
    fees: ["contingency"],
    cost: "Usually a share of what you recover, often about a third, and nothing if you recover nothing. Costs are separate, so ask who pays them.",
    ask: ["What share do you keep, and is it taken before or after costs?", "If we lose, what do I owe?", "How long do cases like mine take?", "Who will I talk to, and how fast do they answer?"],
  },
  {
    id: "criminal_defense",
    slug: "criminal-defense",
    word: "criminal defense",
    lead: "For an arrest, a charge or a call from a detective. Talk to a lawyer before you talk to them.",
    papers: [
      { name: "The charge or ticket", why: "What you’re accused of, in the court’s words.", look: { kind: "caption", court: "Criminal Court, Alder County", sides: ["The People of the State", "Dana Ruiz"], no: "26-CR-0114", title: "Complaint" } },
      { name: "Your next court date", why: "Missing it can mean a warrant.", look: { kind: "date", title: "You must appear on", day: "Jan 14", at: "9:30 a.m., Part 4, second floor" } },
      { name: "Bail or release papers", why: "The rules you have to follow until then.", look: { kind: "form", number: "R-2", title: "Conditions of release", fields: [["Bail", "$2,500"], ["Report to", "Pretrial services"], ["Travel", "In state only"], ["No contact with", "L. Marsh"]] } },
      { name: "Names and numbers", why: "Anyone who saw it, and any camera that might have.", look: { kind: "note", title: "Who was there", lines: ["Lee from work, 555-0148", "Two people at the bus stop", "Camera over the shop door"] } },
      { name: "Messages and photos", why: "Keep them all. Don’t delete, and don’t post.", look: { kind: "messages", lines: [["them", "Where were you at 9?"], ["me", "At my sister’s. Ask her."], ["them", "Ok. Call me."]] } },
    ],
    need: [
      ["A ticket, and all it carries is a fine", "You can often handle it yourself."],
      ["You have a court date", "Get one before it, not at it."],
      ["You can’t pay for one", "Tell the judge. If you could go to jail, the court appoints one."],
      ["A detective wants to talk", "Call a lawyer before you call back."],
      ["You’re under arrest", "Now. Say “I want a lawyer”, then stop talking."],
    ],
    clock: {
      big: "I want a\u00a0lawyer.",
      said: true,
      body: "Say it, then stop talking. You can ask for a lawyer before you answer any questions, and you can stop answering at any time. If you can’t afford one, the court can appoint one for you.",
      source: { name: "Cornell Legal Information Institute", href: "https://www.law.cornell.edu/wex/miranda_warning" },
      asks: "What should I say if the police want to question me?",
    },
    fees: ["flat", "hourly"],
    cost: "Usually one price, paid up front, for each stage of the case. It can’t depend on how the case ends.",
    ask: ["What am I charged with, and what’s the worst it could be?", "What happens on my next court date, and do I have to be there?", "What should I not say or post while this is open?", "What does your price cover, and what if there’s a trial?"],
  },
  {
    id: "real_estate",
    slug: "real-estate",
    word: "real estate",
    lead: "For a landlord, a lease, a closing, or a fight over where the fence goes.",
    papers: [
      { name: "The lease or contract", why: "Every page, with the signatures.", look: { kind: "contract", title: "Residential lease", clauses: [["1. Rent", "$2,150, due on the first of each month."], ["2. Deposit", "$2,150, returned within 30 days."], ["3. Repairs", "The Landlord keeps the home fit to live in."]] } },
      { name: "Every notice you’ve had", why: "And the day each one came.", look: { kind: "letter", from: "Linden Row Management", re: "Notice to quit, Unit 3B", body: "You are asked to pay the balance or leave the apartment within 14 days of this notice." } },
      { name: "Proof of what you paid", why: "Rent, deposit, fees.", look: { kind: "table", title: "Rent receipts", who: "Unit 3B", rows: [["August", "2,150.00"], ["September", "2,150.00"], ["October", "2,150.00"]], total: ["Deposit held", "$2,150.00"] } },
      { name: "Photos of the place", why: "Write the date on each one.", look: { kind: "photo", lines: ["Bedroom ceiling", "Oct 3, after the rain"] } },
      { name: "Texts and emails", why: "With the landlord, agent or seller. Print them.", look: { kind: "messages", lines: [["me", "The ceiling is leaking again."], ["them", "I’ll send someone next week."], ["me", "You said that in September."]] } },
    ],
    need: [
      ["Your deposit didn’t come back", "Small claims court is made for this."],
      ["You’re about to sign a lease or buy a home", "An hour of reading now costs less than a fight."],
      ["The repairs never come", "Talk to one before you stop paying rent."],
      ["The title, the boundary or the neighbor is a problem", "Get one before you build or sell."],
      ["You have eviction papers", "Today. You may have only days to answer."],
    ],
    clock: {
      big: "10 days",
      body: "In California you have 10 days to answer eviction papers you’re handed, not counting weekends and court holidays. Every state sets its own.",
      blocks: { n: 10, unit: "day", ends: ["You’re handed the papers", "Your answer is due"] },
      source: { name: "California Courts", href: "https://selfhelp.courts.ca.gov/eviction-tenant/respond" },
    },
    fees: ["flat", "hourly"],
    cost: "Often one price to close a sale or read a lease, and by the hour for a dispute.",
    ask: ["What does my lease or contract say about this?", "What do I do about the rent while we argue?", "Is this worth a lawsuit, or is small claims enough?", "What will it cost in all, and what could make it cost more?"],
  },
  {
    id: "employment",
    slug: "employment",
    word: "employment",
    lead: "For being fired, underpaid, harassed, or handed something to sign.",
    papers: [
      { name: "Your offer letter or contract", why: "What you were promised.", look: { kind: "letter", from: "Brightwater Foods", re: "Your offer", body: "We are pleased to offer you the position of Shift Lead, at $26.50 an hour, starting March 3." } },
      { name: "Pay stubs, and your own hours", why: "Your notes count, even on a calendar.", look: { kind: "table", title: "My hours, week of Oct 5", rows: [["Monday", "10.5"], ["Tuesday", "11"], ["Wednesday", "9.5"], ["Thursday", "11"], ["Friday", "10"]], total: ["Worked", "52"] } },
      { name: "Anything they want signed", why: "Bring it unsigned.", look: { kind: "contract", title: "Separation agreement", clauses: [["1. Payment", "Four weeks of base pay."], ["2. Release", "You give up all claims against the Company."], ["3. Time to decide", "Seven days."]] } },
      { name: "The handbook", why: "Their own rules, if they gave you any.", look: { kind: "booklet", title: "Employee handbook", by: "Brightwater Foods" } },
      { name: "Reviews and warnings", why: "The good ones matter most.", look: { kind: "form", number: "HR-7", title: "Performance review", fields: [["Employee", "Lucia Marsh"], ["Overall", "Exceeds expectations"], ["Reviewed", "June 2026"]] } },
    ],
    need: [
      ["Your last paycheck never came", "A state or federal labor office takes these claims, free."],
      ["They want you to sign a non-compete", "Have it read before you sign it."],
      ["You were let go and offered severance", "Don’t sign yet. You may be giving up a claim."],
      ["You were fired after you complained", "Talk to one this month."],
      ["You’re being harassed, or treated worse for who you are", "This week. Write down the dates. Time is already running."],
    ],
    clock: {
      big: "180 days",
      body: "You generally have 180 days to file a discrimination charge with the EEOC, weekends and holidays included. It’s 300 where a state or local agency enforces the same kind of law.",
      blocks: { n: 180, unit: "day", ends: ["It happens", "Last day to file"] },
      source: { name: "U.S. Equal Employment Opportunity Commission", href: "https://www.eeoc.gov/time-limits-filing-charge" },
    },
    fees: ["contingency", "hourly", "flat"],
    cost: "Often a share of what you recover if you were fired or underpaid, and one price to read something before you sign it.",
    ask: ["Which of my deadlines comes first?", "Should I sign what they gave me?", "What should I keep, and what should I not take from work?", "What share do you keep, and what do I owe if we lose?"],
  },
  {
    id: "immigration",
    slug: "immigration",
    word: "immigration",
    lead: "For visas, green cards, citizenship, and anything with a court date on it.",
    papers: [
      { name: "Passport and visa", why: "Every page with a stamp.", look: { kind: "passport" } },
      { name: "Every government notice", why: "Front and back. The dates matter.", look: { kind: "letter", from: "Notice of Action", re: "Application received", body: "We have received your application. Keep this notice. It does not give you any immigration status or benefit.", box: ["Receipt", "SAMPLE 0417"] } },
      { name: "Birth and marriage certificates", why: "With a translation, if they aren’t in English.", look: { kind: "certificate", over: "Civil Registry", title: "Certificate of Birth", lines: ["Daniel Cho"], foot: "September 2, 1994" } },
      { name: "Your I-94", why: "It shows when you arrived, and how long you can stay.", look: { kind: "form", number: "I-94", title: "Arrival record", fields: [["Arrived", "August 12, 2024"], ["Class", "F-1"], ["Admitted until", "D/S"]] } },
      { name: "Copies of what you’ve filed", why: "What you say now has to match it.", look: { kind: "note", title: "Filed so far", lines: ["Student visa, May 2024", "Work permit, January", "Address change, twice"] } },
    ],
    need: [
      ["You’re renewing a green card", "Many people file this one themselves."],
      ["You’re applying for someone in your family", "One meeting can catch a mistake that costs years."],
      ["You’ve ever been arrested, even long ago", "Talk to one before you file anything."],
      ["Your status has run out, or soon will", "Talk to one before you leave the country."],
      ["You have a notice to appear in immigration court", "Today. Miss the date and a judge can order you removed."],
    ],
    clock: {
      big: "1 year",
      body: "You have one year to ask for asylum, from the day you arrived in the United States. For advice, go only to a lawyer or a representative the Justice Department has accredited. A notario can’t give it.",
      blocks: { n: 52, unit: "week", ends: ["You arrive", "Last week to ask"] },
      source: { name: "U.S. Citizenship and Immigration Services", href: "https://www.uscis.gov/humanitarian/refugees-and-asylum/asylum" },
    },
    fees: ["flat"],
    cost: "Usually one price for each application. The government’s filing fee is on top.",
    ask: ["What are my real options, and which is the strongest?", "What could go wrong if we file?", "Can I travel or work while we wait?", "What does your price cover, and what if they ask for more?"],
  },
  {
    id: "estate_planning",
    slug: "estate-planning",
    word: "estate planning",
    lead: "For wills, trusts, and settling things after someone has died.",
    papers: [
      { name: "Any will you already have", why: "Even an old one.", look: { kind: "contract", title: "Last will and testament", clauses: [["First", "I leave my home to my daughter, Nora."], ["Second", "I name my brother, Tom, to carry this out."], ["Third", "I name Tom guardian of my son, Sam."]] } },
      { name: "A list of what you own", why: "Rough numbers are fine.", look: { kind: "table", title: "What I own", rows: [["House", "340,000"], ["Retirement account", "128,000"], ["Savings", "22,500"], ["Car", "9,000"]], total: ["About", "$499,500"] } },
      { name: "Deeds and account papers", why: "Whose name is on what.", look: { kind: "certificate", over: "County Recorder", title: "Warranty Deed", lines: ["Lot 14, Alder Court"], foot: "Recorded May 9, 2011" } },
      { name: "Beneficiary forms", why: "Insurance and retirement money follows these, not the will.", look: { kind: "form", number: "B-1", title: "Beneficiary form", fields: [["Policy", "Life, $250,000"], ["Goes to", "Nora Hale"], ["If not", "Tom Hale"]] } },
      { name: "A page of names", why: "Who gets what, and who’d look after the children.", look: { kind: "note", title: "Who", lines: ["Nora and Sam, the house", "Tom, looks after Sam", "Ray, the piano"] } },
    ],
    need: [
      ["You have simple wishes and no children", "Some states have a free form for a will."],
      ["You have children under 18", "A will is where you name who’d raise them."],
      ["There’s a second marriage, or children from the first", "Get one. The default rules may surprise you."],
      ["You own a business, or a home in another state", "Ask about a trust."],
      ["Someone has died, and it’s yours to settle", "Before you pay anyone or hand anything out."],
    ],
    clock: {
      big: "No deadline.",
      body: "That’s why it waits. If you die without a will or a trust, your state’s law says who inherits, whatever you told your family.",
      source: { name: "California Courts", href: "https://selfhelp.courts.ca.gov/probate" },
      asks: "Is there a deadline to make a will?",
    },
    fees: ["flat", "hourly"],
    cost: "Often one price for a will or a trust. Settling an estate is by the hour, or a share that state law sets.",
    ask: ["Do I need a will, a trust, or both?", "What will my family have to do in court?", "Who should have a copy, and how do I change it later?", "What will it cost in all, and what could make it cost more?"],
  },
  {
    id: "bankruptcy",
    slug: "bankruptcy",
    word: "bankruptcy",
    lead: "For debt that’s grown past what you can pay.",
    papers: [
      { name: "A list of everyone you owe", why: "All of them, even family.", look: { kind: "table", title: "What I owe", rows: [["Linden Card", "8,240"], ["Mercy Street Hospital", "4,115"], ["Car loan", "11,600"], ["My brother", "1,500"]], total: ["In all", "$25,455"] } },
      { name: "Letters and lawsuits", why: "From anyone trying to collect.", look: { kind: "letter", from: "Ashford Recovery", re: "Account ending 2204", body: "This is an attempt to collect a debt. Your balance of $4,115.00 is past due. Contact this office within 30 days." } },
      { name: "Six months of pay stubs", why: "They help decide which kind you can file.", look: { kind: "table", title: "Earnings statement", who: "Alder County Schools", rows: [["Regular, 80 hours", "1,980.00"], ["Federal tax", "−168.20"], ["State tax", "−71.10"], ["Social Security, Medicare", "−151.47"]], total: ["Net pay", "$1,589.23"] } },
      { name: "Your last two tax returns", why: "The court will want to see them.", look: RETURN },
      { name: "Titles, mortgage and lease", why: "To work out what you keep.", look: { kind: "certificate", over: "Motor Vehicle Division", title: "Certificate of Title", lines: ["2019 sedan, blue"], foot: "Lien: Linden Savings Bank" } },
    ],
    need: [
      ["You could pay it all off, with time", "A nonprofit credit counselor may be enough."],
      ["Collectors won’t stop calling", "Tell them in writing to stop. Then talk to one."],
      ["You’ve been sued over a debt", "Answer it. Say nothing and they usually win."],
      ["Your pay is being taken", "Call this week. Filing stops most collection."],
      ["There’s a date to sell your home", "Today. It has to be filed before the sale."],
    ],
    clock: {
      big: "180 days",
      body: "Credit counseling has to come in the 180 days before you file, except in some emergencies. Filing itself stops most collection right away.",
      blocks: { n: 180, unit: "day", ends: ["Your counseling", "Last day to file"] },
      source: { name: "United States Courts", href: "https://www.uscourts.gov/court-programs/bankruptcy/bankruptcy-basics/chapter-7-bankruptcy-basics" },
    },
    fees: ["flat"],
    cost: "Usually one price, and the court’s own fee is separate. In Chapter 13, part of it can often be paid over time.",
    ask: ["Which chapter fits me, and what would I keep?", "Which debts won’t go away?", "What should I stop paying, and what should I keep paying?", "What does your price cover, and when is it due?"],
  },
  {
    id: "business",
    slug: "business",
    word: "business",
    lead: "For starting it, sharing it, signing for it and selling it.",
    papers: [
      { name: "The contract in front of you", why: "Unsigned, if you can.", look: { kind: "contract", title: "Supply agreement", clauses: [["4. Term", "Three years, renewing by itself."], ["7. Price", "The Seller may raise prices on 10 days’ notice."], ["9. Liability", "The Buyer holds the Seller harmless."]] } },
      { name: "Formation papers", why: "If you’ve registered anything.", look: { kind: "certificate", over: "Secretary of State", title: "Articles of Organization", lines: ["Lantern Kitchen LLC"], foot: "Filed February 6, 2026" } },
      { name: "Letters you haven’t answered", why: "Above all, from a lawyer.", look: { kind: "letter", from: "Harlow & Pine LLP", re: "Use of the name “Lantern”", body: "Our client asks that you stop using this name by December 1, and confirm in writing that you have." } },
      { name: "The idea, on one page", why: "Who owns what, and who does what.", look: { kind: "note", title: "Who owns what", lines: ["Mara 60, Leo 40", "Mara puts in the money", "Leo runs the kitchen"] } },
      { name: "Your lease or franchise papers", why: "They limit what you can do.", look: { kind: "booklet", title: "Commercial lease", by: "214 Wharf Street" } },
    ],
    need: [
      ["It’s a company of one", "Most states let you register it online."],
      ["You’re hiring your first person", "Have one agreement written, then reuse it."],
      ["There are two or more of you", "Write down who owns what now, while you agree."],
      ["You have a lease, a loan or a big contract to sign", "Before you sign, not after."],
      ["Someone else’s lawyer has written to you", "This week. Don’t answer it yourself."],
    ],
    clock: {
      big: "Day one.",
      body: "If you do business and haven’t registered anything, you’re already a sole proprietor, and you can be held personally liable for what the business owes.",
      source: { name: "U.S. Small Business Administration", href: "https://www.sba.gov/business-guide/launch-your-business/choose-business-structure" },
      asks: "When does it matter that my business isn’t registered?",
    },
    fees: ["flat", "hourly"],
    cost: "Often one price to set it up or read a contract, and by the hour for a dispute. Some offer a set price each month.",
    ask: ["Should this be an LLC, a corporation or something else?", "What happens if one of us wants out?", "What in this contract would you not sign?", "What will it cost in all, and what could make it cost more?"],
  },
  {
    id: "litigation",
    slug: "litigation",
    word: "litigation",
    lead: "For when you have to sue, or someone is suing you.",
    papers: [
      { name: "The summons and complaint", why: "And the day you were handed it.", look: { kind: "caption", court: "Superior Court, Alder County", sides: ["Jordan Ellis", "Harbor Point Properties"], no: "26-CV-0417", title: "Summons" } },
      { name: "The contract it’s about", why: "The signed copy, with every change.", look: { kind: "contract", title: "Services agreement", clauses: [["2. Price", "$18,000, in three payments."], ["6. Delay", "Either side may end this after 30 days."], ["11. Disputes", "The losing side pays the lawyers."]] } },
      { name: "Emails and texts", why: "Keep them all, the bad ones too.", look: { kind: "messages", lines: [["them", "It’ll be done by Friday."], ["me", "You said that three weeks ago."], ["them", "Friday. I promise."]] } },
      { name: "Your insurance policies", why: "One of them may pay for your lawyer.", look: { kind: "card", title: "Business liability", rows: [["Policy", "BL 220 91 4417"], ["Each claim", "$1,000,000"], ["Valid to", "June 2027"]] } },
      { name: "A page of what happened", why: "Dates first, opinions after.", look: { kind: "note", title: "What happened", lines: ["May 4, signed and paid $6,000", "June 20, no one came", "July 8, he stopped answering"] } },
    ],
    need: [
      ["It’s about a few thousand dollars", "Small claims court is made for people without lawyers."],
      ["Someone broke a contract", "Look for who it says pays the lawyers."],
      ["You’re thinking of suing", "Ask what it would cost to win."],
      ["Your company is being sued", "In most courts a company has to have one."],
      ["You’ve been served with a lawsuit", "This week. Don’t answer, and you can lose by default."],
    ],
    clock: {
      big: "21 days",
      body: "You have 21 days to answer a lawsuit in federal court, from the day you’re served. State courts set their own. Miss it, and you can lose without being heard.",
      blocks: { n: 21, unit: "day", ends: ["You’re served", "Your answer is due"] },
      source: { name: "Federal Rules of Civil Procedure, Rule 12", href: "https://www.law.cornell.edu/rules/frcp/rule_12" },
    },
    fees: ["hourly", "retainer", "contingency"],
    cost: "Usually by the hour, out of an amount you pay up front. If you’re the one owed money, some take a share instead.",
    ask: ["What’s this worth, and what would it cost to win it?", "When would you tell me to settle?", "Who else might be responsible, or have insurance?", "Who does the work, and who do I call?"],
  },
  {
    id: "tax",
    slug: "tax",
    word: "tax",
    lead: "For a letter from the IRS, a bill you can’t pay, or years you didn’t file.",
    papers: [
      { name: "The letter, every page", why: "The number in the corner says what it is.", look: { kind: "letter", from: "Notice of Deficiency", re: "Tax year 2023", body: "We have determined that you owe additional tax of $6,318.00. If you disagree, you may petition the Tax Court.", box: ["Notice", "CP3219N"] } },
      { name: "The returns it’s about", why: "Just as you filed them.", look: RETURN },
      { name: "Receipts and bank statements", why: "For anything you took off.", look: { kind: "table", title: "Receipts, 2023", rows: [["Tools", "1,204.18"], ["Van repairs", "2,866.40"], ["Phone, half", "438.00"], ["Insurance", "1,790.00"]], total: ["In all", "$6,298.58"] } },
      { name: "W-2s and 1099s", why: "What others told the IRS about you.", look: { kind: "form", number: "W-2", title: "Wage and Tax Statement", fields: [["Employer", "Harbor Street Bakery"], ["Wages", "58,240.00"], ["Tax withheld", "5,566.60"]] } },
      { name: "Anything you’ve sent back", why: "With the date, and proof you mailed it.", look: { kind: "note", title: "Sent", lines: ["Feb 3, called, held 50 min", "Feb 11, mailed the receipts", "Feb 14, certified, signed for"] } },
    ],
    need: [
      ["The letter is about a small mistake", "You can often fix it by answering."],
      ["You can’t pay all of it", "The IRS has payment plans. Ask what else you qualify for."],
      ["You’re being audited", "Bring someone who does this every day."],
      ["There are years you didn’t file", "Talk to a lawyer before you file them."],
      ["An agent asks about a crime", "Now. Don’t answer without a lawyer."],
    ],
    clock: {
      big: "90 days",
      body: "You have 90 days from the date on a notice of deficiency to take it to the Tax Court. It’s 150 if you’re outside the country.",
      blocks: { n: 90, unit: "day", ends: ["The date on the notice", "Last day to petition"] },
      source: { name: "Internal Revenue Service", href: "https://www.irs.gov/individuals/understanding-your-cp3219n-notice" },
    },
    fees: ["hourly", "flat"],
    cost: "By the hour, or one price for a set job such as an appeal. If your income is low, a tax clinic may help free or for a small fee.",
    ask: ["Can you deal with the IRS for me from now on?", "What does this letter really ask for, and by when?", "What can come down: the tax, the penalties or the interest?", "What will it cost in all, and what could make it cost more?"],
  },
  {
    id: "intellectual_property",
    slug: "intellectual-property",
    word: "intellectual property",
    lead: "For a name, an invention or a work you want to keep as yours.",
    papers: [
      { name: "The thing itself", why: "The logo, the work, or a drawing of how it works.", look: { kind: "figure" } },
      { name: "The day you first showed it", why: "Or sold it. It can start a deadline.", look: { kind: "date", title: "First shown on", day: "May 9", at: "Riverside Maker Fair, 2026" } },
      { name: "Who made it with you", why: "And what they signed.", look: { kind: "contract", title: "Design agreement", clauses: [["3. Work", "Drawings of a folding lamp."], ["5. Ownership", "To be agreed."], ["6. Fee", "$2,400 on delivery."]] } },
      { name: "Where you use it", why: "Labels, packaging, your site.", look: { kind: "photo", lines: ["On the shelf", "Corner Market, July"] } },
      { name: "The copy you found", why: "Where and when, before it disappears.", look: { kind: "letter", from: "Listing, saved Nov 2", re: "Folding lamp, brass", body: "$18.99. Ships from Ohio. 214 sold this month. Seller: brightdeals44." } },
    ],
    need: [
      ["You wrote, drew or recorded it", "It’s already yours. Registering is a form."],
      ["You’re choosing a name", "Have one search it before you print it."],
      ["Someone else made it for you", "Get it in writing that you own it."],
      ["You’re about to show an invention", "See one first. Showing it starts a clock."],
      ["A letter says you copied", "This week. Don’t answer it yourself."],
    ],
    clock: {
      big: "1 year",
      body: "Once you’ve made an invention public, you have one year to file for a U.S. patent.",
      blocks: { n: 52, unit: "week", ends: ["You show it", "Last week to file"] },
      source: { name: "U.S. Code, Title 35, Section 102", href: "https://www.law.cornell.edu/uscode/text/35/102" },
    },
    fees: ["flat", "hourly"],
    cost: "Often one price for each filing, with the government’s fee on top. Disputes are by the hour.",
    ask: ["Is this a trademark, a copyright or a patent?", "Is anyone already using it?", "Where does this protect me, and for how long?", "What will it cost in all, and what could make it cost more?"],
  },
];

export const findArea = (slug: string) => FIND_AREAS.find((a) => a.slug === slug);
export const findAreaFor = (id: string) => FIND_AREAS.find((a) => a.id === id);

/** "a family lawyer", "an immigration lawyer". */
export const aLawyer = (a: FindArea) => `${/^[aeiou]/.test(a.word) ? "an" : "a"} ${a.word} lawyer`;
export const practiceName = (a: FindArea) => PRACTICE_AREAS.find((p) => p.id === a.id)!.label;

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "-");
export const FIND_STATES = US_STATES.map((s) => ({ ...s, slug: slugOf(s.name) }));
export type FindState = (typeof FIND_STATES)[number];
export const findState = (slug: string) => FIND_STATES.find((s) => s.slug === slug);

/** /find-a-lawyer/family, or /find-a-lawyer/family/new-york. */
export const findPath = (area: FindArea, state?: { slug: string }): `/${string}` => `/find-a-lawyer/${area.slug}${state ? `/${state.slug}` : ""}`;
