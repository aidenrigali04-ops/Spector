/**
 * Sample data for the shown module screens. All of it is invented: the firm Marrow & Lisle LLP, its
 * people, its clients and matters. Email addresses use the reserved `example` domain and IP addresses
 * the documentation range (203.0.113.0/24). The only real names are well-known public case names,
 * used where a citation is needed.
 */

export const FIRM = "Marrow & Lisle LLP";

export type Person = { name: string; initials: string; role: string };

export const PEOPLE = {
  dana: { name: "Dana Okafor", initials: "DO", role: "Partner" },
  sam: { name: "Sam Reyes", initials: "SR", role: "Associate" },
  priya: { name: "Priya Natarajan", initials: "PN", role: "Paralegal" },
} satisfies Record<string, Person>;

/** A client-side contact, not a firm member. */
export const JPARK: Person = { name: "Jordan Park", initials: "JP", role: "CFO, Acme Corp" };

export const MATTERS = {
  acmeBeta: { client: "Acme Corp", name: "Acme v. Beta Supply" },
  acmeLease: { client: "Acme Corp", name: "Acme lease renewal" },
  harlow: { client: "Harlow Estate", name: "Harlow Estate administration" },
  brightwater: { client: "Brightwater Foods", name: "Brightwater distribution agreement" },
} as const;

// ── Documents ────────────────────────────────────────────────────────────────

export type DocumentRow = { name: string; type: string; version: string; updated: string; who: Person };

export const DOCUMENTS: DocumentRow[] = [
  { name: "Supply agreement (2023)", type: "PDF", version: "v1", updated: "Dec 4", who: PEOPLE.priya },
  { name: "Complaint", type: "Word", version: "v6", updated: "Dec 3", who: PEOPLE.sam },
  { name: "Answer and counterclaims", type: "PDF", version: "v1", updated: "Nov 28", who: PEOPLE.priya },
  { name: "Opposition to motion to dismiss", type: "Word", version: "v3", updated: "Nov 26", who: PEOPLE.dana },
  { name: "Deposition outline: J. Park", type: "Word", version: "v2", updated: "Nov 20", who: PEOPLE.sam },
  { name: "Invoices from Beta Supply, 2025", type: "Spreadsheet", version: "v1", updated: "Nov 14", who: PEOPLE.priya },
];

export const DOCUMENT_SUMMARY = {
  name: "Supply agreement (2023)",
  matter: MATTERS.acmeBeta.name,
  summary:
    "A three-year agreement for Beta Supply to deliver packaging to Acme. Beta must meet monthly volumes and give 60 days' notice before raising prices.",
  facts: [
    { label: "Parties", value: "Acme Corp, Beta Supply Inc." },
    { label: "Signed", value: "March 2, 2023" },
    { label: "Term", value: "3 years, renews yearly" },
    { label: "Governing law", value: "New York" },
    { label: "Notice period", value: "60 days" },
  ],
  pages: 18,
};

// ── Templates ────────────────────────────────────────────────────────────────

export type TemplateStatus = "approved" | "waiting" | "draft";
export type TemplateCard = { name: string; area: string; state: string; reviewed: string; status: TemplateStatus };

export const PRACTICE_AREAS = ["All", "Litigation", "Corporate", "Estates", "Employment", "Real estate"];

export const TEMPLATES: TemplateCard[] = [
  { name: "Engagement letter, hourly", area: "All", state: "New York", reviewed: "Nov 2026", status: "approved" },
  { name: "Flat fee agreement", area: "All", state: "California", reviewed: "Oct 2026", status: "approved" },
  { name: "Mutual NDA", area: "Corporate", state: "New York", reviewed: "Nov 2026", status: "approved" },
  { name: "Demand letter", area: "Litigation", state: "New York", reviewed: "Sep 2026", status: "waiting" },
  { name: "Will intake questionnaire", area: "Estates", state: "California", reviewed: "Aug 2026", status: "approved" },
  { name: "Document request checklist", area: "Litigation", state: "Any state", reviewed: "Nov 2026", status: "draft" },
];

export const OPEN_TEMPLATE = {
  name: "Engagement letter, hourly",
  version: "Version 4, approved by Dana Okafor on Nov 18",
  fields: [
    "client.legal_name",
    "client.address",
    "client.signatory",
    "matter.name",
    "fees.hourly_rate",
    "fees.retainer",
    "lawyer.name",
    "today",
  ],
  clauses: [
    { name: "Scope of the engagement", condition: null },
    { name: "Fees and billing", condition: null },
    { name: "Retainer", condition: "Hourly fees only" },
    { name: "Use of AI tools", condition: null },
    { name: "Arbitration of fee disputes", condition: "California clients only" },
    { name: "Conflicts and waivers", condition: null },
    { name: "Ending the engagement", condition: null },
  ],
};

// ── Agents ───────────────────────────────────────────────────────────────────

export const AGENT_JOBS = [
  {
    name: "Research memo",
    use: "A memo on one question, with every citation checked.",
    needs: "A question and a matter",
  },
  {
    name: "Case chronology",
    use: "A dated timeline built from the matter's documents.",
    needs: "A matter with documents",
  },
  {
    name: "Contract review",
    use: "A contract compared with the firm's playbook, as a redline.",
    needs: "A contract and a playbook",
  },
];

export type StepState = "done" | "waiting" | "next";

export const AGENT_RUN = {
  title: "Research memo: is the limitation-of-liability clause enforceable?",
  matter: MATTERS.acmeBeta.name,
  startedBy: PEOPLE.sam,
  started: "Today, 9:12 AM",
  budget: "18 of 30 minutes used",
  steps: [
    { label: "Planning the memo", detail: "4 questions to answer", state: "done" },
    { label: "Searching case law", detail: "31 cases found, 9 kept", state: "done" },
    { label: "Reading 14 documents", detail: "From Acme v. Beta Supply", state: "done" },
    { label: "Drafting the memo", detail: "6 pages", state: "done" },
    { label: "Checking 22 citations", detail: "20 verified, 2 need review", state: "done" },
    { label: "Saving to the matter", detail: "Memo saved as a draft", state: "done" },
    { label: "Sending the memo to Jordan Park", detail: "Leaves the firm, so it waits for you", state: "waiting" },
    { label: "Filing the sent email to the matter", detail: "After you approve", state: "next" },
  ] satisfies { label: string; detail: string; state: StepState }[],
  approval: {
    action: "Email the memo to Jordan Park at Acme Corp",
    to: "j.park@acme.example",
    attachment: "Limitation of liability memo.docx",
  },
};

// ── Review tables ────────────────────────────────────────────────────────────

export const REVIEW_TABLE = {
  name: "Vendor contracts: termination risk",
  matter: MATTERS.brightwater.name,
  questions: ["Governing law?", "Assignment clause?", "Notice period?", "Termination for convenience?"],
  rows: [
    {
      document: "Brightwater / Coldline Logistics",
      cells: [
        { answer: "New York", source: "p. 14", low: false },
        { answer: "Needs consent", source: "p. 9", low: false },
        { answer: "90 days", source: "p. 11", low: false },
        { answer: "Yes, after year one", source: "p. 11", low: false },
      ],
    },
    {
      document: "Brightwater / Tamsin Packaging",
      cells: [
        { answer: "Delaware", source: "p. 22", low: false },
        { answer: "Free to assign", source: "p. 17", low: false },
        { answer: "30 days", source: "p. 18", low: false },
        { answer: "No", source: "p. 18", low: false },
      ],
    },
    {
      document: "Brightwater / Orchard Row Farms",
      cells: [
        { answer: "California", source: "p. 6", low: false },
        { answer: "Unclear: two clauses conflict", source: "p. 4", low: true },
        { answer: "60 days", source: "p. 5", low: false },
        { answer: "Yes, with a fee", source: "p. 5", low: false },
      ],
    },
    {
      document: "Brightwater / Kestrel Cold Storage",
      cells: [
        { answer: "New York", source: "p. 3", low: false },
        { answer: "Needs consent", source: "p. 3", low: false },
        { answer: "Not stated", source: "p. 2", low: true },
        { answer: "No", source: "p. 4", low: false },
      ],
    },
    {
      document: "Brightwater / Linden Bakery Supply",
      cells: [
        { answer: "New Jersey", source: "p. 12", low: false },
        { answer: "Needs consent", source: "p. 8", low: false },
        { answer: "45 days", source: "p. 9", low: false },
        { answer: "Yes", source: "p. 9", low: false },
      ],
    },
  ],
};

// ── Agreements ───────────────────────────────────────────────────────────────

export type AgreementStatus = "draft" | "sent" | "viewed" | "signed";

export const AGREEMENTS: {
  name: string;
  client: string;
  status: AgreementStatus;
  signers: string;
  sent: string;
  reminder: string;
}[] = [
  { name: "Engagement letter", client: "Harlow Estate", status: "draft", signers: "0 of 2 signed", sent: "Not sent", reminder: "None" },
  { name: "Mutual NDA", client: "Acme Corp", status: "sent", signers: "0 of 1 signed", sent: "Dec 2", reminder: "Dec 7" },
  { name: "Flat fee agreement", client: "Brightwater Foods", status: "viewed", signers: "1 of 2 signed", sent: "Nov 30", reminder: "Dec 8" },
  { name: "Engagement letter", client: "Acme Corp", status: "signed", signers: "2 of 2 signed", sent: "Nov 21", reminder: "None" },
];

export const SIGNING_RECORD = {
  name: "Engagement letter: Acme Corp",
  fingerprint: "SHA-256 4f1c…9a07",
  events: [
    { what: "Sent by Dana Okafor", when: "Nov 21, 10:04 AM", who: "dana@marrowlisle.example", ip: "203.0.113.10" },
    { what: "Opened by Jordan Park", when: "Nov 21, 2:37 PM", who: "j.park@acme.example", ip: "203.0.113.42" },
    { what: "Signed by Jordan Park", when: "Nov 21, 2:41 PM", who: "j.park@acme.example", ip: "203.0.113.42" },
    { what: "Signed by Dana Okafor", when: "Nov 21, 4:02 PM", who: "dana@marrowlisle.example", ip: "203.0.113.10" },
    { what: "Certificate added and filed", when: "Nov 21, 4:02 PM", who: "Acme Corp record", ip: "" },
  ],
};

// ── Invoicing ────────────────────────────────────────────────────────────────

export const TIME_ENTRIES = [
  {
    date: "Dec 4",
    who: PEOPLE.dana,
    matter: MATTERS.acmeBeta.name,
    description: "Revised opposition to motion to dismiss",
    hours: "1.4",
    from: "Edits in Docs",
    approved: false,
  },
  {
    date: "Dec 4",
    who: PEOPLE.sam,
    matter: MATTERS.acmeBeta.name,
    description: "Reviewed research memo and checked flagged citations",
    hours: "0.8",
    from: "Agent job review",
    approved: false,
  },
  {
    date: "Dec 3",
    who: PEOPLE.dana,
    matter: MATTERS.acmeLease.name,
    description: "Call with Jordan Park on renewal terms",
    hours: "0.7",
    from: "Meeting notes",
    approved: true,
  },
  {
    date: "Dec 2",
    who: PEOPLE.priya,
    matter: MATTERS.acmeBeta.name,
    description: "Organized production set and exhibit list",
    hours: "2.1",
    from: "Document activity",
    approved: true,
  },
];

export const INVOICE = {
  number: "INV-0142",
  client: "Acme Corp",
  matter: MATTERS.acmeBeta.name,
  issued: "Dec 1, 2026",
  due: "Dec 31, 2026",
  lines: [
    { item: "Dana Okafor, 6.2 hours at $450", amount: "$2,790.00" },
    { item: "Sam Reyes, 9.5 hours at $300", amount: "$2,850.00" },
    { item: "Priya Natarajan, 4.0 hours at $150", amount: "$600.00" },
    { item: "Court filing fee", amount: "$435.00" },
  ],
  total: "$6,675.00",
};

export type PaymentStatus = "paid" | "sent" | "overdue";

export const PAYMENTS: { number: string; client: string; amount: string; status: PaymentStatus; note: string }[] = [
  { number: "INV-0142", client: "Acme Corp", amount: "$6,675.00", status: "sent", note: "Due Dec 31" },
  { number: "INV-0141", client: "Harlow Estate", amount: "$1,200.00", status: "overdue", note: "45 days late" },
  { number: "INV-0139", client: "Brightwater Foods", amount: "$3,150.00", status: "paid", note: "Paid Nov 19 by card" },
];

// ── Calendar ─────────────────────────────────────────────────────────────────

export type EventKind = "court" | "deadline" | "meeting" | "consultation";

/** December 2026. Day numbers; the month starts on a Tuesday. */
export const CALENDAR_EVENTS: { day: number; time: string; title: string; kind: EventKind; matter: string }[] = [
  { day: 3, time: "11:00 AM", title: "Consultation: Mira Castell", kind: "consultation", matter: "New inquiry" },
  { day: 8, time: "9:30 AM", title: "Hearing on motion to dismiss", kind: "court", matter: MATTERS.acmeBeta.name },
  { day: 11, time: "5:00 PM", title: "Reply brief due", kind: "deadline", matter: MATTERS.acmeBeta.name },
  { day: 15, time: "2:00 PM", title: "Renewal call with Acme", kind: "meeting", matter: MATTERS.acmeLease.name },
  { day: 17, time: "10:00 AM", title: "Deposition of Jordan Park", kind: "court", matter: MATTERS.acmeBeta.name },
  { day: 22, time: "5:00 PM", title: "Estate inventory due", kind: "deadline", matter: MATTERS.harlow.name },
];

export const BOOKING = {
  title: "Consultation with Dana Okafor",
  link: "marrowlisle.spector.example/book/dana",
  length: "30 minutes",
  hours: "Mon to Thu, 9:00 AM to 4:00 PM",
  buffer: "15 minutes between calls",
  slots: ["Tue, Dec 8, 2:00 PM", "Wed, Dec 9, 10:30 AM", "Thu, Dec 10, 3:00 PM"],
};

// ── Email ────────────────────────────────────────────────────────────────────

export const MAILBOX = [
  {
    filed: MATTERS.acmeBeta,
    messages: [
      {
        from: "Jordan Park",
        subject: "Beta Supply's new price list",
        snippet: "Attached is the notice Beta sent on Monday. It says the increase starts January 1…",
        time: "9:41 AM",
        unread: true,
        open: true,
      },
      {
        from: "Court clerk",
        subject: "Hearing moved to December 8",
        snippet: "The hearing on the motion to dismiss is rescheduled to 9:30 AM…",
        time: "Yesterday",
        unread: false,
        open: false,
      },
    ],
  },
  {
    filed: MATTERS.harlow,
    messages: [
      {
        from: "Elena Harlow",
        subject: "Appraisal for the lake house",
        snippet: "The appraiser can come on the 14th. Does that work for the inventory?",
        time: "Dec 4",
        unread: false,
        open: false,
      },
    ],
  },
  {
    filed: MATTERS.brightwater,
    messages: [
      {
        from: "Tomas Reid",
        subject: "Signed copy of the flat fee agreement",
        snippet: "I signed this morning. Our CEO will sign when she is back on Monday.",
        time: "Dec 3",
        unread: false,
        open: false,
      },
    ],
  },
];

export const OPEN_EMAIL = {
  from: "Jordan Park",
  address: "j.park@acme.example",
  to: "Dana Okafor",
  subject: "Beta Supply's new price list",
  time: "Today, 9:41 AM",
  filed: `${MATTERS.acmeBeta.client} · ${MATTERS.acmeBeta.name}`,
  attachment: "Beta price notice.pdf",
  body: [
    "Hi Dana,",
    "Attached is the notice Beta sent on Monday. It says the increase starts January 1, which is less than a month away. Can they do that under our agreement?",
    "Thanks, Jordan",
  ],
  draft: [
    "Hi Jordan,",
    "Thanks for sending this. Section 4.2 of the supply agreement requires 60 days' written notice before a price increase, so an increase on January 1 would need notice by November 2. Their notice is dated November 30.",
    "We'll raise this with Beta's counsel this week. I'll send you a short note on next steps by Friday.",
    "Best, Dana",
  ],
  draftSource: "Supply agreement (2023), section 4.2, p. 7",
};

// ── Messages ─────────────────────────────────────────────────────────────────

export const CHANNEL_GROUPS = [
  { title: "Firm", channels: [{ name: "general", unread: 0 }, { name: "litigation", unread: 2 }] },
  {
    title: "Clients and matters",
    channels: [
      { name: "acme-corp", unread: 0 },
      { name: "acme-v-beta-supply", unread: 3 },
      { name: "harlow-estate", unread: 0 },
      { name: "brightwater-foods", unread: 1 },
    ],
  },
  { title: "Direct messages", channels: [{ name: "Dana Okafor", unread: 0 }, { name: "Priya Natarajan", unread: 0 }] },
];

export const THREAD = {
  channel: "acme-v-beta-supply",
  access: "4 people with access to this matter",
  messages: [
    {
      who: PEOPLE.dana,
      time: "10:02 AM",
      text: "Hearing is now December 8. Sam, can you get the reply outline to me by Wednesday?",
    },
    {
      who: PEOPLE.sam,
      time: "10:15 AM",
      text: "Will do. @Spector what is the standard the court applies to our motion, and what's in the record on notice?",
    },
  ],
  answer: {
    time: "10:15 AM",
    text: "To survive the motion, the complaint must state a claim that is plausible on its face, not merely conceivable. On notice, the supply agreement requires 60 days' written notice before a price increase, and Beta's notice is dated November 30.",
    sources: [
      { kind: "case" as const, label: "Bell Atlantic Corp. v. Twombly, 550 U.S. 544 (2007)" },
      { kind: "case" as const, label: "Ashcroft v. Iqbal, 556 U.S. 662 (2009)" },
      { kind: "document" as const, label: "Supply agreement (2023), section 4.2, p. 7" },
      { kind: "document" as const, label: "Beta price notice.pdf, p. 1" },
    ],
  },
  reply: { who: PEOPLE.priya, time: "10:21 AM", text: "I'll add the price notice to the exhibit list." },
};

// ── Meetings ─────────────────────────────────────────────────────────────────

export const MEETING = {
  title: "Acme lease renewal call",
  matter: `${MATTERS.acmeLease.client} · ${MATTERS.acmeLease.name}`,
  when: "Dec 3, 2:00 PM to 2:42 PM",
  length: "42 minutes",
  people: [PEOPLE.dana, PEOPLE.priya, JPARK],
  consent: "All 3 people agreed at 2:00 PM before recording started.",
  notes: [
    { text: "Landlord offers a 5-year renewal at 4% higher rent, with a 3% yearly increase.", fromTranscript: false },
    { text: "Acme wants a 3-year term with an option to renew for 2 more.", fromTranscript: false },
    { text: "Jordan confirmed Acme will not accept a personal guarantee.", fromTranscript: true },
    { text: "The current lease's renewal notice is due by January 15.", fromTranscript: true },
  ],
  actions: [
    { task: "Send Acme a redline of the renewal terms", owner: PEOPLE.dana, due: "Dec 10" },
    { task: "Pull the current lease's renewal clause", owner: PEOPLE.priya, due: "Dec 7" },
    { task: "Confirm parking terms with the landlord", owner: JPARK, due: "Dec 12" },
  ],
  deadline: { what: "Renewal notice due under the current lease", when: "Jan 15, 2027" },
  timeEntry: { who: PEOPLE.dana, hours: "0.7", description: "Call with Jordan Park on lease renewal terms" },
};
