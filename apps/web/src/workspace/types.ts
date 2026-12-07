/**
 * The shared core's records. Every module reads and writes these and nothing else, so walls,
 * logging and links between modules work the same everywhere (plan: "The shared core").
 *
 * Dates are local wall-clock strings: "2026-12-09" for days, "2026-12-09T10:00" for times.
 * Every record a firm owns belongs to the firm; every record about a matter carries its matterId.
 */

export type ID = string;

/* ------------------------------------------------------------ Firm and people */

export type FirmRole = "Owner" | "Admin" | "Attorney" | "Paralegal" | "Staff" | "Billing";

/** Someone at the firm. */
export interface User {
  id: ID;
  name: string;
  initials: string;
  title: string;
  role: FirmRole;
  email: string;
  /** Hourly rate in dollars, for time entries. */
  rate: number;
}

/** Someone outside the firm, in the directory: a client contact, an adverse party, a referral source. */
export interface Person {
  id: ID;
  name: string;
  title?: string;
  orgId?: ID;
  email?: string;
  phone?: string;
  /** Roles across the firm's work, for the directory and conflict checks. */
  tags: Array<"Client contact" | "Signatory" | "Adverse party" | "Opposing counsel" | "Counterparty" | "Referral source" | "Beneficiary" | "Prospect">;
}

export interface Organization {
  id: ID;
  name: string;
  kind: "Company" | "Law firm" | "Court" | "Agency";
  domain?: string;
  /** Parent company, for corporate-family conflict checks. */
  parentId?: ID;
  city?: string;
}

/* --------------------------------------------------------- Clients and matters */

export type Lifecycle = "Prospect" | "Client" | "Former client";

export interface Client {
  id: ID;
  name: string;
  /** How the client is said in a chat title or a chip. */
  short: string;
  type: "Company" | "Individual";
  /** The organization or person this client is in the directory. */
  orgId?: ID;
  personId?: ID;
  primaryContactId: ID;
  /** The responsible attorney. */
  ownerId: ID;
  lifecycle: Lifecycle;
  since: string;
  source: string;
  referredById?: ID;
  industry?: string;
  address?: string;
  phone?: string;
  feeModel: "Hourly" | "Flat fee" | "Contingency" | "Mixed";
  consent: { ai: boolean; aiSince?: string; recording: boolean; esign: boolean };
  conflicts: "Clear" | "Pending" | "Waived";
  portal: "Active" | "Invited" | "Not invited";
}

export type MatterAccess = "Open to the firm" | "Team only" | "Walled";

export type PipelineId = "transactional" | "litigation";

export interface MatterTeamMember {
  userId: ID;
  role: "Lead" | "Member" | "Viewer";
}

export interface Matter {
  id: ID;
  number: string;
  title: string;
  clientId: ID;
  area: string;
  pipeline: PipelineId;
  stage: string;
  status: "Intake" | "Open" | "Closed";
  opened: string;
  closed?: string;
  jurisdiction: string;
  court?: string;
  index?: string;
  billing: { type: "Hourly" | "Flat fee" | "Contingency"; amount?: number; note?: string };
  team: MatterTeamMember[];
  access: MatterAccess;
  /** People screened out completely. A wall beats every share. */
  walledUserIds: ID[];
  parties: Array<{ personId?: ID; orgId?: ID; role: "Adverse party" | "Opposing counsel" | "Counterparty" | "Co-counsel" | "Beneficiary" | "Investor" }>;
  legalHold?: boolean;
  description: string;
  /** Estimated value, shown on the board like a deal amount. */
  value?: number;
}

export type LeadStage =
  | "New lead"
  | "Qualified"
  | "Conflict check"
  | "Engagement sent"
  | "Signed"
  | "Retainer paid"
  | "Matter open"
  | "Declined";

export interface ConflictHit {
  name: string;
  /** Who it matched in the firm's records, and why. */
  match: string;
  reason: string;
  severity: "Direct" | "Possible" | "Cleared";
}

export interface Lead {
  id: ID;
  name: string;
  personId?: ID;
  orgId?: ID;
  clientId?: ID;
  matterId?: ID;
  matterType: string;
  area: string;
  stage: LeadStage;
  /** When the lead entered its current stage, to show days in stage. */
  stageSince: string;
  created: string;
  source: string;
  ownerId: ID;
  next: string;
  adverse?: string;
  conflict?: { status: "Not run" | "No matches" | "Hits to review" | "Cleared" | "Conflict"; hits: ConflictHit[] };
  declineReason?: string;
  value?: number;
}

/* ---------------------------------------------------------------- Documents */

export interface DocComment {
  id: ID;
  /** The block it hangs off, and the words it was left on. */
  blockId: string;
  quote: string;
  authorId: ID;
  at: string;
  text: string;
  replies: Array<{ id: ID; authorId: ID; at: string; text: string }>;
  resolved?: boolean;
}

export interface DocVersion {
  id: ID;
  at: string;
  authorId: ID | "specter";
  name?: string;
  html: string;
}

export interface Doc {
  id: ID;
  title: string;
  kind: "Contract" | "Letter" | "Memo" | "Brief" | "Form" | "Schedule" | "Will" | "Agreement";
  format: "doc" | "pdf" | "docx";
  clientId?: ID;
  matterId?: ID;
  ownerId: ID;
  created: string;
  updated: string;
  updatedById: ID | "specter";
  status: "Draft" | "In review" | "Final" | "Signed" | "Received";
  origin: "Drafted in chat" | "From template" | "Client upload" | "Imported Word file" | "Written in Docs";
  templateId?: ID;
  /** Editable body: HTML of block elements, each with a data-block id. PDFs keep their text here too. */
  html: string;
  comments: DocComment[];
  versions: DocVersion[];
  starred?: boolean;
  pages?: number;
  /** Chat the draft came from, if any. */
  chatId?: ID;
}

export interface Template {
  id: ID;
  name: string;
  kind: "Engagement letter" | "Contract" | "Letter" | "Intake form" | "Checklist" | "Invoice";
  area: string;
  state?: string;
  fields: string[];
  approvedById?: ID;
  reviewed: string;
  uses: number;
  source: "Firm" | "Specter";
  description: string;
}

/* --------------------------------------------------------------- Agreements */

export type EnvelopeStatus = "Draft" | "Needs approval" | "Sent" | "Viewed" | "Signed" | "Declined" | "Expired";

export interface Recipient {
  id: ID;
  name: string;
  email: string;
  personId?: ID;
  userId?: ID;
  org?: string;
  role: "Signer" | "Approver" | "CC";
  order: number;
  status: "Waiting" | "Sent" | "Viewed" | "Signed" | "Declined";
  at?: string;
}

export interface EnvelopeEvent {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

export interface Envelope {
  id: ID;
  name: string;
  docId?: ID;
  templateId?: ID;
  clientId?: ID;
  matterId?: ID;
  leadId?: ID;
  ownerId: ID;
  preparedById?: ID;
  status: EnvelopeStatus;
  recipients: Recipient[];
  signingOrder: boolean;
  subject: string;
  message: string;
  created: string;
  updated: string;
  sentAt?: string;
  completedAt?: string;
  expires?: string;
  reminderDays?: number;
  payment?: { amount: number; label: string; account: "Trust" | "Operating"; status: "Requested" | "Paid" };
  value?: number;
  /** Set when federal e-signature law excludes this kind of document. */
  excluded?: string;
  events: EnvelopeEvent[];
  chatId?: ID;
}

/* ------------------------------------------------------------------ Billing */

export interface TimeEntry {
  id: ID;
  matterId: ID;
  userId: ID;
  date: string;
  hours: number;
  description: string;
  rate: number;
  status: "Suggested" | "Draft" | "Approved" | "Billed";
  /** Where a suggestion came from. The AI's own work is never billed as hours. */
  source: "Timer" | "Manual" | "Meeting" | "Docs" | "Chat" | "Email";
  sourceRef?: { kind: RecordKind; id: ID };
  invoiceId?: ID;
}

export interface Expense {
  id: ID;
  matterId: ID;
  date: string;
  description: string;
  amount: number;
  status: "Unbilled" | "Billed";
  invoiceId?: ID;
}

export type InvoiceStatus = "Draft" | "Needs approval" | "Sent" | "Viewed" | "Overdue" | "Paid" | "Void";

export interface InvoiceLine {
  id: ID;
  kind: "Time" | "Flat fee" | "Expense" | "Retainer";
  date?: string;
  description: string;
  qty: number;
  rate: number;
  userId?: ID;
  entryId?: ID;
}

export interface Invoice {
  id: ID;
  number: string;
  clientId: ID;
  matterId?: ID;
  status: InvoiceStatus;
  issued?: string;
  due?: string;
  periodLabel: string;
  lines: InvoiceLine[];
  /** Retainer requests are paid into trust; earned fees into operating. */
  account: "Operating" | "Trust";
  remindersSent: number;
  lastReminder?: string;
  viewedAt?: string;
  memo?: string;
  created: string;
}

export interface Payment {
  id: ID;
  invoiceId?: ID;
  envelopeId?: ID;
  clientId: ID;
  amount: number;
  method: "Card" | "Bank transfer";
  account: "Operating" | "Trust";
  at: string;
  status: "Cleared" | "Pending";
  ref: string;
}

/* ----------------------------------------------------------------- Calendar */

export interface CalendarDef {
  id: ID;
  name: string;
  kind: "Mine" | "Deadlines" | "Consultations" | "Team";
  ownerId?: ID;
  /** A token from the calendar palette in globals.css. */
  color: "cal-blue" | "cal-teal" | "cal-ink" | "cal-slate";
}

export interface CalEvent {
  id: ID;
  calendarId: ID;
  title: string;
  start: string;
  end: string;
  allDay?: boolean;
  kind: "Meeting" | "Call" | "Consultation" | "Hearing" | "Deadline" | "Focus" | "Internal";
  clientId?: ID;
  matterId?: ID;
  location?: string;
  video?: boolean;
  attendeeUserIds: ID[];
  attendeePersonIds: ID[];
  description?: string;
  /** Court dates and matter deadlines come from the matter and can't be deleted from the calendar. */
  fromMatter?: boolean;
  meetingId?: ID;
  /** Waiting for the lawyer's approval before invitations go out. */
  pending?: boolean;
  bookedVia?: ID;
}

export interface BookingLink {
  id: ID;
  name: string;
  minutes: number;
  ownerId: ID;
  bufferMinutes: number;
  hours: string;
  slug: string;
  bookings: number;
}

/* ----------------------------------------------------------------- Meetings */

export interface TranscriptLine {
  at: string;
  speaker: string;
  text: string;
}

export interface ActionItem {
  id: ID;
  text: string;
  owner: string;
  due?: string;
  done: boolean;
  /** Filed as a task, a calendar deadline, or neither yet. */
  filed?: "Task" | "Deadline";
}

export interface Meeting {
  id: ID;
  title: string;
  start: string;
  end: string;
  eventId?: ID;
  clientId?: ID;
  matterId?: ID;
  attendeeUserIds: ID[];
  attendeePersonIds: ID[];
  /** Every participant's recording consent, asked before recording starts. */
  consent: Array<{ name: string; given: boolean }>;
  recorded: boolean;
  myNotes: string;
  enhanced?: Array<{ heading: string; points: Array<{ text: string; mine?: boolean }> }>;
  transcript: TranscriptLine[];
  actionItems: ActionItem[];
  timeSuggestion?: { hours: number; description: string; entryId?: ID };
  folder?: string;
}

/* ------------------------------------------------------------------ Messages */

export interface Channel {
  id: ID;
  name: string;
  kind: "Firm" | "Practice" | "Client" | "Matter" | "DM";
  clientId?: ID;
  matterId?: ID;
  memberIds: ID[];
  topic?: string;
  /** Only people with access to the client or matter can see it. */
  restricted?: boolean;
  followed?: boolean;
}

export interface TeamMessage {
  id: ID;
  channelId: ID;
  /** A user id, or "specter" for @Specter's replies. */
  authorId: ID;
  at: string;
  text: string;
  parentId?: ID;
  reactions: Array<{ emoji: string; userIds: ID[] }>;
  edited?: boolean;
  /** Sources behind an @Specter reply. */
  sources?: string[];
}

/* ------------------------------------------------------------------ Activity */

export interface Activity {
  id: ID;
  clientId: ID;
  matterId?: ID;
  kind: "Email" | "Call" | "Meeting" | "Note" | "Signature" | "Payment" | "Upload" | "Document" | "Task" | "Invoice";
  at: string;
  actor: string;
  title: string;
  body?: string;
  ref?: { kind: RecordKind; id: ID };
  direction?: "In" | "Out";
}

export interface MailThread {
  id: ID;
  subject: string;
  clientId?: ID;
  matterId?: ID;
  messages: Array<{ from: string; to: string; at: string; body: string }>;
}

export interface Task {
  id: ID;
  title: string;
  matterId?: ID;
  clientId?: ID;
  assigneeId: ID;
  due?: string;
  done: boolean;
  source?: string;
}

export interface DocRequest {
  id: ID;
  clientId: ID;
  matterId?: ID;
  item: string;
  status: "Requested" | "Uploaded";
  requested: string;
  fileName?: string;
  uploaded?: string;
}

export interface AuditEvent {
  id: ID;
  at: string;
  actorId: ID | "specter";
  action: string;
  target?: { kind: RecordKind; id: ID; label: string };
}

/* ------------------------------------------------------------- The workspace */

export interface Workspace {
  version: number;
  firm: { id: ID; name: string; initials: string };
  meId: ID;
  users: User[];
  people: Person[];
  orgs: Organization[];
  clients: Client[];
  matters: Matter[];
  leads: Lead[];
  docs: Doc[];
  templates: Template[];
  envelopes: Envelope[];
  timeEntries: TimeEntry[];
  expenses: Expense[];
  invoices: Invoice[];
  payments: Payment[];
  calendars: CalendarDef[];
  events: CalEvent[];
  bookingLinks: BookingLink[];
  meetings: Meeting[];
  channels: Channel[];
  messages: TeamMessage[];
  activities: Activity[];
  mail: MailThread[];
  tasks: Task[];
  requests: DocRequest[];
  audit: AuditEvent[];
}

/** Every kind of record a chip, an @ mention or the preview can point at. */
export type RecordKind =
  | "client"
  | "matter"
  | "person"
  | "org"
  | "user"
  | "lead"
  | "document"
  | "template"
  | "agreement"
  | "invoice"
  | "event"
  | "meeting"
  | "channel"
  | "email"
  | "chat";
