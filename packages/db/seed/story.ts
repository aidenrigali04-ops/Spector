/**
 * The hand-made part of the seeded firm: Hale & Ortiz LLP's five people, five clients, their six matters, the
 * people in the week's story, their tasks and Rachel Lee's inbox in the week before December 7, 2026. The other
 * 145 clients come from generate.ts. Everyone and everything here is made up: every email address is on a
 * reserved `.example` domain and every phone number is in 555-0100 to 555-0199.
 */
import type { ConflictsStatus, EngagementStatus, FeeTerms, MatterStatus } from "@spector/core";
import type { ClientKind } from "../src/repo/clients";
import type { MemberRole } from "../src/repo/team";
import { HAND_MADE, type ClientStatus, type IntakeStage, type MemberKey, type PartyRole } from "./generate";

export const FIRM = { name: "Hale & Ortiz LLP", timezone: "America/New_York" };
export const DOMAIN = "haleortiz.example";

/** A firm on its first day: one owner, no clients. */
export const SECOND_FIRM = {
  name: "Northgate Law PLLC",
  timezone: "America/Chicago",
  owner: { name: "Avery Chen", title: "Managing partner", email: "avery.chen@northgatelaw.example" },
};

export const PEOPLE = {
  rachel: { name: "Rachel Lee", title: "Partner", role: "owner" },
  marcus: { name: "Marcus Ortiz", title: "Partner", role: "admin" },
  priya: { name: "Priya Shah", title: "Associate", role: "attorney" },
  daniel: { name: "Daniel Kim", title: "Paralegal", role: "paralegal" },
  sofia: { name: "Sofia Alvarez", title: "Billing coordinator", role: "billing" },
} satisfies Record<MemberKey, { name: string; title: string; role: MemberRole }>;
export type PersonKey = keyof typeof PEOPLE;

export const emailOf = (key: PersonKey) => `${PEOPLE[key].name.toLowerCase().replace(" ", ".")}@${DOMAIN}`;

export interface ClientSeed {
  kind: ClientKind;
  name: string;
  email: string;
  phone: string;
  status: ClientStatus;
  responsible: PersonKey;
  originating: PersonKey;
  practice: string;
  domain: string | null;
  industry: string | null;
  address: string | null;
  source: string;
  aiConsent: boolean | null;
  /** The day they became a client. Their client number and the day they first came to the firm are in HAND_MADE. */
  clientSince: string | null;
}

/** Client numbers follow the order the firm took them on: Acme first, Lopez last. */
export const CLIENTS = {
  acme: {
    kind: "organization",
    name: "Acme Corp",
    email: "jordan.park@acme.example",
    phone: "(212) 555-0142",
    status: "client",
    responsible: "rachel",
    originating: "marcus",
    practice: "Commercial",
    domain: "acme.example",
    industry: "Manufacturing",
    address: "1200 Foundry Street, Long Island City, NY 11101",
    source: "Attorney referral",
    aiConsent: true,
    clientSince: "2021-03-15",
  },
  smith: {
    kind: "organization",
    name: "Smith Dental Group PLLC",
    email: "alan@smithdental.example",
    phone: "(718) 555-0123",
    status: "client",
    responsible: "rachel",
    originating: "rachel",
    practice: "Litigation",
    domain: "smithdental.example",
    industry: "Healthcare",
    address: "88 Juniper Street, Brooklyn, NY 11215",
    source: "Client referral",
    aiConsent: null,
    clientSince: "2023-05-08",
  },
  greer: {
    kind: "person",
    name: "Helen Greer",
    email: "hgreer@mail.example",
    phone: "(914) 555-0131",
    status: "client",
    responsible: "priya",
    originating: "rachel",
    practice: "Trusts & estates",
    domain: null,
    industry: null,
    address: "17 Orchard Way, White Plains, NY 10601",
    source: "Client referral",
    aiConsent: true,
    clientSince: "2024-06-12",
  },
  orbit: {
    kind: "organization",
    name: "Orbit Robotics Inc.",
    email: "sana@orbit.example",
    phone: "(415) 555-0167",
    status: "client",
    responsible: "marcus",
    originating: "marcus",
    practice: "Corporate",
    domain: "orbit.example",
    industry: "Technology",
    address: null,
    source: "Event",
    aiConsent: true,
    clientSince: "2025-02-10",
  },
  lopez: {
    kind: "person",
    name: "Maria Lopez",
    email: "maria.lopez@mail.example",
    phone: "(917) 555-0186",
    status: "lead",
    responsible: "rachel",
    originating: "rachel",
    practice: "Employment",
    domain: null,
    industry: null,
    address: null,
    source: "Website",
    aiConsent: null,
    clientSince: null,
  },
} satisfies Record<string, ClientSeed>;
export type ClientKey = keyof typeof CLIENTS;

/** Where the hand-made clients sit in the firm's numbering, from generate.ts. */
export function handMade(key: ClientKey): (typeof HAND_MADE)[number] {
  const found = HAND_MADE.find((h) => h.name === CLIENTS[key].name);
  if (!found) throw new Error(`${CLIENTS[key].name} is missing from HAND_MADE in generate.ts.`);
  return found;
}

export interface MatterSeed {
  client: ClientKey;
  name: string;
  practice: string;
  status: MatterStatus;
  intakeStage: IntakeStage;
  /** Its stage in its practice area's pipeline, once open. */
  workStage: string | null;
  /** Days before the seed's now that it entered the stage it's in. */
  enteredDaysAgo: number;
  conflicts: ConflictsStatus;
  engagement: EngagementStatus;
  feeTerms: FeeTerms | null;
  jurisdiction: string | null;
  lead: PersonKey;
  originating: PersonKey;
  opened: string;
  /** The seed runs its conflict search, so its hits are the search's own. */
  search?: true;
}

/** Matter numbers start with the client's number. */
export const MATTERS = {
  "1001.009": {
    client: "acme",
    name: "Office lease renewal",
    practice: "Real estate",
    status: "open",
    intakeStage: "Open",
    workStage: "Negotiating",
    enteredDaysAgo: 13,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "hourly",
    jurisdiction: "New York",
    lead: "marcus",
    originating: "marcus",
    opened: "2026-10-06",
  },
  "1001.014": {
    client: "acme",
    name: "Vendor NDA",
    practice: "Commercial",
    status: "open",
    intakeStage: "Open",
    workStage: "Drafting",
    enteredDaysAgo: 6,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "flat_fee",
    jurisdiction: "New York",
    lead: "rachel",
    originating: "marcus",
    opened: "2026-11-30",
  },
  "1030.003": {
    client: "smith",
    name: "Smith v. Jones",
    practice: "Litigation",
    status: "open",
    intakeStage: "Open",
    workStage: "Motion practice",
    enteredDaysAgo: 20,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "hourly",
    jurisdiction: "New York",
    lead: "rachel",
    originating: "rachel",
    opened: "2026-08-17",
  },
  "1059.001": {
    client: "greer",
    name: "Estate plan",
    practice: "Trusts & estates",
    status: "open",
    intakeStage: "Open",
    workStage: "Signing",
    enteredDaysAgo: 5,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "flat_fee",
    jurisdiction: "New York",
    lead: "priya",
    originating: "rachel",
    opened: "2026-11-02",
  },
  "1080.002": {
    client: "orbit",
    name: "Series A financing",
    practice: "Corporate",
    status: "open",
    intakeStage: "Open",
    workStage: "Diligence",
    enteredDaysAgo: 25,
    conflicts: "cleared",
    engagement: "signed",
    feeTerms: "hourly",
    jurisdiction: "Delaware",
    lead: "marcus",
    originating: "marcus",
    opened: "2026-10-20",
  },
  "1150.001": {
    client: "lopez",
    name: "Employment claim",
    practice: "Employment",
    status: "intake",
    // In Conflicts since the day she came in, with the search's one name to look at: her employer.
    intakeStage: "Conflicts",
    workStage: null,
    enteredDaysAgo: 1,
    conflicts: "in_review",
    engagement: "not_sent",
    feeTerms: "contingency",
    jurisdiction: "New York",
    lead: "rachel",
    originating: "rachel",
    opened: "2026-12-05",
    search: true,
  },
} satisfies Record<string, MatterSeed>;
export type MatterNumber = keyof typeof MATTERS;

export interface PersonSeed {
  first: string;
  last: string;
  title: string | null;
  company?: string;
  email: string | null;
  phone?: string;
  client?: ClientKey;
  roles?: ("billing_contact" | "decision_maker" | "primary_contact")[];
  /** A matter they're a party to, and how. */
  party?: { matter: MatterNumber; role: PartyRole };
}

/** The people in the week's story: client contacts, and who's on the other side. */
export const STORY_PEOPLE: PersonSeed[] = [
  { first: "Jordan", last: "Park", title: "General counsel", email: "jordan.park@acme.example", phone: "(212) 555-0144", client: "acme", roles: ["primary_contact", "billing_contact"] },
  { first: "Sam", last: "Ito", title: "Facilities manager", email: "sam.ito@acme.example", client: "acme", roles: [] },
  { first: "Alan", last: "Smith", title: "Managing dentist", email: "alan@smithdental.example", client: "smith", roles: ["primary_contact", "decision_maker"] },
  { first: "Sana", last: "Qureshi", title: "Chief operating officer", email: "sana@orbit.example", client: "orbit", roles: ["primary_contact", "decision_maker"] },
  { first: "Kara", last: "Whitman", title: "Partner", company: "Whitman Law PLLC", email: "kwhitman@whitmanlaw.example", party: { matter: "1030.003", role: "opposing_counsel" } },
  { first: "Evan", last: "Brooks", title: "Partner", company: "Brooks Mercer LLP", email: "ebrooks@brooksmercer.example", party: { matter: "1001.009", role: "opposing_counsel" } },
  { first: "Robert", last: "Jones", title: "Dentist", email: null, party: { matter: "1030.003", role: "adverse_party" } },
];

/** Companies on the other side of the week's deals. */
export const STORY_ORGANIZATIONS: { name: string; matter: MatterNumber; role: PartyRole }[] = [
  { name: "Northwind Logistics", matter: "1001.014", role: "related_party" },
  { name: "400 Harbor Street Owner LLC", matter: "1001.009", role: "related_party" },
  // Maria Lopez's employer. The firm once represented Oakhurst Logistics LLC: the conflict search finds it.
  { name: "Oakhurst Fulfillment LLC", matter: "1150.001", role: "adverse_party" },
];

/** What's on the firm's plate in the week's story. The NDA draft was promised for Friday. */
export const STORY_TASKS: { client: ClientKey; matter: MatterNumber; title: string; assignee: PersonKey; due: string; created: string }[] = [
  { client: "acme", matter: "1001.014", title: "Send Jordan the Northwind NDA draft", assignee: "rachel", due: "2026-12-04 17:00", created: "2026-11-30 08:45" },
  { client: "acme", matter: "1001.009", title: "Review the HVAC clause in the landlord's counter", assignee: "rachel", due: "2026-12-09 17:00", created: "2026-12-02 17:35" },
  { client: "smith", matter: "1030.003", title: "Get Dr. Smith's signed declaration", assignee: "daniel", due: "2026-12-08 17:00", created: "2026-12-04 15:25" },
  { client: "orbit", matter: "1080.002", title: "Confirm the two missing contracts are in the data room", assignee: "marcus", due: "2026-12-09 12:00", created: "2026-12-04 10:30" },
  { client: "greer", matter: "1059.001", title: "Prepare the signing binder for December 18", assignee: "priya", due: "2026-12-16 17:00", created: "2026-12-01 16:10" },
  { client: "lopez", matter: "1150.001", title: "Run the conflict check", assignee: "daniel", due: "2026-12-07 12:00", created: "2026-12-05 20:00" },
  { client: "lopez", matter: "1150.001", title: "Call Maria Lopez about her timeline", assignee: "rachel", due: "2026-12-08 17:00", created: "2026-12-05 20:05" },
];

/** The note at the top of Acme's timeline. */
export const ACME_PIN = {
  at: "2026-11-20 13:30",
  body: "Jordan prefers email. Invoices go to accounts@acme.example, with the matter number in the subject line.",
};

export interface MessageSeed {
  /** A colleague's key, or an outside sender. Rachel's own messages are the outbound ones. */
  from: PersonKey | { name: string; address: string };
  to: string[];
  cc?: string[];
  /** New York time. Every date here falls in standard time (UTC-5). */
  at: string;
  body: string;
}

export interface ThreadSeed {
  subject: string;
  /** Filed to a matter (and so its client), to a client only, or not filed yet. */
  filed: { matter: MatterNumber } | { client: ClientKey } | null;
  messages: MessageSeed[];
}

export const RACHEL = emailOf("rachel");

/** Rachel Lee's inbox in the week before December 7, 2026: mostly filed, two waiting to be. */
export const THREADS: ThreadSeed[] = [
  {
    subject: "Northwind kickoff: NDA first",
    filed: { matter: "1001.014" },
    messages: [
      {
        from: { name: "Jordan Park", address: "jordan.park@acme.example" },
        to: [RACHEL],
        at: "2026-11-28 09:14",
        body: "Hi Rachel,\n\nWe're bringing on Northwind Logistics for warehousing and last-mile delivery across the Northeast. Can we get a mutual NDA in place before the Dec 9 kickoff? Two years should do it.\n\nDana Whitfield, their VP of Operations, will sign for them.\n\nThanks,\nJordan",
      },
      {
        from: "rachel",
        to: ["jordan.park@acme.example"],
        at: "2026-11-30 08:41",
        body: "Hi Jordan,\n\nHappy to. You'll have a draft by Friday.\n\nBest,\nRachel",
      },
    ],
  },
  {
    subject: "Intake form and timeline",
    filed: { matter: "1150.001" },
    messages: [
      {
        from: { name: "Maria Lopez", address: "maria.lopez@mail.example" },
        to: [RACHEL],
        at: "2026-12-05 19:22",
        body: "Hi Ms. Lee,\n\nAttached is the intake form. I also wrote out a timeline, starting with when I raised the overtime problem with my manager in August.\n\nI can talk any day next week after 3.\n\nThank you,\nMaria Lopez",
      },
    ],
  },
  {
    subject: "400 Harbor Street lease: landlord's counter",
    filed: { matter: "1001.009" },
    messages: [
      {
        from: { name: "Evan Brooks", address: "ebrooks@brooksmercer.example" },
        to: [emailOf("marcus")],
        cc: [RACHEL],
        at: "2026-12-02 16:05",
        body: "Marcus,\n\nAttached is the landlord's counter, rev 2. They accept the five-year term but are holding at 3.5% annual escalations, and they want the tenant to carry HVAC replacement.\n\nHappy to get on a call this week.\n\nEvan",
      },
      {
        from: "marcus",
        to: [RACHEL],
        at: "2026-12-02 17:30",
        body: "Rachel, could you look at the HVAC clause before I respond? Our counter is due the 15th.\n\nMarcus",
      },
    ],
  },
  {
    subject: "Smith v. Jones",
    filed: null,
    messages: [
      {
        from: { name: "Kara Whitman", address: "kwhitman@whitmanlaw.example" },
        to: [RACHEL],
        at: "2026-12-03 11:48",
        body: "Rachel,\n\nFollowing up on our call. Dr. Jones won't agree to stay outside the 15-mile radius while the motion is pending. If your client still means to seek a preliminary injunction, send me your proposed briefing schedule.\n\nKara Whitman",
      },
    ],
  },
  {
    subject: "Data room: two contracts missing",
    filed: { matter: "1080.002" },
    messages: [
      {
        from: { name: "Sana Qureshi", address: "sana@orbit.example" },
        to: [emailOf("marcus")],
        cc: [RACHEL],
        at: "2026-12-04 10:15",
        body: "Marcus, Rachel,\n\nThe lead investor's counsel noticed that the supply agreement with our motor vendor and the 2024 office sublease aren't in the data room. I'll upload both today. Does anything else need to go in before it closes on the 10th?\n\nSana",
      },
    ],
  },
  {
    subject: "Exhibits for the Jones opposition",
    filed: { matter: "1030.003" },
    messages: [
      {
        from: "daniel",
        to: [RACHEL],
        at: "2026-12-04 15:20",
        body: "Rachel,\n\nExhibits A through F are in the matter folder. Exhibit D, the 2022 employment agreement, is the signed copy from the client. I'm still waiting on Dr. Smith's declaration; his office says they'll have it signed by Tuesday.\n\nDaniel",
      },
    ],
  },
  {
    subject: "New inquiry: security deposit dispute",
    filed: null,
    messages: [
      {
        from: { name: "Tom Becker", address: "tbecker@mail.example" },
        to: [RACHEL],
        at: "2026-12-04 21:40",
        body: "Hello,\n\nHelen Greer suggested I contact you. My landlord is keeping my $18,000 security deposit after I moved my bakery out in October. Do you take cases like this? I'm free by phone most mornings.\n\nTom Becker",
      },
    ],
  },
  {
    subject: "Signing on the 18th",
    filed: { matter: "1059.001" },
    messages: [
      {
        from: { name: "Helen Greer", address: "hgreer@mail.example" },
        to: [emailOf("priya")],
        cc: [RACHEL],
        at: "2026-12-01 14:30",
        body: "Hi Priya,\n\nThe 18th at 10 works for me. My daughter will drive me in. Should I bring the deed to the house, or just the account statements?\n\nHelen",
      },
      {
        from: "priya",
        to: ["hgreer@mail.example"],
        cc: [RACHEL],
        at: "2026-12-01 16:02",
        body: "Hi Helen,\n\nJust the statements and a photo ID. We already have a copy of the deed. See you on the 18th.\n\nPriya",
      },
    ],
  },
  {
    subject: "Where to send Acme invoices",
    filed: { client: "acme" },
    messages: [
      {
        from: { name: "Acme Accounts Payable", address: "accounts@acme.example" },
        to: [RACHEL],
        cc: [emailOf("sofia")],
        at: "2026-11-20 13:10",
        body: "Hello,\n\nFrom now on, please send invoices for every Acme matter to accounts@acme.example, with the matter number in the subject line.\n\nThank you,\nAcme Accounts Payable",
      },
    ],
  },
];
