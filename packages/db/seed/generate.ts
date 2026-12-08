/**
 * A synthetic book of business for Hale & Ortiz LLP: 145 clients around the five hand-made ones in
 * seed.ts, with their contacts, matters, the parties to those matters, calls, meetings, notes and
 * tasks. Everyone and everything here is invented. Every email address is on a reserved `.example`
 * domain and every phone number is in 555-0100 to 555-0199, the block set aside for fiction.
 *
 * The same seed and `now` always give the same firm: a seeded generator (mulberry32) picks from
 * word lists, and every date is worked out from `now`, never read from the clock.
 */

export type MemberKey = "rachel" | "marcus" | "priya" | "daniel" | "sofia";
import type { ConflictsStatus, EngagementStatus, FeeTerms } from "@spector/core";

export const ATTORNEYS = ["rachel", "marcus", "priya"] as const;
export type AttorneyKey = (typeof ATTORNEYS)[number];

export const PRACTICE_AREAS = [
  "Commercial",
  "Corporate",
  "Employment",
  "Family",
  "Intellectual property",
  "Litigation",
  "Real estate",
  "Trusts & estates",
] as const;
export type PracticeArea = (typeof PRACTICE_AREAS)[number];

export type ClientStatus = "lead" | "client" | "former";
export type ClientRole = "billing_contact" | "decision_maker" | "primary_contact";
export type PartyRole = "adverse_party" | "opposing_counsel" | "related_party" | "witness" | "expert" | "referral_source";
export type CallOutcome = "connected" | "left_voicemail" | "no_answer" | "busy" | "wrong_number";

/** 9:00 on Sunday, December 6, 2026, in New York: the moment the seeded firm is seen at. */
export const SEED_NOW = new Date("2026-12-06T14:00:00.000Z");

/**
 * The five hand-made clients in seed.ts: their client numbers and the day each first came to the
 * firm. Client numbers follow that order, so the generated clients are numbered around them.
 */
export const HAND_MADE = [
  { number: 1001, name: "Acme Corp", createdOn: "2021-03-15" },
  { number: 1030, name: "Smith Dental Group PLLC", createdOn: "2023-05-08" },
  { number: 1059, name: "Helen Greer", createdOn: "2024-06-12" },
  { number: 1080, name: "Orbit Robotics Inc.", createdOn: "2025-02-10" },
  { number: 1150, name: "Maria Lopez", createdOn: "2026-12-04" },
] as const;

export interface SyntheticClient {
  /** The firm's client number: the order it took the client on. Matter numbers start with it. */
  number: number;
  kind: "organization" | "person";
  name: string;
  email: string | null;
  phone: string | null;
  domain: string | null;
  status: ClientStatus;
  responsible: AttorneyKey;
  originating: AttorneyKey;
  practiceArea: PracticeArea;
  industry: string | null;
  address: string | null;
  source: string | null;
  aiConsent: boolean | null;
  /** The day they became a client, in the firm's time zone. Null for leads. */
  clientSince: string | null;
  createdAt: string;
}

export interface SyntheticPerson {
  /** Unique in the firm: the person's full name. */
  key: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  company: string | null;
  /** The client they work for, by name. */
  client: string | null;
  roles: ClientRole[];
  /** When they went into the firm's records: with their client, or when a matter first named them. */
  createdAt: string;
}

/** The firm's intake pipeline: four stages a matter is taken on in, then Open, then Closed. */
export type IntakeStage = "New lead" | "Consultation" | "Conflicts" | "Engagement" | "Open" | "Closed";

export interface SyntheticMatter {
  number: string;
  /** The client, by name. */
  client: string;
  name: string;
  practiceArea: PracticeArea;
  status: "intake" | "open" | "closed";
  /** Its stage in the intake pipeline. Its status follows from it. */
  intakeStage: IntakeStage;
  /** An open matter's stage in its practice area's pipeline. */
  workStage: string | null;
  /** Days before now it entered the stage it's in: its intake stage, its work stage once open, Closed once closed. */
  enteredDaysAgo: number;
  conflicts: ConflictsStatus;
  engagement: EngagementStatus;
  feeTerms: FeeTerms | null;
  jurisdiction: string | null;
  /** Who brought the matter in. */
  originating: AttorneyKey;
  lead: AttorneyKey;
  openedOn: string;
  closedOn: string | null;
}

export interface SyntheticParty {
  matter: string;
  role: PartyRole;
  /** A person's key, or an organization's name: exactly one of the two. */
  person: string | null;
  organization: string | null;
}

export interface SyntheticActivity {
  kind: "note" | "call" | "meeting";
  client: string;
  matter: string | null;
  person: string | null;
  occurredAt: string;
  title: string | null;
  body: string;
  direction: "inbound" | "outbound" | null;
  outcome: CallOutcome | null;
  durationMinutes: number | null;
  pinned: boolean;
  by: MemberKey;
}

export interface SyntheticTask {
  title: string;
  client: string;
  matter: string | null;
  person: string | null;
  dueAt: string | null;
  completedAt: string | null;
  assignee: MemberKey;
  by: MemberKey;
  createdAt: string;
}

export interface SyntheticFirm {
  clients: SyntheticClient[];
  people: SyntheticPerson[];
  matters: SyntheticMatter[];
  parties: SyntheticParty[];
  activities: SyntheticActivity[];
  tasks: SyntheticTask[];
}

// ───────────────────────────── word lists ─────────────────────────────

const FIRST_NAMES = [
  "Aaliyah", "Adrian", "Aisha", "Alejandro", "Amara", "Andre", "Anika", "Arjun", "Beatriz", "Benjamin",
  "Bianca", "Caleb", "Camila", "Carmen", "Chloe", "Darius", "Deepa", "Diego", "Dmitri", "Eleanor",
  "Elena", "Elijah", "Emeka", "Esther", "Fatima", "Felix", "Gabriel", "Grace", "Hannah", "Hiroshi",
  "Ibrahim", "Imani", "Isaac", "Ivy", "Jamal", "Javier", "Jin", "Joanna", "Jonah", "Julia",
  "Kamal", "Keisha", "Kenji", "Kofi", "Lakshmi", "Layla", "Leon", "Lucia", "Malik", "Mateo",
  "Maya", "Mei", "Miriam", "Nadia", "Naomi", "Nikhil", "Noah", "Olga", "Omar", "Oscar",
  "Paolo", "Quinn", "Rafael", "Rania", "Ravi", "Renée", "Rosa", "Ruth", "Samuel", "Sara",
  "Simone", "Søren", "Tariq", "Teresa", "Theo", "Valentina", "Victor", "Wei", "Yara", "Yusuf",
  "Zainab", "Zoë",
] as const;

const LAST_NAMES = [
  "Abbott", "Adeyemi", "Alvarado", "Andersen", "Banerjee", "Bauer", "Bennett", "Brennan", "Castillo", "Chandler",
  "Cho", "Coleman", "Costa", "Dalton", "Delgado", "Dimitriou", "Douglas", "Dubois", "Ellison", "Esposito",
  "Farrell", "Fischer", "Fitzgerald", "Fujimoto", "Gallagher", "Goldberg", "Gutierrez", "Hammond", "Hartley", "Huang",
  "Iyer", "Jablonski", "Jensen", "Kaplan", "Kaur", "Kowalski", "Kumar", "Larsen", "Levy", "Lombardi",
  "Mahoney", "Marsh", "Mendoza", "Mensah", "Moreau", "Muñoz", "Murphy", "Nakamura", "Navarro", "Novak",
  "Obi", "O'Connor", "Olsen", "Ortega", "Patel", "Petrov", "Ramirez", "Reyes", "Rosen", "Rossi",
  "Sato", "Schwartz", "Silva", "Sullivan", "Tanaka", "Thompson", "Torres", "Vasquez", "Volkov", "Walsh",
  "Weiss", "Whitaker", "Wójcik", "Yamamoto", "Zhou",
] as const;

/** Every name the hand-made firm already uses: its people, clients, contacts and parties. */
const TAKEN_PEOPLE = [
  "Rachel Lee", "Marcus Ortiz", "Priya Shah", "Daniel Kim", "Sofia Alvarez", "Avery Chen",
  "Helen Greer", "Maria Lopez", "Jordan Park", "Sam Ito", "Alan Smith", "Sana Qureshi",
  "Kara Whitman", "Evan Brooks", "Robert Jones", "Dana Whitfield", "Tom Becker",
];

const PLACES = [
  "Harborview", "Bluestone", "Brightwater", "Cedar Ridge", "Ironbridge", "Lakeshore", "Northstar", "Oakhurst",
  "Pinecrest", "Redwood", "Silverline", "Stonebrook", "Westfield", "Beacon", "Copper Kettle", "Driftwood",
  "Evergreen", "Fairhaven", "Granite", "Highline", "Juniper", "Kingsbridge", "Larchmont", "Riverside",
  "Sparrow", "Willow Creek", "Bayside", "Fieldstone", "Gramercy", "Hollis", "Kensington", "Lenox",
  "Orchard", "Prospect", "Sutton", "Whitestone", "Ashgrove", "Blue Heron", "Clearwater", "Foxglove",
  "Greystone", "Hearthside", "Ivyway", "Lantern", "Millbrook", "Moonrise", "Pebble Creek", "Quarry Hill",
  "Saltbox", "Thistle", "Tidewell", "Upland", "Windrose", "Yellowbrick",
] as const;

interface Trade {
  noun: string;
  suffix: string;
  industry: string;
  /** The practice areas a business like this usually brings to the firm. */
  practices: readonly PracticeArea[];
  /** Who usually calls the firm for it. */
  titles: readonly string[];
}

const GENERAL_TITLES = ["Chief executive officer", "Founder", "President", "Chief operating officer", "General counsel", "Owner"];

const TRADES: readonly Trade[] = [
  { noun: "Dental Partners", suffix: "PLLC", industry: "Healthcare", practices: ["Employment", "Real estate"], titles: ["Practice manager", "Owner"] },
  { noun: "Pediatrics", suffix: "PC", industry: "Healthcare", practices: ["Employment", "Commercial"], titles: ["Practice manager", "Medical director"] },
  { noun: "Physical Therapy", suffix: "PLLC", industry: "Healthcare", practices: ["Real estate", "Employment"], titles: ["Owner", "Practice manager"] },
  { noun: "Animal Hospital", suffix: "PC", industry: "Healthcare", practices: ["Commercial", "Employment"], titles: ["Owner", "Medical director"] },
  { noun: "Logistics", suffix: "LLC", industry: "Transportation", practices: ["Commercial", "Litigation"], titles: GENERAL_TITLES },
  { noun: "Freight", suffix: "Inc.", industry: "Transportation", practices: ["Commercial", "Litigation"], titles: GENERAL_TITLES },
  { noun: "Bakery", suffix: "LLC", industry: "Food & beverage", practices: ["Real estate", "Employment"], titles: ["Owner", "Founder"] },
  { noun: "Coffee Roasters", suffix: "LLC", industry: "Food & beverage", practices: ["Intellectual property", "Commercial"], titles: ["Founder", "Owner"] },
  { noun: "Brewing Company", suffix: "", industry: "Food & beverage", practices: ["Intellectual property", "Real estate"], titles: ["Founder", "President"] },
  { noun: "Restaurant Group", suffix: "LLC", industry: "Hospitality", practices: ["Real estate", "Employment"], titles: ["Managing partner", "Chief operating officer"] },
  { noun: "Hotel", suffix: "LLC", industry: "Hospitality", practices: ["Real estate", "Litigation"], titles: ["General manager", "Owner"] },
  { noun: "Architects", suffix: "LLP", industry: "Architecture & design", practices: ["Commercial", "Litigation"], titles: ["Managing partner", "Principal"] },
  { noun: "Design Studio", suffix: "LLC", industry: "Architecture & design", practices: ["Intellectual property", "Commercial"], titles: ["Founder", "Principal"] },
  { noun: "Builders", suffix: "Inc.", industry: "Construction", practices: ["Litigation", "Commercial"], titles: ["President", "Owner"] },
  { noun: "Construction", suffix: "Corp.", industry: "Construction", practices: ["Litigation", "Employment"], titles: ["President", "Chief operating officer"] },
  { noun: "Capital", suffix: "LP", industry: "Financial services", practices: ["Corporate", "Litigation"], titles: ["Managing partner", "General counsel"] },
  { noun: "Wealth Advisors", suffix: "LLC", industry: "Financial services", practices: ["Corporate", "Employment"], titles: ["Managing director", "Chief compliance officer"] },
  { noun: "Software", suffix: "Inc.", industry: "Technology", practices: ["Corporate", "Intellectual property"], titles: GENERAL_TITLES },
  { noun: "Analytics", suffix: "Inc.", industry: "Technology", practices: ["Corporate", "Commercial"], titles: GENERAL_TITLES },
  { noun: "Labs", suffix: "Inc.", industry: "Technology", practices: ["Intellectual property", "Corporate"], titles: GENERAL_TITLES },
  { noun: "Properties", suffix: "LLC", industry: "Real estate", practices: ["Real estate", "Litigation"], titles: ["Managing member", "Asset manager"] },
  { noun: "Realty", suffix: "Corp.", industry: "Real estate", practices: ["Real estate", "Commercial"], titles: ["President", "Asset manager"] },
  { noun: "Media", suffix: "LLC", industry: "Media", practices: ["Intellectual property", "Commercial"], titles: GENERAL_TITLES },
  { noun: "Productions", suffix: "Inc.", industry: "Media", practices: ["Intellectual property", "Employment"], titles: ["Executive producer", "Founder"] },
  { noun: "Apparel", suffix: "Co.", industry: "Retail", practices: ["Intellectual property", "Commercial"], titles: GENERAL_TITLES },
  { noun: "Home Goods", suffix: "Inc.", industry: "Retail", practices: ["Commercial", "Real estate"], titles: GENERAL_TITLES },
  { noun: "Pharmacy", suffix: "Inc.", industry: "Retail", practices: ["Real estate", "Commercial"], titles: ["Owner", "Pharmacist in charge"] },
  { noun: "Manufacturing", suffix: "Co.", industry: "Manufacturing", practices: ["Commercial", "Employment"], titles: GENERAL_TITLES },
  { noun: "Metalworks", suffix: "LLC", industry: "Manufacturing", practices: ["Commercial", "Litigation"], titles: ["Owner", "President"] },
  { noun: "Foundation", suffix: "", industry: "Nonprofit", practices: ["Corporate", "Employment"], titles: ["Executive director", "Board chair"] },
  { noun: "Montessori School", suffix: "", industry: "Education", practices: ["Employment", "Real estate"], titles: ["Head of school", "Board chair"] },
];

/** A trade association whose name runs past 100 characters, so the index has one to truncate. */
const LONG_NAME = "The Northeastern Regional Association of Independent Hardware, Lumber and Building Supply Retailers, Inc.";

const DECIDERS = new Set([
  "Chief executive officer", "Founder", "President", "Owner", "Managing partner", "Managing member", "Principal",
  "Executive director", "Head of school", "Medical director", "Managing director", "General manager", "Executive producer",
]);
const FINANCE_TITLES = ["Chief financial officer", "Controller", "Office manager", "Head of finance"];
const OTHER_TITLES = ["Head of people", "Operations manager", "Facilities manager", "Project manager", "Executive assistant"];

const ORG_PRACTICES: readonly (readonly [PracticeArea, number])[] = [
  ["Commercial", 3], ["Corporate", 3], ["Litigation", 2], ["Real estate", 2], ["Employment", 2], ["Intellectual property", 1],
];
const PERSON_PRACTICES: readonly (readonly [PracticeArea, number])[] = [
  ["Trusts & estates", 4], ["Family", 3], ["Employment", 2], ["Real estate", 2], ["Litigation", 1],
];
/** Who usually leads which work: the partners split the business work, Priya the personal side. */
const PRACTICE_ATTORNEYS: Record<PracticeArea, readonly (readonly [AttorneyKey, number])[]> = {
  Commercial: [["rachel", 3], ["marcus", 3], ["priya", 1]],
  Corporate: [["marcus", 4], ["rachel", 1], ["priya", 1]],
  Employment: [["rachel", 3], ["marcus", 1], ["priya", 1]],
  Family: [["priya", 3], ["rachel", 2]],
  "Intellectual property": [["rachel", 3], ["marcus", 1], ["priya", 1]],
  Litigation: [["rachel", 4], ["priya", 1], ["marcus", 1]],
  "Real estate": [["marcus", 4], ["priya", 1], ["rachel", 1]],
  "Trusts & estates": [["priya", 3], ["rachel", 2]],
};

const SOURCES: readonly (readonly [string, number])[] = [
  ["Client referral", 30], ["Attorney referral", 20], ["Website", 20], ["Bar association", 8], ["Event", 8], ["Directory listing", 6],
];

const STREETS = [
  "Larkspur Lane", "Quarry Road", "Foundry Street", "Orchard Way", "Linden Avenue", "Canal Place", "Granite Row",
  "Ferry Road", "Mill Lane", "Station Plaza", "Mercer Court", "Juniper Street", "Pier Avenue", "Cobble Lane",
  "Kiln Street", "Lantern Way", "Tanner Street", "Wharf Road",
];
const CITIES: readonly (readonly [string, string, readonly string[]])[] = [
  ["New York", "NY", ["10001", "10003", "10011", "10013", "10016", "10018", "10022", "10036"]],
  ["Brooklyn", "NY", ["11201", "11211", "11215", "11217"]],
  ["Long Island City", "NY", ["11101"]],
  ["White Plains", "NY", ["10601"]],
  ["Yonkers", "NY", ["10701"]],
  ["Hoboken", "NJ", ["07030"]],
  ["Jersey City", "NJ", ["07302"]],
  ["Stamford", "CT", ["06901"]],
];

const AREA_CODES = ["212", "646", "718", "917", "347", "914", "516", "201", "973"];
/** The hand-made clients' numbers, so a search for one of them finds only that client. */
const TAKEN_PHONE_ENDINGS = new Set([42, 23, 31, 67, 86]);

const LAW_FIRMS = [
  { name: "Calder & Finch LLP", domain: "calderfinch.example" },
  { name: "Ostrander Vail LLP", domain: "ostrandervail.example" },
  { name: "Pryor Kessel PC", domain: "pryorkessel.example" },
  { name: "Haddad & Rhee LLP", domain: "haddadrhee.example" },
  { name: "Thornbury Law Group", domain: "thornburylaw.example" },
  { name: "Asante Brandt LLP", domain: "asantebrandt.example" },
  { name: "Okafor & Lund LLP", domain: "okaforlund.example" },
  { name: "Merriweather Gale PLLC", domain: "merriweathergale.example" },
];

const MARKS = ["LUMENRIDGE", "KESTREL", "SALTMARSH", "TIDEMARK", "FERNWAY", "COPPERLEAF", "BRIGHTLOOM", "NORTHPEAK", "QUILLON", "VERDANCE"];

/** How long a matter of each kind usually stays open, in days: beyond that it would have closed. */
const OPEN_AT_MOST: Record<PracticeArea, number> = {
  Commercial: 200,
  Corporate: 270,
  Employment: 450,
  Family: 600,
  "Intellectual property": 700,
  Litigation: 1000,
  "Real estate": 300,
  "Trusts & estates": 240,
};

/** How a matter's work reads in notes and tasks: a deal, a dispute, estate work, or none of those. */
type Flavor = "deal" | "dispute" | "estate" | "neutral";

/** What a client's work is about when a note isn't tied to one matter. */
const PRACTICE_DOCS: Record<PracticeArea, readonly string[]> = {
  Commercial: ["master services agreement", "supply agreement", "NDA"],
  Corporate: ["operating agreement", "board consent"],
  Employment: ["employee handbook", "offer letter"],
  Family: ["financial disclosure", "settlement proposal"],
  "Intellectual property": ["trademark application", "license agreement"],
  Litigation: ["settlement proposal", "discovery responses"],
  "Real estate": ["lease", "title report"],
  "Trusts & estates": ["will", "health care proxy"],
};

const TASK_TITLES: Record<Flavor, readonly string[]> = {
  neutral: ["Send the {doc} for review", "Follow up with {first}"],
  deal: ["Send the redline of the {doc}", "Review the other side's comments on the {doc}", "Prepare the signature packet"],
  dispute: ["Serve the {doc}", "Prepare exhibits", "Calendar the response deadline", "Draft the {doc}"],
  estate: ["Send the draft {doc}", "Schedule the signing", "Retitle the brokerage account"],
};
const PARALEGAL_TASKS = ["Collect the signed {doc}", "Request documents from {first}", "Update the matter folder"];
const BILLING_TASKS = ["Send the retainer invoice", "Follow up on the unpaid invoice", "Confirm the billing contact"];
const LEAD_TASKS = ["Run the conflict check", "Send the engagement letter", "Follow up with {first}", "Schedule an intake call"];

const CALL_NOTES: Record<Flavor | "any", readonly string[]> = {
  any: [
    "{first} asked about timing. Told them to expect the {doc} by {day}.",
    "Quick check-in. {first} has what they need for now and will call if anything changes.",
    "{first} called about the last invoice. Went through the time entries; no changes needed.",
    "Went over the open points in the {doc} with {first}. Two left; I'll send a proposal on both.",
  ],
  neutral: [],
  deal: [
    "Walked {first} through the {doc}. They're fine with all of it except the indemnity cap; I'll send a fallback position.",
    "{first} wants to move faster. Agreed to one round of comments on the {doc}.",
    "{first} confirmed who signs. The {doc} goes out for signature {day}.",
  ],
  dispute: [
    "Talked strategy with {first}. They'd rather settle than fight if the number is right.",
    "Went over the other side's latest offer with {first}. They want to counter; I'll draft a response.",
    "Prepared {first} for the deposition: the timeline and the documents they'll be asked about.",
  ],
  estate: [
    "Walked {first} through the {doc}. They want to name their sister as successor trustee.",
    "{first} asked whether the house should go into the trust. Explained the options; they'll think it over.",
    "{first} confirmed the beneficiaries. Updating the {doc} this week.",
  ],
};
const MISSED_CALLS: Record<Exclude<CallOutcome, "connected">, string> = {
  left_voicemail: "Left a voicemail for {first} about the {doc}.",
  no_answer: "No answer. Will try {first} again {day} morning.",
  busy: "Line was busy. Will try {first} again this afternoon.",
  wrong_number: "Wrong number on file for {first}. Asked the office for the right one.",
};
const MEETINGS = ["Strategy session", "Status update", "Document review", "Planning meeting"];
const MEETING_NOTES = [
  "Agreed on next steps: we draft the {doc}, {first} gathers the documents we asked for.",
  "Went through the timeline and the budget. {first} is comfortable with both.",
  "Reviewed the {doc} page by page. Changes go out by {day}.",
];
const TEAM_MEETING_NOTE = "{first} brought their team. We mapped who signs, who reviews and what's due when.";
const NOTES: Record<Flavor | "any", readonly string[]> = {
  any: [
    "Conflicts cleared for {matter}.",
    "Engagement letter signed and returned.",
    "Retainer received.",
    "Sent the first draft of the {doc}.",
    "{first} asked us to hold off until after the holidays.",
    "Comments on the {doc} came back. Mostly clean-up, plus one point to raise with {first}.",
  ],
  neutral: [],
  deal: ["Signature pages for the {doc} are in. Sending the executed copy to {first}."],
  dispute: ["Filed the {doc}. A copy is in the matter folder.", "The other side asked for a two-week extension. {first} is fine with it."],
  estate: ["{first} signed the {doc}. Originals are in the vault."],
};
const PINNED_NOTES = [
  "{first} prefers email to calls. Copy them on anything that needs a decision.",
  "Invoices go to the billing contact, with the matter number in the subject line.",
  "{first} is in meetings most mornings. Calls after 2 work best.",
  "{first} wants a heads-up before we send anything to the other side.",
];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

// ───────────────────────────── chance and dates ─────────────────────────────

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

class Dice {
  constructor(private readonly next: () => number) {}
  float(): number {
    return this.next();
  }
  /** A whole number from `min` to `max`, both included. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
  weighted<T>(options: readonly (readonly [T, number])[]): T {
    let r = this.next() * options.reduce((sum, [, w]) => sum + w, 0);
    for (const [value, w] of options) {
      r -= w;
      if (r < 0) return value;
    }
    return options.at(-1)![0];
  }
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
  sample<T>(items: readonly T[], k: number): T[] {
    return this.shuffle(items).slice(0, k);
  }
}

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayString = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => dayString(dayNumber(day) + n);
const isWeekday = (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
const minDay = (a: string, b: string) => (a < b ? a : b);
const maxDay = (a: string, b: string) => (a > b ? a : b);

function weekdayOnOrBefore(day: string): string {
  let d = day;
  while (!isWeekday(d)) d = addDays(d, -1);
  return d;
}
function weekdayOnOrAfter(day: string): string {
  let d = day;
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const NY_OFFSET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" });

/** `minutes` after midnight on `day` in New York, as an instant. Daylight saving included. */
export function newYork(day: string, minutes: number): string {
  const zone = NY_OFFSET.formatToParts(new Date(`${day}T17:00:00Z`)).find((p) => p.type === "timeZoneName")!.value;
  const offsetHours = Number(zone.replace("GMT", "")) || 0;
  return new Date(Date.parse(`${day}T00:00:00Z`) + (minutes - offsetHours * 60) * 60_000).toISOString();
}

/** A random weekday from `from` to `to`, both included (or `from` if the range is empty). */
function weekdayBetween(d: Dice, from: string, to: string): string {
  if (to <= from) return from;
  const day = addDays(from, d.int(0, dayNumber(to) - dayNumber(from)));
  const before = weekdayOnOrBefore(day);
  return before >= from ? before : minDay(weekdayOnOrAfter(day), to);
}

/** Office hours, 9:00 to 18:00. */
const officeMinutes = (d: Dice) => d.int(9 * 60, 18 * 60);

// ───────────────────────────── names ─────────────────────────────

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const slug = (text: string) => fold(text).replace(/[^a-z0-9]/g, "");
const SUFFIX = /,? (LLC|LLP|PLLC|Inc\.|Corp\.|Co\.|LP|PC)$/;
/** How a caption names a party: an organization without its suffix, a person by last name. */
const shortName = (name: string, kind: "organization" | "person") =>
  kind === "person" ? name.split(" ").at(-1)! : name.replace(SUFFIX, "");

class Names {
  private readonly people = new Set(TAKEN_PEOPLE.map(fold));
  private readonly orgs = new Set<string>(HAND_MADE.map((h) => fold(h.name)));
  constructor(private readonly d: Dice) {}

  claimPerson(first: string, last: string): void {
    this.people.add(fold(`${first} ${last}`));
  }
  person(last?: string): { first: string; last: string } {
    for (let tries = 0; tries < 1000; tries++) {
      const first = this.d.pick(FIRST_NAMES);
      const surname = last ?? this.d.pick(LAST_NAMES);
      const key = fold(`${first} ${surname}`);
      if (!this.people.has(key)) {
        this.people.add(key);
        return { first, last: surname };
      }
      if (last && tries > 50) last = undefined;
    }
    throw new Error("Ran out of people's names.");
  }
  org(make: () => string): string {
    for (let tries = 0; tries < 1000; tries++) {
      const name = make();
      if (!this.orgs.has(fold(name))) {
        this.orgs.add(fold(name));
        return name;
      }
    }
    throw new Error("Ran out of company names.");
  }
}

function phone(d: Dice): string {
  let ending = d.int(0, 99);
  while (TAKEN_PHONE_ENDINGS.has(ending)) ending = d.int(0, 99);
  return `(${d.pick(AREA_CODES)}) 555-01${String(ending).padStart(2, "0")}`;
}

function address(d: Dice, suite: boolean): string {
  const [city, state, zips] = d.pick(CITIES);
  const unit = suite && d.chance(0.4) ? `, Suite ${d.int(2, 30)}00` : "";
  return `${d.int(10, 980)} ${d.pick(STREETS)}${unit}, ${city}, ${state} ${d.pick(zips)}`;
}

const fill = (template: string, values: Record<string, string>) => {
  const text = template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// ───────────────────────────── the firm ─────────────────────────────

interface Identity {
  kind: "organization" | "person";
  name: string;
  trade: Trade | null;
  /** A person client's own first name. */
  first: string | null;
  domain: string | null;
}

/** Everything generated for one client, before it's flattened into the firm. */
interface Book {
  client: SyntheticClient;
  identity: Identity;
  contacts: SyntheticPerson[];
  matters: SyntheticMatter[];
  active: boolean;
}

export function generateFirm(seed: number, now: Date = SEED_NOW): SyntheticFirm {
  const d = new Dice(mulberry32(seed));
  const names = new Names(d);
  const today = NY_DATE.format(now);
  const lastWorkday = weekdayOnOrBefore(addDays(today, -1));

  const people: SyntheticPerson[] = [];
  const parties: SyntheticParty[] = [];
  const activities: SyntheticActivity[] = [];
  const tasks: SyntheticTask[] = [];

  const newPerson = (p: Omit<SyntheticPerson, "key">): SyntheticPerson => {
    const person = { key: `${p.firstName} ${p.lastName}`, ...p };
    people.push(person);
    return person;
  };

  // Opposing counsel the firm meets again and again: two lawyers at each of eight firms.
  const counsel = LAW_FIRMS.flatMap((firm) =>
    [0, 1].map((i) => {
      const { first, last } = names.person();
      return newPerson({
        firstName: first,
        lastName: last,
        email: `${slug(first[0]!)}${slug(last)}@${firm.domain}`,
        phone: d.chance(0.7) ? phone(d) : null,
        title: i === 0 ? "Partner" : "Associate",
        company: firm.name,
        client: null,
        roles: [],
        createdAt: "",
      });
    }),
  );

  const counterparty = () =>
    names.org(() => {
      const t = d.pick(TRADES);
      return `${d.pick(PLACES)} ${t.noun}${t.suffix ? ` ${t.suffix}` : ""}`;
    });

  // ── who the clients are ──
  const identities: Identity[] = [
    { kind: "organization", name: LONG_NAME, trade: { noun: "", suffix: "", industry: "Nonprofit", practices: ["Corporate", "Commercial"], titles: ["Executive director", "Board chair"] }, first: null, domain: "nerahardware.example" },
    { kind: "person", name: "José Álvarez", trade: null, first: "José", domain: null },
  ];
  names.claimPerson("José", "Álvarez");
  const domains = new Set(identities.flatMap((i) => (i.domain ? [i.domain] : [])));
  for (let i = 0; i < 88; i++) {
    const trade = d.pick(TRADES);
    const place = d.pick(PLACES);
    const name = names.org(() => `${d.pick(PLACES)} ${trade.noun}${trade.suffix ? ` ${trade.suffix}` : ""}`);
    let domain = `${slug(name.replace(SUFFIX, ""))}.example`;
    if (domains.has(domain) || domain.length > 40) domain = `${slug(place)}${slug(trade.noun.split(" ")[0]!)}.example`;
    while (domains.has(domain)) domain = domain.replace(".example", `${d.int(2, 9)}.example`);
    domains.add(domain);
    identities.push({ kind: "organization", name, trade, first: null, domain });
  }
  for (let i = 0; i < 55; i++) {
    const { first, last } = names.person();
    identities.push({ kind: "person", name: `${first} ${last}`, trade: null, first, domain: null });
  }

  // ── when each came to the firm: numbered in that order, around the hand-made clients ──
  const taken: { number: number; createdAt: string }[] = [];
  const anchors = [...HAND_MADE].sort((a, b) => a.number - b.number);
  for (let i = 0; i + 1 < anchors.length; i++) {
    const [a, b] = [anchors[i]!, anchors[i + 1]!];
    const span = dayNumber(b.createdOn) - dayNumber(a.createdOn);
    const picks = Array.from({ length: b.number - a.number - 1 }, () => {
      // Busier lately: the firm has been growing.
      const offset = 1 + Math.floor(d.float() ** 0.75 * (span - 1));
      let day = weekdayOnOrBefore(addDays(a.createdOn, offset));
      if (day <= a.createdOn) day = weekdayOnOrAfter(addDays(a.createdOn, 1));
      return { day, minutes: officeMinutes(d) };
    }).sort((x, y) => (x.day === y.day ? x.minutes - y.minutes : x.day < y.day ? -1 : 1));
    picks.forEach((p, j) => taken.push({ number: a.number + 1 + j, createdAt: newYork(p.day, p.minutes) }));
  }

  // ── what they are to the firm now: recent ones are leads, old ones have often moved on ──
  const order = d.shuffle(identities);
  const recent = taken.length - 30;
  const leads = new Set([...d.sample(range(recent, taken.length), 12), ...d.sample(range(40, recent), 2)]);
  const former = new Set<number>();
  const formerPool = range(0, recent).filter((i) => !leads.has(i));
  while (former.size < 28) {
    const i = d.weighted(formerPool.filter((x) => !former.has(x)).map((x) => [x, recent - x] as const));
    former.add(i);
  }

  const books: Book[] = taken.map(({ number, createdAt }, i) => {
    const identity = order[i]!;
    const status: ClientStatus = leads.has(i) ? "lead" : former.has(i) ? "former" : "client";
    const trade = identity.trade;
    const practiceArea: PracticeArea =
      identity.kind === "person"
        ? d.weighted(PERSON_PRACTICES)
        : trade && d.chance(0.75)
          ? d.pick(trade.practices)
          : d.weighted(ORG_PRACTICES);
    const responsible = d.weighted(PRACTICE_ATTORNEYS[practiceArea]);
    const partners: AttorneyKey[] = responsible === "rachel" ? ["marcus"] : responsible === "marcus" ? ["rachel"] : ["rachel", "marcus"];
    const createdOn = NY_DATE.format(new Date(createdAt));
    const clientSince = status === "lead" ? null : minDay(weekdayOnOrAfter(addDays(createdOn, d.int(0, 12))), lastWorkday);

    const contacts: SyntheticPerson[] = [];
    if (identity.kind === "organization" && !(status === "lead" && d.chance(0.4))) {
      const count = status === "lead" ? 1 : d.weighted([[1, 45], [2, 40], [3, 15]] as const);
      for (let c = 0; c < count; c++) {
        const { first, last } = names.person();
        const title = c === 0 ? d.pick(trade!.titles) : c === 1 ? d.pick(FINANCE_TITLES) : d.pick(OTHER_TITLES);
        const roles: ClientRole[] =
          c === 0 ? (DECIDERS.has(title) ? ["primary_contact", "decision_maker"] : ["primary_contact"]) : c === 1 && title !== "Office manager" ? ["billing_contact"] : [];
        contacts.push(
          newPerson({
            firstName: first,
            lastName: last,
            email: `${slug(first)}.${slug(last)}@${identity.domain}`,
            phone: d.chance(0.6) ? phone(d) : null,
            title,
            company: null,
            client: identity.name,
            roles,
            createdAt,
          }),
        );
      }
    }

    const email =
      identity.kind === "person"
        ? `${slug(identity.first!)}.${slug(identity.name.split(" ").at(-1)!)}@mail.example`
        : (contacts[0]?.email ?? `hello@${identity.domain}`);

    const client: SyntheticClient = {
      number,
      kind: identity.kind,
      name: identity.name,
      email,
      phone: d.chance(identity.kind === "organization" ? 0.85 : 0.75) ? phone(d) : null,
      domain: identity.domain,
      status,
      responsible,
      originating: d.chance(0.7) && responsible !== "priya" ? responsible : d.pick(partners),
      practiceArea,
      industry: trade?.industry ?? null,
      address: d.chance(identity.kind === "organization" ? 0.7 : 0.5) ? address(d, identity.kind === "organization") : null,
      source: d.weighted(SOURCES),
      aiConsent:
        status === "lead"
          ? d.chance(0.2) || null
          : d.weighted([[true, status === "client" ? 65 : 40], [false, 10], [null, status === "client" ? 25 : 50]] as const),
      clientSince,
      createdAt,
    };

    // A client the firm has worked with lately has an open matter; a dormant one has none open.
    const active = status === "client" && d.chance(0.8);
    return { client, identity, contacts, matters: [], active };
  });

  // ── matters and their parties ──
  const kinds = new Map<string, MatterKind>();
  for (const book of books) {
    const { client } = book;
    const createdOn = NY_DATE.format(new Date(client.createdAt));
    const caption = shortName(client.name, client.kind);
    const lead = (): AttorneyKey => (d.chance(0.8) ? client.responsible : d.weighted(PRACTICE_ATTORNEYS[client.practiceArea]));

    let plans: { openedOn: string; status: SyntheticMatter["status"]; closedOn: string | null }[] = [];
    if (client.status === "lead") {
      if (d.chance(0.35)) plans = [{ openedOn: weekdayOnOrAfter(createdOn), status: "intake", closedOn: null }];
    } else {
      const since = client.clientSince!;
      const count = client.status === "former" ? d.weighted([[1, 6], [2, 3], [3, 1]] as const) : d.weighted([[1, 9], [2, 7], [3, 3], [4, 1]] as const);
      const lastOpen = client.status === "former" ? maxDay(since, minDay(addDays(since, 900), addDays(lastWorkday, -150))) : lastWorkday;
      const opened = [since, ...Array.from({ length: count - 1 }, () => weekdayBetween(d, since, lastOpen))].sort();
      const latestClose = client.status === "former" ? addDays(lastWorkday, -95) : book.active ? lastWorkday : addDays(lastWorkday, -35);
      const close = (openedOn: string) => maxDay(openedOn, minDay(weekdayOnOrBefore(addDays(openedOn, d.int(20, 400))), weekdayOnOrBefore(latestClose)));
      // Work of this kind opened before `limit` would have wrapped up by now.
      const limit = addDays(lastWorkday, -OPEN_AT_MOST[client.practiceArea]);
      plans = opened.map((openedOn, j) => {
        const newest = j === opened.length - 1;
        if (client.status === "former" || !book.active) return { openedOn, status: "closed", closedOn: close(openedOn) };
        if (newest) {
          // Now and then the newest matter is still being taken on.
          if (d.chance(0.12)) return { openedOn: maxDay(openedOn, weekdayBetween(d, addDays(lastWorkday, -20), lastWorkday)), status: "intake", closedOn: null };
          return { openedOn: openedOn < limit ? weekdayBetween(d, maxDay(since, limit), lastWorkday) : openedOn, status: "open", closedOn: null };
        }
        return d.chance(0.3) && openedOn >= limit ? { openedOn, status: "open", closedOn: null } : { openedOn, status: "closed", closedOn: close(openedOn) };
      });
      plans.sort((x, y) => (x.openedOn < y.openedOn ? -1 : x.openedOn > y.openedOn ? 1 : 0));
    }

    plans.forEach((plan, j) => {
      const number = `${client.number}.${String(j + 1).padStart(3, "0")}`;
      const kind = matterKind(d, names, client.practiceArea, client.kind, caption, client.name, counterparty);
      const implied = kind.parties;
      kinds.set(number, kind);
      const workStage = plan.status === "open" ? d.pick(kind.stages) : null;
      const matterLead = lead();
      book.matters.push({
        number,
        client: client.name,
        name: kind.name,
        practiceArea: client.practiceArea,
        status: plan.status,
        ...pipelinePlace(seed, number, client.practiceArea, plan, matterLead, client.originating, today, lastWorkday),
        workStage,
        lead: matterLead,
        openedOn: plan.openedOn,
        closedOn: plan.closedOn,
      });
      for (const p of implied) {
        if (p.kind === "organization") {
          parties.push({ matter: number, role: p.role, person: null, organization: p.name });
        } else {
          const person = newPerson({ firstName: p.first, lastName: p.last, email: null, phone: null, title: p.title, company: p.company, client: null, roles: [], createdAt: newYork(plan.openedOn, 9 * 60 + 30) });
          parties.push({ matter: number, role: p.role, person: person.key, organization: null });
        }
      }
      if (OPPOSED.has(client.practiceArea) && implied.length > 0 && d.chance(0.65)) {
        parties.push({ matter: number, role: "opposing_counsel", person: d.pick(counsel).key, organization: null });
      }
      if (client.practiceArea === "Litigation" && d.chance(0.2)) {
        const { first, last } = names.person();
        const expert = newPerson({ firstName: first, lastName: last, email: `${slug(first)}@${slug(last)}consulting.example`, phone: null, title: d.pick(["Forensic accountant", "Structural engineer", "Economist"]), company: `${last} Consulting LLC`, client: null, roles: [], createdAt: newYork(plan.openedOn, 9 * 60 + 30) });
        parties.push({ matter: number, role: "expert", person: expert.key, organization: null });
      }
      if (d.chance(0.08) && people.some((p) => p.client && p.client !== client.name)) {
        const referrer = d.pick(people.filter((p) => p.client && p.client !== client.name));
        parties.push({ matter: number, role: "referral_source", person: referrer.key, organization: null });
      }
    });
  }

  // Opposing counsel went into the records with the first matter that named them.
  const openedOn = new Map(books.flatMap((b) => b.matters.map((m) => [m.number, m.openedOn] as const)));
  for (const c of counsel) {
    const first = parties.filter((p) => p.person === c.key).map((p) => openedOn.get(p.matter)!).sort()[0];
    c.createdAt = newYork(first ?? HAND_MADE[0].createdOn, 9 * 60 + 30);
  }

  // ── activity and tasks ──
  for (const book of books) {
    const { client, identity, contacts, matters } = book;
    const createdOn = NY_DATE.format(new Date(client.createdAt));
    const firstName = identity.first ?? contacts[0]?.firstName ?? "the client";
    const kindOf = (m: SyntheticMatter | null) => (m ? kinds.get(m.number)! : null);
    const docOf = (m: SyntheticMatter | null) => d.pick(kindOf(m)?.docs ?? PRACTICE_DOCS[client.practiceArea]);
    const flavorOf = (m: SyntheticMatter | null): Flavor => kindOf(m)?.flavor ?? "neutral";
    const day = () => d.pick(WEEKDAYS);
    const who = (): SyntheticPerson | null => (contacts.length === 0 ? null : d.chance(0.7) ? contacts[0]! : d.pick(contacts));
    const at = (on: string) => newYork(on, officeMinutes(d));

    // The latest day anything happened with this client, or null if nothing ever has.
    let lastDay: string | null;
    if (client.status === "lead") {
      // Some leads came in through the website and nobody has logged anything yet.
      lastDay = matters.length > 0 || d.chance(0.65) ? minDay(weekdayOnOrAfter(addDays(createdOn, d.int(0, 10))), lastWorkday) : null;
    } else if (client.status === "former") {
      const closed = matters.map((m) => m.closedOn!).sort().at(-1)!;
      // Some former clients came over from the old system with their matters but no history.
      lastDay = d.chance(0.15) ? null : minDay(weekdayOnOrAfter(addDays(closed, d.int(0, 20))), lastWorkday);
    } else if (book.active) {
      const [low, high] = d.weighted([[[0, 6], 45], [[7, 29], 35], [[30, 89], 15], [[90, 200], 5]] as const);
      lastDay = maxDay(client.clientSince!, weekdayOnOrBefore(addDays(lastWorkday, -d.int(low, high))));
    } else {
      const closed = matters.map((m) => m.closedOn!).sort().at(-1)!;
      lastDay = minDay(weekdayOnOrAfter(addDays(closed, d.int(0, 30))), addDays(lastWorkday, -31));
      lastDay = maxDay(lastDay, closed);
    }

    const drafts: SyntheticActivity[] = [];
    const log = (a: Omit<SyntheticActivity, "client" | "pinned" | "by"> & { by?: MemberKey; pinned?: boolean }) =>
      drafts.push({ client: client.name, pinned: false, by: client.responsible, ...a });

    const call = (on: string, matter: SyntheticMatter | null) => {
      const person = who();
      const outcome = d.weighted([["connected", 70], ["left_voicemail", 15], ["no_answer", 10], ["busy", 3], ["wrong_number", 2]] as const);
      const values = { first: person?.firstName ?? firstName, doc: docOf(matter), day: day() };
      log({
        kind: "call",
        matter: matter?.number ?? null,
        person: person?.key ?? null,
        occurredAt: at(on),
        title: null,
        body: fill(outcome === "connected" ? d.pick([...CALL_NOTES.any, ...CALL_NOTES[flavorOf(matter)]]) : MISSED_CALLS[outcome], values),
        direction: outcome === "connected" && d.chance(0.35) ? "inbound" : "outbound",
        outcome,
        durationMinutes: outcome === "connected" ? d.int(5, 40) : d.int(0, 1),
        by: matter?.lead ?? client.responsible,
      });
    };
    const meeting = (on: string, matter: SyntheticMatter | null, title: string) => {
      const person = who();
      log({
        kind: "meeting",
        matter: matter?.number ?? null,
        person: person?.key ?? null,
        occurredAt: at(on),
        title,
        body: fill(d.pick(person ? [...MEETING_NOTES, TEAM_MEETING_NOTE] : MEETING_NOTES), { first: person?.firstName ?? firstName, doc: docOf(matter), day: day() }),
        direction: null,
        outcome: null,
        durationMinutes: d.pick([30, 45, 60, 90]),
        by: matter?.lead ?? client.responsible,
      });
    };
    const note = (on: string, matter: SyntheticMatter | null) =>
      log({
        kind: "note",
        matter: matter?.number ?? null,
        person: null,
        occurredAt: at(on),
        title: null,
        body: fill(d.pick([...NOTES.any, ...NOTES[flavorOf(matter)]]), { first: firstName, doc: docOf(matter), matter: matter?.name ?? "the new matter" }),
        direction: null,
        outcome: null,
        durationMinutes: null,
        by: d.chance(0.15) ? "daniel" : (matter?.lead ?? client.responsible),
      });

    for (const m of matters) {
      const end = m.closedOn ?? lastWorkday;
      if (d.chance(0.55)) meeting(m.openedOn, m, m.status === "intake" ? "Intake meeting" : `Kickoff: ${m.name}`);
      else call(m.openedOn, m);
      const middle = m.status === "open" ? d.int(1, 4) : m.status === "closed" ? d.int(0, 2) : d.int(0, 1);
      for (let k = 0; k < middle; k++) {
        const on = weekdayBetween(d, m.openedOn, end);
        const kind = d.weighted([["call", 45], ["note", 35], ["meeting", 20]] as const);
        if (kind === "call") call(on, m);
        else if (kind === "note") note(on, m);
        else meeting(on, m, d.pick(MEETINGS));
      }
    }
    if (client.status === "lead" && matters.length === 0) call(createdOn, null);

    // Nothing after the client's last day; then make sure that day has something on it.
    const kept = lastDay === null ? [] : drafts.filter((a) => a.occurredAt.slice(0, 10) <= lastDay!);
    if (lastDay !== null) {
      const openThen = matters.filter((m) => m.openedOn <= lastDay! && (m.closedOn === null || m.closedOn >= lastDay!));
      const matter = openThen.length > 0 ? d.pick(openThen) : null;
      const before = drafts.length;
      const kind = d.weighted([["call", 50], ["note", 30], ["meeting", 20]] as const);
      if (kind === "call") call(lastDay, matter);
      else if (kind === "note") note(lastDay, matter);
      else meeting(lastDay, matter, matter ? d.pick(MEETINGS) : "Check-in");
      kept.push(...drafts.slice(before));
      // One note per client can sit at the top of its timeline.
      if (client.status !== "lead" && d.chance(0.25) && client.clientSince! <= lastDay) {
        kept.push({
          kind: "note",
          client: client.name,
          matter: null,
          person: null,
          occurredAt: newYork(client.clientSince!, 9 * 60 + 15),
          title: null,
          body: fill(d.pick(PINNED_NOTES), { first: firstName }),
          direction: null,
          outcome: null,
          durationMinutes: null,
          pinned: true,
          by: client.responsible,
        });
      }
    }
    activities.push(...kept);

    // Tasks: what's left to do on open matters, what got done, and leads waiting on the firm.
    const task = (t: Omit<SyntheticTask, "client">) => tasks.push({ client: client.name, ...t });
    const due = (on: string) => newYork(on, 17 * 60);
    for (const m of matters) {
      if (m.status !== "closed") {
        const open = d.weighted([[0, 35], [1, 45], [2, 20]] as const);
        for (let k = 0; k < open; k++) {
          const overdue = d.chance(0.12);
          const dueOn = d.chance(0.08) ? null : overdue ? weekdayOnOrBefore(addDays(lastWorkday, -d.int(0, 25))) : weekdayOnOrAfter(addDays(today, d.int(1, 30)));
          const createdOnDay = weekdayBetween(d, m.openedOn, dueOn ? minDay(addDays(dueOn, -1), lastWorkday) : lastWorkday);
          const assignee = d.weighted([[m.lead as MemberKey, 60], ["daniel", 25], ["sofia", 15]] as const);
          const list = assignee === "daniel" ? PARALEGAL_TASKS : assignee === "sofia" ? BILLING_TASKS : TASK_TITLES[flavorOf(m)];
          const person = list === PARALEGAL_TASKS ? who() : null;
          task({
            title: fill(d.pick(list), { doc: docOf(m), first: person?.firstName ?? firstName }),
            matter: m.number,
            person: person?.key ?? null,
            dueAt: dueOn ? due(dueOn) : null,
            completedAt: null,
            assignee,
            by: m.lead,
            createdAt: at(maxDay(createdOnDay, m.openedOn)),
          });
        }
      }
      // Done work: only on or before the client's last day, since finishing a task counts as activity.
      if (lastDay !== null && lastDay >= m.openedOn) {
        const done = d.weighted([[0, 40], [1, 40], [2, 20]] as const);
        for (let k = 0; k < done; k++) {
          const doneOn = weekdayBetween(d, m.openedOn, minDay(m.closedOn ?? lastDay, lastDay));
          task({
            title: fill(d.pick(TASK_TITLES[flavorOf(m)]), { doc: docOf(m), first: firstName }),
            matter: m.number,
            person: null,
            dueAt: due(weekdayOnOrAfter(addDays(doneOn, d.int(-3, 5)))),
            completedAt: at(doneOn),
            assignee: m.lead,
            by: m.lead,
            createdAt: newYork(maxDay(m.openedOn, weekdayOnOrBefore(addDays(doneOn, -d.int(1, 10)))), 9 * 60),
          });
        }
      }
    }
    if (client.status === "lead" && d.chance(0.5)) {
      const person = contacts[0] ?? null;
      task({
        title: fill(d.pick(LEAD_TASKS), { first: person?.firstName ?? firstName }),
        matter: null,
        person: person?.key ?? null,
        dueAt: due(weekdayOnOrAfter(addDays(createdOn, d.int(2, 7)))),
        completedAt: null,
        assignee: client.responsible,
        by: client.responsible,
        createdAt: at(createdOn),
      });
    }
  }

  return {
    clients: books.map((b) => b.client),
    people,
    matters: books.flatMap((b) => b.matters),
    parties,
    activities,
    tasks,
  };
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
}

/** Practice areas where there's usually a lawyer on the other side. */
const OPPOSED = new Set<PracticeArea>(["Litigation", "Employment", "Family", "Real estate", "Corporate", "Commercial", "Intellectual property"]);

type ImpliedParty =
  | { kind: "organization"; role: PartyRole; name: string }
  | { kind: "person"; role: PartyRole; first: string; last: string; title: string | null; company: string | null };

/** One matter: its name, the parties its name implies, the stages of its practice area's pipeline it can stand in while open, what it's about. */
interface MatterKind {
  name: string;
  parties: ImpliedParty[];
  stages: readonly string[];
  docs: readonly string[];
  flavor: Flavor;
}

const CLAIM = { stages: ["Investigation", "Agency charge", "Negotiating", "Mediation"], docs: ["position statement", "demand letter", "settlement agreement"], flavor: "dispute" } as const;
const SIGNING = ["Drafting", "Negotiating", "Signing"] as const;

/** A matter for a client in `practice`, with the parties it implies: the other side of a lawsuit, a landlord, an investor. */
function matterKind(
  d: Dice,
  names: Names,
  practice: PracticeArea,
  kind: "organization" | "person",
  caption: string,
  clientName: string,
  counterparty: () => string,
): MatterKind {
  const org = (role: PartyRole): ImpliedParty & { kind: "organization" } => ({ kind: "organization", role, name: counterparty() });
  const person = (role: PartyRole, title: string | null = null, last?: string): ImpliedParty & { kind: "person" } => {
    const n = names.person(last);
    return { kind: "person", role, first: n.first, last: n.last, title, company: null };
  };
  const street = () => `${d.int(10, 980)} ${d.pick(STREETS)}`;

  switch (practice) {
    case "Litigation": {
      const other = d.chance(0.6) ? org("adverse_party") : person("adverse_party");
      const theirs = other.kind === "organization" ? shortName(other.name, "organization") : other.last;
      const witness = d.chance(0.2) ? [person("witness", d.pick(["Store manager", "Former employee", "Building superintendent"]))] : [];
      const name = d.weighted([
        [`${caption} v. ${theirs}`, 4],
        [`${theirs} v. ${caption}`, 3],
        ["Breach of contract claim", 1],
        ["Insurance coverage dispute", 1],
      ] as const);
      return {
        name,
        parties: [other, ...witness],
        stages: ["Pleadings", "Discovery", "Motion practice", "Settlement talks", "Trial prep"],
        docs: ["answer", "discovery responses", "motion papers", "settlement proposal"],
        flavor: "dispute",
      };
    }
    case "Employment": {
      if (kind === "person") {
        const name = d.pick(["Wage and hour claim", "Discrimination charge (EEOC)", "Severance negotiation", "Non-compete review"]);
        if (name === "Non-compete review") return { name, parties: [], stages: ["Investigation", "Negotiating"], docs: ["non-compete agreement", "offer letter"], flavor: "deal" };
        return { name, parties: [org("adverse_party")], ...CLAIM };
      }
      if (d.chance(0.5)) {
        const name = d.pick(["Executive employment agreement", "Employee handbook update", "Non-compete review"]);
        const docs = name === "Employee handbook update" ? ["employee handbook", "leave policy"] : ["employment agreement", "offer letter"];
        return { name, parties: [], stages: ["Drafting", "Negotiating"], docs, flavor: "deal" };
      }
      const employee = person("adverse_party", "Former employee");
      return { name: `${d.pick(["Wage and hour claim", "Severance negotiation"])}: ${employee.first} ${employee.last}`, parties: [employee], ...CLAIM };
    }
    case "Family": {
      const name = d.pick(["Divorce", "Prenuptial agreement", "Custody modification", "Child support review", "Adoption"]);
      if (name === "Adoption") return { name, parties: [], stages: ["Filing", "Hearing", "Finalization"], docs: ["adoption petition", "home study report"], flavor: "neutral" };
      if (name === "Prenuptial agreement") return { name, parties: [person("related_party")], stages: ["Drafting", "Negotiating", "Finalization"], docs: ["prenuptial agreement", "financial disclosure"], flavor: "deal" };
      if (name === "Divorce") return { name, parties: [person("adverse_party")], stages: ["Negotiating", "Mediation", "Discovery", "Filing"], docs: ["settlement proposal", "financial disclosure", "separation agreement"], flavor: "dispute" };
      return { name, parties: [person("adverse_party")], stages: ["Filing", "Mediation", "Hearing"], docs: ["petition", "parenting plan", "financial disclosure"], flavor: "dispute" };
    }
    case "Real estate": {
      const where = street();
      const owner = (): ImpliedParty[] => [{ kind: "organization", role: "related_party", name: `${where} ${d.pick(["Associates", "Owner", "Holdings"])} LLC` }];
      const deal = d.pick(kind === "person" ? ["purchase", "sale", "lease review"] : ["lease renewal", "commercial lease", "purchase", "zoning", "refinancing"]);
      switch (deal) {
        case "purchase":
        case "sale":
          return { name: `${deal === "purchase" ? "Purchase" : "Sale"} of ${where}`, parties: owner(), stages: ["Contract", "Due diligence", "Closing"], docs: ["purchase contract", "title report", "closing statement"], flavor: "deal" };
        case "zoning":
          return { name: "Zoning variance", parties: [], stages: ["Due diligence", "Filing"], docs: ["variance application", "site plan"], flavor: "neutral" };
        case "refinancing":
          return { name: "Refinancing", parties: [], stages: ["Due diligence", "Negotiating", "Closing"], docs: ["loan agreement", "title report"], flavor: "deal" };
        default:
          return {
            name: `${deal === "lease review" ? "Lease review" : deal === "lease renewal" ? "Lease renewal" : "Commercial lease"}: ${where}`,
            parties: owner(),
            stages: ["Negotiating", "Signing"],
            docs: ["lease", "estoppel certificate", "work letter"],
            flavor: "deal",
          };
      }
    }
    case "Corporate": {
      const deal = d.weighted([["financing", 4], ["Operating agreement", 2], ["Annual board consents", 2], ["Shareholder agreement", 1], ["acquisition", 1]] as const);
      if (deal === "acquisition") {
        const target = org("related_party");
        return { name: `Acquisition of ${shortName(target.name, "organization")}`, parties: [target], stages: ["Term sheet", "Diligence", "Drafting", "Closing"], docs: ["letter of intent", "asset purchase agreement", "disclosure schedule"], flavor: "deal" };
      }
      if (deal === "financing") {
        const investor: ImpliedParty = { kind: "organization", role: "related_party", name: `${d.pick(PLACES)} Ventures ${d.pick(["LP", "Fund II LP", "Fund III LP"])}` };
        return { name: d.pick(["Series A financing", "Seed round", "Series B financing"]), parties: [investor], stages: ["Term sheet", "Diligence", "Drafting", "Closing"], docs: ["term sheet", "stock purchase agreement", "disclosure schedule"], flavor: "deal" };
      }
      if (deal === "Annual board consents") return { name: deal, parties: [], stages: ["Drafting", "Signing"], docs: ["board consent", "minutes"], flavor: "neutral" };
      return { name: deal, parties: [], stages: SIGNING, docs: [deal.toLowerCase()], flavor: "deal" };
    }
    case "Commercial": {
      if (d.chance(0.4)) {
        const name = d.pick(["Vendor contract review", "Terms of sale update", "Distribution agreement"]);
        const docs = { "Vendor contract review": ["vendor contract"], "Terms of sale update": ["terms of sale"], "Distribution agreement": ["distribution agreement"] }[name]!;
        return { name, parties: [], stages: SIGNING, docs, flavor: "deal" };
      }
      const other = org("related_party");
      const [what, docs] = d.pick([
        ["Master services agreement", ["master services agreement", "statement of work"]],
        ["Supply agreement", ["supply agreement", "pricing schedule"]],
        ["Software license", ["license agreement", "order form"]],
      ] as const);
      return { name: `${what} with ${shortName(other.name, "organization")}`, parties: [other], stages: SIGNING, docs, flavor: "deal" };
    }
    case "Intellectual property": {
      const mark = d.pick(MARKS);
      switch (d.pick(["registration", "opposition", "licensing", "copyright", "trade secrets"])) {
        case "registration":
          return { name: `Trademark registration: ${mark}`, parties: [], stages: ["Clearance search", "Filed", "Office action", "Registered"], docs: ["trademark application", "office action response"], flavor: "neutral" };
        case "opposition":
          return { name: `Trademark opposition: ${mark}`, parties: [org("adverse_party")], stages: ["Filed", "Negotiating"], docs: ["notice of opposition", "discovery responses"], flavor: "dispute" };
        case "copyright":
          return { name: "Copyright registration", parties: [], stages: ["Filed"], docs: ["copyright application"], flavor: "neutral" };
        case "trade secrets":
          return { name: "Trade secret protection", parties: [], stages: ["Drafting"], docs: ["confidentiality policy", "NDA"], flavor: "neutral" };
        default: {
          const licensee = org("related_party");
          return { name: `Patent licensing with ${shortName(licensee.name, "organization")}`, parties: [licensee], stages: ["Drafting", "Negotiating"], docs: ["license agreement"], flavor: "deal" };
        }
      }
    }
    case "Trusts & estates": {
      const last = kind === "person" ? clientName.split(" ").at(-1)! : undefined;
      switch (d.pick(["Estate plan", "Will update", "Probate", "Trust administration", "Power of attorney and health care proxy"])) {
        case "Estate plan": {
          const heirs = d.chance(0.5) ? Array.from({ length: d.int(1, 2) }, () => person("related_party", "Beneficiary", last)) : [];
          return { name: "Estate plan", parties: heirs, stages: ["Drafting", "Signing", "Funding"], docs: ["will", "revocable trust", "health care proxy"], flavor: "estate" };
        }
        case "Will update":
          return { name: "Will update", parties: [], stages: ["Drafting", "Signing"], docs: ["will", "codicil"], flavor: "estate" };
        case "Probate": {
          const decedent = names.person(last);
          return { name: `Probate: Estate of ${decedent.first} ${decedent.last}`, parties: [], stages: ["Petition filed", "Administration", "Distribution"], docs: ["probate petition", "inventory", "final accounting"], flavor: "estate" };
        }
        case "Trust administration":
          return { name: "Trust administration", parties: [], stages: ["Administration", "Distribution"], docs: ["trust accounting", "distribution letter"], flavor: "estate" };
        default:
          return { name: "Power of attorney and health care proxy", parties: [], stages: ["Drafting", "Signing"], docs: ["power of attorney", "health care proxy"], flavor: "estate" };
      }
    }
  }
}

// ───────────────────────────── a matter's place in the pipelines ─────────────────────────────

/** When an intake stage stalls, in days, as the firm's default pipeline has it. A work stage stalls after 30. */
const INTAKE_STALLS = { "New lead": 1, Consultation: 7, Conflicts: 3, Engagement: 7 } as const;
const WORK_STALLS = 30;

/** How a practice area's matters are usually billed. */
const FEES: Record<PracticeArea, readonly (readonly [FeeTerms, number])[]> = {
  Commercial: [["hourly", 55], ["flat_fee", 40], ["retainer", 5]],
  Corporate: [["hourly", 75], ["flat_fee", 20], ["retainer", 5]],
  Employment: [["hourly", 50], ["contingency", 45], ["pro_bono", 5]],
  Family: [["retainer", 50], ["hourly", 45], ["pro_bono", 5]],
  "Intellectual property": [["flat_fee", 60], ["hourly", 40]],
  Litigation: [["hourly", 70], ["contingency", 25], ["pro_bono", 5]],
  "Real estate": [["flat_fee", 55], ["hourly", 45]],
  "Trusts & estates": [["flat_fee", 75], ["hourly", 25]],
};

/** Where a practice area's matters are: a New York firm's courts, agencies and states of incorporation. */
const JURISDICTIONS: Record<PracticeArea, readonly (readonly [string, number])[]> = {
  Commercial: [["New York", 85], ["Delaware", 15]],
  Corporate: [["Delaware", 60], ["New York", 40]],
  Employment: [["New York", 55], ["Federal (S.D.N.Y.)", 15], ["EEOC", 15], ["New Jersey", 15]],
  Family: [["New York", 85], ["New Jersey", 10], ["Connecticut", 5]],
  "Intellectual property": [["United States (USPTO)", 80], ["New York", 20]],
  Litigation: [["New York", 55], ["Federal (S.D.N.Y.)", 25], ["Federal (E.D.N.Y.)", 10], ["New Jersey", 10]],
  "Real estate": [["New York", 80], ["New Jersey", 15], ["Connecticut", 5]],
  "Trusts & estates": [["New York", 85], ["New Jersey", 10], ["Connecticut", 5]],
};

/** FNV-1a: a matter's number to the seed of its own stream. */
function hashOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

type Place = Pick<SyntheticMatter, "intakeStage" | "enteredDaysAgo" | "conflicts" | "engagement" | "feeTerms" | "jurisdiction" | "originating">;

/**
 * Where a matter stands in the firm's pipelines, and what intake has settled about it. Drawn from a
 * stream of its own, seeded by the matter's number, so the rest of the firm comes out as it did.
 * Most matters move on in time; some have sat in their stage too long, for the board to flag.
 */
function pipelinePlace(
  seed: number,
  number: string,
  practice: PracticeArea,
  plan: { status: SyntheticMatter["status"]; openedOn: string; closedOn: string | null },
  lead: AttorneyKey,
  clientOriginating: AttorneyKey,
  today: string,
  lastWorkday: string,
): Place {
  const d = new Dice(mulberry32(hashOf(`${seed}:${number}`)));
  const fee = d.weighted(FEES[practice]);
  const where = d.weighted(JURISDICTIONS[practice]);
  const originating = d.chance(0.75) ? clientOriginating : lead;
  // Entered its stage about `days` ago, on a weekday, and not before the matter came in.
  const entered = (days: number) =>
    dayNumber(today) - dayNumber(maxDay(plan.openedOn, weekdayOnOrBefore(minDay(lastWorkday, addDays(today, -days)))));

  if (plan.status === "closed") {
    const closedOn = plan.closedOn!;
    return { intakeStage: "Closed", enteredDaysAgo: dayNumber(today) - dayNumber(closedOn), conflicts: "cleared", engagement: "signed", feeTerms: fee, jurisdiction: where, originating };
  }
  if (plan.status === "open") {
    const days = d.chance(0.1) ? d.int(WORK_STALLS + 1, WORK_STALLS + 45) : d.int(0, 25);
    return { intakeStage: "Open", enteredDaysAgo: entered(days), conflicts: "cleared", engagement: "signed", feeTerms: fee, jurisdiction: where, originating };
  }
  const stage = d.weighted([["New lead", 3], ["Consultation", 3], ["Conflicts", 2], ["Engagement", 2]] as const);
  const limit = INTAKE_STALLS[stage];
  const days = d.chance(0.4) ? d.int(limit + 1, limit + 10) : d.int(0, limit);
  // A search runs in Conflicts and is cleared before the engagement letter goes out, which settles the fee.
  const conflicts: ConflictsStatus = stage === "Conflicts" ? (d.chance(0.3) ? "cleared" : "in_review") : stage === "Engagement" ? "cleared" : "not_started";
  const engagement: EngagementStatus = stage === "Engagement" && d.chance(0.6) ? "sent" : "not_sent";
  const feeTerms = stage === "Engagement" || d.chance(stage === "Conflicts" ? 0.7 : stage === "Consultation" ? 0.5 : 0.2) ? fee : null;
  const jurisdiction = stage === "New lead" && d.chance(0.6) ? null : where;
  return { intakeStage: stage, enteredDaysAgo: entered(days), conflicts, engagement, feeTerms, jurisdiction, originating };
}

