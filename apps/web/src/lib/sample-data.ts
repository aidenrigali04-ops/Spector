/**
 * Synthetic data for the UI shell. Hale & Ortiz LLP, its people, its clients and their matters
 * are invented. Nothing here comes from a real firm or client. The two cases cited in the
 * Smith research are real New York Court of Appeals decisions.
 *
 * When the database arrives, these shapes move to `@spector/core` and the data to seed files.
 */

export type RefKind = "client" | "person" | "matter" | "file" | "email" | "template" | "action";

/** Something the lawyer put in context: a chip in the composer, or a mention in a message. */
export interface ContextRef {
  kind: RefKind;
  id: string;
  label: string;
}

export interface Person {
  name: string;
  role: string;
  email?: string;
}

export interface Client {
  id: string;
  name: string;
  /** How the client is said in a chat title or a chip. */
  short: string;
  type: "Company" | "Individual";
  contact: Person;
  since: string;
  /** True when the current user is screened from this client by an ethical wall. */
  walled: boolean;
  consent: { onFile: boolean; since?: string };
  lastActivity: string;
}

export interface Matter {
  id: string;
  title: string;
  clientId: string;
  area: string;
  status: "Intake" | "Drafting" | "Negotiating" | "Active" | "Diligence" | "Signing";
  next?: { label: string; date: string };
  lead: string;
}

export interface FileRef {
  id: string;
  label: string;
  kind: "file" | "email" | "template";
  clientId?: string;
  detail: string;
}

export interface Source {
  n: number;
  title: string;
  kind: string;
  date?: string;
  /** The passage the answer relied on, shown in serif with the relied-on part marked. */
  before?: string;
  passage: string;
  after?: string;
  /** True when `passage` is Spector's summary of the source rather than its words. Never shown as a quote. */
  summary?: boolean;
  /** Present for case law and statutes: the verification result from the citation checker. */
  check?: "verified" | "not_found" | "mismatch" | "unchecked";
}

export interface Step {
  label: string;
  detail?: string;
  seconds: number;
}

export interface Clause {
  id: string;
  heading?: string;
  text: string;
  /** A passage built from a source, marked in blue with its number. */
  source?: number;
  /** A passage the answer flagged, marked in amber. */
  flagged?: boolean;
}

export interface DraftDoc {
  title: string;
  kind: string;
  status: "Draft" | "In review" | "Sent";
  heading: string;
  preamble: string;
  clauses: Clause[];
  signers: Array<Person & { org: string }>;
}

export interface Answer {
  /** The bottom line. `lead` is the one sentence a busy lawyer reads; `rest` adds what they need. */
  lead: string;
  rest?: string;
  /** Why: at most three reasons, each tied to a source. */
  why?: Array<{ text: string; source?: number }>;
  /** What you might be missing: at most one flag, so it is never skimmed past. */
  missing?: { text: string; clauseId?: string };
  /** One next step. A button only when it saves a step; anything leaving the firm needs approval. */
  next?:
    | { kind: "sign"; label: string }
    /** Puts a ready-made request in the composer, for work that ends up leaving the firm (an email, say). */
    | { kind: "prompt"; label: string; prompt: string }
    | { kind: "text"; text: string };
  sourcesRead: number;
  seconds: number;
}

export type Message =
  | { id: string; role: "user"; text: string; refs?: ContextRef[] }
  | { id: string; role: "assistant"; answer: Answer }
  | { id: string; role: "assistant"; offline: true };

export interface Chat {
  id: string;
  title: string;
  /** Shorter title for the rail. */
  railTitle: string;
  clientId?: string;
  matterId?: string;
  messages: Message[];
  doc?: DraftDoc;
  sources: Source[];
  steps: Step[];
  /** Open the preview on this tab when the chat opens: only when there is something to look at. */
  previewOnOpen?: "document";
}

export const FIRM = { id: "hale-ortiz", name: "Hale & Ortiz LLP", initials: "H" };
export const OTHER_WORKSPACES = [{ id: "personal", name: "Personal workspace", initials: "R" }];

export const ME: Person & { initials: string; email: string } = {
  name: "Rachel Lee",
  role: "Partner",
  initials: "RL",
  email: "rachel.lee@haleortiz.example",
};

/** The sample world's clock: Monday, December 7, 2026. Dates in the sample data are relative to it. */
export const SAMPLE_TODAY = new Date(2026, 11, 7);

export const CLIENTS: Client[] = [
  {
    id: "acme",
    name: "Acme Corp",
    short: "Acme",
    type: "Company",
    contact: { name: "Jordan Park", role: "General Counsel", email: "jordan.park@acme.example" },
    since: "2021",
    walled: false,
    consent: { onFile: true, since: "Mar 2026" },
    lastActivity: "Today",
  },
  {
    id: "lopez",
    name: "Maria Lopez",
    short: "Lopez",
    type: "Individual",
    contact: { name: "Maria Lopez", role: "Client", email: "maria.lopez@mail.example" },
    since: "Dec 2026",
    walled: false,
    consent: { onFile: true, since: "Dec 2026" },
    lastActivity: "Yesterday",
  },
  {
    id: "smith",
    name: "Smith Dental Group PLLC",
    short: "Smith Dental",
    type: "Company",
    contact: { name: "Dr. Alan Smith", role: "Managing Partner", email: "alan@smithdental.example" },
    since: "2023",
    walled: false,
    consent: { onFile: true, since: "Jan 2026" },
    lastActivity: "Yesterday",
  },
  {
    id: "orbit",
    name: "Orbit Robotics Inc.",
    short: "Orbit",
    type: "Company",
    contact: { name: "Sana Qureshi", role: "CEO", email: "sana@orbit.example" },
    since: "2025",
    walled: false,
    consent: { onFile: false },
    lastActivity: "Dec 3",
  },
  {
    id: "greer",
    name: "Helen Greer",
    short: "Greer",
    type: "Individual",
    contact: { name: "Helen Greer", role: "Client", email: "hgreer@mail.example" },
    since: "2024",
    walled: false,
    consent: { onFile: true, since: "Jun 2024" },
    lastActivity: "Nov 30",
  },
];

export const MATTERS: Matter[] = [
  {
    id: "acme-nda",
    title: "Vendor NDA",
    clientId: "acme",
    area: "Commercial",
    status: "Drafting",
    next: { label: "Kickoff", date: "Dec 9" },
    lead: "Rachel Lee",
  },
  {
    id: "acme-lease",
    title: "Office lease renewal",
    clientId: "acme",
    area: "Real estate",
    status: "Negotiating",
    next: { label: "Counter due", date: "Dec 15" },
    lead: "Marcus Ortiz",
  },
  {
    id: "lopez-employment",
    title: "Employment claim",
    clientId: "lopez",
    area: "Employment",
    status: "Intake",
    next: { label: "Conflict check", date: "Dec 8" },
    lead: "Rachel Lee",
  },
  {
    id: "smith-jones",
    title: "Smith v. Jones",
    clientId: "smith",
    area: "Litigation",
    status: "Active",
    next: { label: "Opposition due", date: "Dec 11" },
    lead: "Rachel Lee",
  },
  {
    id: "orbit-series-a",
    title: "Series A financing",
    clientId: "orbit",
    area: "Corporate",
    status: "Diligence",
    next: { label: "Data room closes", date: "Dec 10" },
    lead: "Marcus Ortiz",
  },
  {
    id: "greer-estate",
    title: "Estate plan",
    clientId: "greer",
    area: "Trusts & estates",
    status: "Signing",
    next: { label: "Signing", date: "Dec 18" },
    lead: "Priya Shah",
  },
];

export const FILES: FileRef[] = [
  { id: "nda-template", label: "Mutual NDA template v3", kind: "template", detail: "Firm template, commercial" },
  { id: "northwind-thread", label: "Northwind kickoff thread", kind: "email", clientId: "acme", detail: "Email from Jordan Park, Nov 28" },
  { id: "lopez-intake", label: "Lopez intake form", kind: "file", clientId: "lopez", detail: "PDF, received Dec 5" },
  { id: "jones-agreement", label: "Jones employment agreement", kind: "file", clientId: "smith", detail: "PDF, signed 2022" },
  { id: "acme-lease-draft", label: "Acme lease counter, rev 2", kind: "file", clientId: "acme", detail: "DOCX, Dec 2" },
];

export const CHATS: Chat[] = [
  {
    id: "acme-nda",
    title: "Vendor NDA",
    railTitle: "Acme vendor NDA",
    clientId: "acme",
    matterId: "acme-nda",
    previewOnOpen: "document",
    messages: [
      {
        id: "u1",
        role: "user",
        text: "@Acme draft a mutual NDA for their new vendor, two-year term",
        refs: [
          { kind: "client", id: "acme", label: "Acme Corp" },
          { kind: "email", id: "northwind-thread", label: "Northwind kickoff thread" },
          { kind: "template", id: "nda-template", label: "Mutual NDA template v3" },
        ],
      },
      {
        id: "a1",
        role: "assistant",
        answer: {
          lead: "The draft is ready in the preview.",
          rest: "It's a mutual NDA between Acme Corp and Northwind Logistics with a two-year term, built on your firm's NDA template.",
          why: [
            { text: "Parties and signatory from Acme's record", source: 1 },
            { text: "Vendor scope and term from Jordan Park's email of Nov 28", source: 2 },
            { text: "Your mutual NDA template, version 3", source: 3 },
          ],
          missing: {
            text: "There's no governing law on file. I proposed New York, as in Acme's last two NDAs.",
            clauseId: "law",
          },
          next: { kind: "sign", label: "Send for signature" },
          sourcesRead: 3,
          seconds: 6,
        },
      },
    ],
    sources: [
      {
        n: 1,
        title: "Acme Corp",
        kind: "Client record",
        date: "Updated Nov 12",
        before: "Entity: ",
        passage: "Acme Corp, a Delaware corporation. Authorized signatory: Priya Nair, Chief Operating Officer.",
        after: " Billing contact: accounts@acme.example.",
      },
      {
        n: 2,
        title: "Northwind kickoff thread",
        kind: "Email from Jordan Park",
        date: "Nov 28",
        before: "Hi Rachel, ",
        passage:
          "we're bringing on Northwind Logistics for warehousing and last-mile delivery across the Northeast. Can we get a mutual NDA in place before the Dec 9 kickoff? Two years should do it.",
        after: " Thanks, Jordan",
      },
      {
        n: 3,
        title: "Mutual NDA template v3",
        kind: "Firm template",
        date: "Approved Sep 2026",
        passage: "Mutual nondisclosure agreement for evaluating a commercial relationship. Approved by the commercial group.",
        after: " Governing law: [choose]. Term: [choose].",
      },
    ],
    steps: [
      { label: "Read Jordan Park's email of Nov 28", seconds: 1.2 },
      { label: "Opened Acme's client record", seconds: 0.4 },
      { label: "Loaded your mutual NDA template, version 3", seconds: 0.6 },
      { label: "Compared Acme's last two NDAs", detail: "Both chose New York law and a two-year term.", seconds: 1.8 },
      {
        label: "Checked ethical walls and AI-use consent",
        detail: "No wall on this matter. Acme's consent has been on file since March 2026.",
        seconds: 0.3,
      },
      { label: "Drafted 9 clauses", seconds: 1.5 },
      { label: "Flagged 1 gap", detail: "No governing law on file for Acme.", seconds: 0.2 },
    ],
    doc: {
      title: "Mutual NDA, Acme and Northwind",
      kind: "Mutual NDA",
      status: "Draft",
      heading: "Mutual Nondisclosure Agreement",
      preamble:
        'This Mutual Nondisclosure Agreement (the "Agreement") is made as of the Effective Date by and between Acme Corp, a Delaware corporation ("Acme"), and Northwind Logistics LLC ("Northwind").',
      clauses: [
        {
          id: "purpose",
          heading: "Purpose",
          text: 'The parties wish to evaluate a relationship for warehousing and last-mile delivery services in the Northeast region (the "Purpose").',
          source: 2,
        },
        {
          id: "ci",
          heading: "Confidential Information",
          text: '"Confidential Information" means non-public business, technical and financial information that one party (the "Discloser") shares with the other (the "Recipient") for the Purpose, whether or not marked, if a reasonable person would understand it to be confidential.',
        },
        {
          id: "exclusions",
          heading: "Exclusions",
          text: "Confidential Information does not include information that (a) is or becomes public through no fault of the Recipient; (b) the Recipient already knew without restriction; (c) the Recipient receives from a third party without a duty of confidence; or (d) the Recipient develops independently.",
        },
        {
          id: "obligations",
          heading: "Obligations",
          text: "The Recipient will use Confidential Information only for the Purpose, protect it with at least reasonable care, and share it only with its employees and advisers who need to know it and are bound by duties at least as protective as these.",
        },
        {
          id: "compelled",
          heading: "Compelled Disclosure",
          text: "If the law requires the Recipient to disclose Confidential Information, it will give the Discloser prompt notice where lawful, so the Discloser can seek a protective order.",
        },
        {
          id: "term",
          heading: "Term",
          text: "This Agreement remains in effect for two (2) years from the Effective Date. Obligations for trade secrets continue for as long as the information remains a trade secret.",
          source: 2,
        },
        {
          id: "return",
          heading: "Return of Materials",
          text: "On request, the Recipient will return or destroy Confidential Information, except copies kept under a routine backup or a legal hold.",
        },
        {
          id: "law",
          heading: "Governing Law",
          text: "This Agreement is governed by the laws of the State of New York, without regard to its conflict-of-laws rules.",
          flagged: true,
        },
        {
          id: "remedies",
          heading: "Remedies",
          text: "Each party acknowledges that unauthorized disclosure may cause irreparable harm, and that the Discloser may seek injunctive relief in addition to any other remedy.",
        },
      ],
      signers: [
        { name: "Priya Nair", role: "Chief Operating Officer", org: "Acme Corp", email: "priya.nair@acme.example" },
        { name: "Dana Whitfield", role: "VP, Operations", org: "Northwind Logistics LLC", email: "dana@northwind.example" },
      ],
    },
  },
  {
    id: "lopez-intake",
    title: "Intake review",
    railTitle: "Lopez intake",
    clientId: "lopez",
    matterId: "lopez-employment",
    messages: [
      {
        id: "u1",
        role: "user",
        text: "@Maria Lopez summarize her intake form and tell me what's missing",
        refs: [
          { kind: "client", id: "lopez", label: "Maria Lopez" },
          { kind: "file", id: "lopez-intake", label: "Lopez intake form" },
        ],
      },
      {
        id: "a1",
        role: "assistant",
        answer: {
          lead: "Maria Lopez was let go by Brightline Health on Nov 14 after six years, and she believes it was retaliation for reporting unpaid overtime.",
          rest: "She's asking whether she has a claim and what it's worth.",
          why: [
            { text: "She reported unpaid overtime to HR on Oct 2, six weeks before she was let go", source: 1 },
            { text: "Her offer letter says she was employed at will", source: 1 },
          ],
          missing: {
            text: "The form doesn't say whether Brightline offered her a severance agreement. If it did, any release in it may come with a deadline to sign.",
          },
          next: {
            kind: "prompt",
            label: "Draft a follow-up to Maria",
            prompt:
              "Draft a follow-up email to Maria asking whether Brightline offered her a severance agreement, and whether she signed anything when she left.",
          },
          sourcesRead: 1,
          seconds: 4,
        },
      },
    ],
    sources: [
      {
        n: 1,
        title: "Lopez intake form",
        kind: "Client upload, PDF",
        date: "Dec 5",
        before: "Q7. What happened? ",
        passage:
          "I told HR on October 2 that our team wasn't being paid for overtime. On November 14 they told me my position was eliminated. I worked there six years.",
        after: " Q8. Did you sign anything when you left? [left blank]",
      },
    ],
    steps: [
      { label: "Read the Lopez intake form", detail: "12 of 14 questions answered.", seconds: 2.1 },
      { label: "Ran a conflict check on Brightline Health", detail: "No conflicts found.", seconds: 0.9 },
      { label: "Compared against your employment intake checklist", seconds: 0.8 },
    ],
  },
  {
    id: "smith-research",
    title: "Non-compete research",
    railTitle: "Smith v. Jones research",
    clientId: "smith",
    matterId: "smith-jones",
    messages: [
      {
        id: "u1",
        role: "user",
        text: "Will a New York court enforce Dr. Jones's non-compete? Two years, 15 miles from the practice.",
        refs: [
          { kind: "matter", id: "smith-jones", label: "Smith v. Jones" },
          { kind: "file", id: "jones-agreement", label: "Jones employment agreement" },
        ],
      },
      {
        id: "a1",
        role: "assistant",
        answer: {
          lead: "Probably, if two years and 15 miles match where Dr. Jones actually drew patients from.",
          rest: "New York enforces a professional's non-compete when it is reasonable in time and area and protects a legitimate interest, such as patient relationships.",
          why: [
            {
              text: "The test: no broader than needed to protect a legitimate interest, no undue hardship on the employee, and no harm to the public",
              source: 1,
            },
            { text: "The Court of Appeals enforced a five-year, 30-mile covenant against a surgeon", source: 2 },
            { text: "A court can trim an overbroad covenant instead of voiding it, if the employer didn't overreach", source: 1 },
          ],
          missing: {
            text: "New York lawmakers have tried to ban most non-competes, and a 2023 bill was vetoed. Check whether anything newer applies before you advise Smith Dental.",
          },
          next: { kind: "text", text: "Map the patient addresses in the practice's records against the 15-mile radius." },
          sourcesRead: 7,
          seconds: 21,
        },
      },
    ],
    sources: [
      {
        n: 1,
        title: "BDO Seidman v. Hirshberg, 93 N.Y.2d 382 (1999)",
        kind: "Case law, N.Y. Court of Appeals",
        date: "1999",
        passage:
          "A restraint is reasonable only if it: (1) is no greater than is required for the protection of the legitimate interest of the employer, (2) does not impose undue hardship on the employee, and (3) is not injurious to the public.",
        check: "verified",
      },
      {
        n: 2,
        title: "Gelder Medical Group v. Webber, 41 N.Y.2d 680 (1977)",
        kind: "Case law, N.Y. Court of Appeals",
        date: "1977",
        passage: "Enforced a covenant barring a surgeon from practicing within 30 miles of the village for five years after he left the medical group.",
        summary: true,
        check: "verified",
      },
    ],
    steps: [
      { label: "Read the Jones employment agreement", detail: "Section 9: two years, 15 miles.", seconds: 2.4 },
      { label: "Searched New York case law on professional non-competes", seconds: 9.8 },
      { label: "Read 5 decisions and 2 secondary sources", seconds: 6.1 },
      { label: "Checked every citation", detail: "2 of 2 verified against the official reports.", seconds: 2.7 },
    ],
  },
];

/** What needs the lawyer on the home screen. Never more than three. */
/** What's waiting on the lawyer, each shown with the logo of the product it lives in. */
export const NEEDS_YOU = [
  {
    id: "n1",
    product: "agreements",
    title: "Acme's vendor NDA is ready for review",
    meta: "Kickoff with Northwind is Wednesday, Dec 9",
    when: "Today",
    href: "/c/acme-nda",
  },
  {
    id: "n2",
    product: "calendar",
    title: "Opposition due in Smith v. Jones",
    meta: "The research is done. The draft isn't started.",
    when: "Fri, Dec 11",
    href: "/c/smith-research",
  },
  {
    id: "n3",
    product: "clients",
    title: "Maria Lopez's intake has gaps",
    meta: "Ask about a severance agreement before the conflict check",
    when: "Since Dec 5",
    href: "/c/lopez-intake",
  },
] as const;

/** Tasks the composer's slash menu offers. Each sets the mode it needs. */
export const ACTIONS = [
  { id: "draft", label: "Draft a document", hint: "Contracts, letters, memos", mode: "draft" },
  { id: "review", label: "Review a contract", hint: "Clause by clause, against your playbook", mode: "review" },
  { id: "cite", label: "Check citations", hint: "Every cite, against the official reports", mode: "review" },
  { id: "research", label: "Research a question", hint: "Case law and statutes, cited", mode: "research" },
  { id: "summarize", label: "Summarize a file", hint: "The short version, with page references", mode: "ask" },
  { id: "sign", label: "Send for signature", hint: "You approve before anything is sent", mode: "agent" },
  { id: "invoice", label: "Create an invoice", hint: "From time and expenses on a matter", mode: "agent" },
  { id: "email", label: "Email a client", hint: "Drafted for your review", mode: "agent" },
  { id: "schedule", label: "Schedule a meeting", hint: "Finds a time that works", mode: "agent" },
] as const;

export type ModeId = "ask" | "research" | "draft" | "review" | "agent";

export const clientById = (id: string | undefined) => CLIENTS.find((c) => c.id === id);
export const matterById = (id: string | undefined) => MATTERS.find((m) => m.id === id);
export const chatById = (id: string | undefined) => CHATS.find((c) => c.id === id);
export const fileById = (id: string | undefined) => FILES.find((f) => f.id === id);

/** Everything @ can mention, in the order the menu lists it: clients, then matters, then files. */
export function mentionables(): ContextRef[] {
  return [
    ...CLIENTS.map((c) => ({ kind: "client" as const, id: c.id, label: c.name })),
    ...MATTERS.map((m) => ({ kind: "matter" as const, id: m.id, label: m.title })),
    ...FILES.map((f) => ({ kind: f.kind, id: f.id, label: f.label })),
  ];
}

/** The line under a mention in menus and the palette, so two similar names are told apart. */
export function refDetail(ref: ContextRef): string {
  if (ref.kind === "client") {
    const c = clientById(ref.id);
    return c ? `${c.type}, ${c.contact.name}` : "Client";
  }
  if (ref.kind === "matter") {
    const m = matterById(ref.id);
    return m ? `${clientById(m.clientId)?.name ?? ""}, ${m.area}` : "Matter";
  }
  return fileById(ref.id)?.detail ?? "";
}

/** The client a set of refs is about, if any: directly, or through a matter or a client's file. */
export function clientOf(refs: readonly ContextRef[]): Client | undefined {
  for (const r of refs) {
    if (r.kind === "client") return clientById(r.id);
    if (r.kind === "matter") return clientById(matterById(r.id)?.clientId);
  }
  for (const r of refs) {
    const f = fileById(r.id);
    if (f?.clientId) return clientById(f.clientId);
  }
  return undefined;
}
