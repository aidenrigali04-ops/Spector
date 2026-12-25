import type { AgreementStatus } from "@spector/core/agreements";
import type { DocJSON } from "@spector/core/docs";
import type { NamedRead, SentChip } from "@/lib/smart/sent";

/** The sample firm at `/try`. All of it is invented, and all of it lives in the visitor's own tab. */

export interface Member {
  id: string;
  name: string;
  role: string;
}

export interface Client {
  id: string;
  name: string;
  kind: "Company" | "Person";
  status: "Lead" | "Active" | "Past";
  contact: string;
  title: string;
  email: string;
  phone: string;
  address: string;
  attorney: string;
  area: string;
  since: string;
  about: string;
}

export const STAGES = ["Intake", "Open", "In progress", "Waiting", "Closed"] as const;
export type Stage = (typeof STAGES)[number];

export interface Matter {
  id: string;
  number: string;
  name: string;
  client: string;
  area: string;
  stage: Stage;
  lead: string;
  team: string[];
  opened: string;
  /** The other side, and whoever speaks for them. */
  other: { name: string; role: string }[];
  summary: string;
  next: { what: string; on: string } | null;
}

export interface Comment {
  id: string;
  by: string;
  on: string;
  /** The words it is about, as they stand in the document. */
  quote: string;
  text: string;
  done?: boolean;
}

export interface Suggestion {
  id: string;
  /** The colleague who suggests it: Spector writes no edits into a document. */
  by: string;
  find: string;
  replace: string;
  why: string;
}

export interface Doc {
  id: string;
  title: string;
  kind: string;
  client: string | null;
  matter: string | null;
  owner: string;
  updated: string;
  status: "Draft" | "In review" | "Final" | "Received";
  body: DocJSON;
  comments: Comment[];
  suggestions: Suggestion[];
  /** A file as it arrived: read page by page and not edited. */
  pdf?: { name: string; href: string; pages: DocJSON[] };
}

export interface Template {
  id: string;
  name: string;
  area: string;
  source: "Spector" | "Firm";
  about: string;
  body: string;
}

export interface AgreementTemplate {
  id: string;
  name: string;
  category: "Engagement" | "Fees" | "Confidentiality" | "Conflicts" | "Other";
  source: "Spector" | "Firm";
  about: string;
  roles: { key: string; label: string }[];
  body: string;
}

export interface Clause {
  id: string;
  name: string;
  category: string;
  text: string;
}

export interface Signer {
  key: string;
  name: string;
  email: string;
  status: "pending" | "sent" | "viewed" | "signed" | "declined";
  on: string | null;
}

export interface Agreement {
  id: string;
  name: string;
  template: string;
  client: string;
  matter: string | null;
  status: AgreementStatus;
  /** A colleague asked for the lawyer's yes before it goes out. */
  approval: { by: string; note: string } | null;
  value: number | null;
  updated: string;
  terms: Record<string, string>;
  body: string;
  signers: Signer[];
  history: { on: string; what: string }[];
}

export interface Line {
  what: string;
  by: string;
  on: string;
  /** Hours for time; null for an expense or a flat fee. */
  hours: number | null;
  amount: number;
}

export interface Invoice {
  id: string;
  number: string;
  client: string;
  matter: string;
  status: "Draft" | "Sent" | "Paid";
  issued: string | null;
  due: string | null;
  paid: string | null;
  lines: Line[];
}

export interface CalEvent {
  id: string;
  title: string;
  kind: "Meeting" | "Hearing" | "Deadline" | "Consultation";
  day: string;
  /** Minutes from midnight; null is all day. */
  start: number | null;
  end: number | null;
  matter: string | null;
  where: string;
  notes: string;
  /** The people at the firm whose time it takes, by id. Nobody's, for a deadline. */
  who: string[];
  done?: boolean;
}

/** Time worked that no invoice holds yet. */
export interface TimeEntry {
  id: string;
  matter: string;
  by: string;
  on: string;
  hours: number;
  what: string;
}

export interface Meeting {
  id: string;
  title: string;
  on: string;
  minutes: number;
  matter: string | null;
  client: string | null;
  people: string[];
  via: string;
  /** Whose notes these are. */
  by: string;
  /** The template its headings came from, if one did. */
  template?: string;
  notes: { heading: string; text: string }[];
  /** What the writer keeps from everyone else. */
  only?: string;
  /** Tasks made from the notes: `words` are the ones in `notes` each came from, and `who` is always someone at the firm. */
  actions: { id: string; what: string; who: string; due: string | null; words: string; client?: boolean; done: boolean }[];
  /** What each person outside the firm said about transcribing it. */
  consent: Record<string, string>;
}

export interface Message {
  id: string;
  by: string;
  day: string;
  time: string;
  text: string;
  /** A document or agreement the message points to. */
  link?: { kind: "docs" | "agreements" | "invoices" | "matters"; id: string };
}

export interface Channel {
  id: string;
  name: string;
  about: string;
  kind: "channel" | "direct";
  matter: string | null;
  unread: number;
  messages: Message[];
}

/** What was sent, as the question box reads it (lib/smart): the words, and what goes with them. */
export interface Asked {
  question: string;
  /** The case PDF went along. */
  file?: true;
  /** The names in the words, by place. */
  chips?: SentChip[];
  /** The firm's documents read with it. */
  reads?: NamedRead[];
  /** It asks for a text to be written: a message, a letter, notes written up. */
  writes?: true;
  focus?: "research" | "strategy";
  /** A citation check: the id of the document whose citations, or null for ones that were typed. */
  check?: string | null;
}

/** One citation of a brief, and what the check found. */
export interface CiteRow {
  cite: string;
  status: "verified" | "mismatch" | "not_found";
  says: string;
  /** The words the brief quotes from it, and what the opinion says where they differ. */
  wrote?: string;
  opinion?: string;
}

/** What the sample says for itself, where no recorded answer covers a question. */
export interface Note {
  text: string;
  /** The recorded answers nearest to it, by id: what to ask instead. */
  near: readonly string[];
  link: { label: string; href: string } | null;
  /** In a firm of their own this question would get an answer: the trial is offered, and the question goes with it. */
  signUp: boolean;
}

/** What a question was told (answers.ts), kept as it was said: a document changed later changes no answer already given. */
export type Said =
  | { form: "answer"; id: string }
  | { form: "text"; id: string; text: string }
  | { form: "check"; id: string; lead: string; rows: readonly CiteRow[] }
  | ({ form: "note" } & Note);

/** One question in a chat, and what it was told. */
export interface Turn extends Asked {
  id: string;
  said: Said;
  /** Its answer has been written out once: opened again, it is there at once. */
  answered: boolean;
  /** How far it had come when the visitor stopped it (`useWriting`). */
  stopped?: number;
}

export interface Chat {
  id: string;
  title: string;
  turns: Turn[];
}

export interface Demo {
  version: number;
  /** The day the sample was made for: everything in it is dated from here. */
  today: string;
  clients: Client[];
  matters: Matter[];
  docs: Doc[];
  agreements: Agreement[];
  invoices: Invoice[];
  events: CalEvent[];
  time: TimeEntry[];
  meetings: Meeting[];
  channels: Channel[];
  chats: Chat[];
  /** Money each client has in trust. */
  trust: Record<string, number>;
}
