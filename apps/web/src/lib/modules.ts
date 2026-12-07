import type { Product } from "@/components/brand/logos";

export interface Module {
  slug: string;
  label: string;
  /** The product logo the rail, the palette and the page header show. */
  product: Product;
  /** One line under the page title: what this module is for. */
  blurb: string;
  /** The empty state's single action: start the work in chat, where everything begins. */
  start?: { label: string; prompt: string };
  /** Unread or waiting on you. A dot, not a number: the rail says "look", the page says how much. */
  attention?: boolean;
  /** Other addresses that belong to this module, so the rail still marks it there. */
  alsoAt?: string[];
}

/** The firm's workspace, in the order the rail lists it. Every module is reachable from the chat too. */
export const MODULES: Module[] = [
  {
    slug: "clients",
    label: "Clients",
    product: "clients",
    blurb: "Every client, their matters, and what Spector knows about them.",
    // People (contacts, adverse parties, counsel) is part of Clients, as Contacts is part of HubSpot's CRM.
    alsoAt: ["/people"],
  },
  {
    slug: "matters",
    label: "Matters",
    product: "matters",
    blurb: "Open work by client, with the next deadline on each.",
  },
  {
    slug: "docs",
    label: "Docs",
    product: "docs",
    blurb: "Drafts from chat, client uploads and signed copies, filed by client and matter.",
    start: { label: "Draft a document", prompt: "Draft " },
  },
  {
    slug: "agreements",
    label: "Agreements",
    product: "agreements",
    blurb: "Send for signature and see who has signed. Nothing goes out until you approve it.",
    start: { label: "Prepare an agreement", prompt: "Prepare an agreement for @" },
  },
  {
    slug: "invoices",
    label: "Invoices",
    product: "invoices",
    blurb: "Bill time and expenses by matter, and see what's outstanding.",
    start: { label: "Create an invoice", prompt: "Create an invoice for @" },
  },
  {
    slug: "calendar",
    label: "Calendar",
    product: "calendar",
    blurb: "Deadlines, hearings and client meetings, each tied to its matter.",
    start: { label: "Schedule something", prompt: "Schedule " },
  },
  {
    slug: "meetings",
    label: "Meetings",
    product: "meetings",
    blurb: "Notes and transcripts from client calls, filed to the right matter.",
    start: { label: "Summarize a call", prompt: "Summarize my call with @" },
  },
  {
    slug: "messages",
    label: "Messages",
    product: "messages",
    blurb: "Talk with your team about a client or a matter, next to the work itself.",
  },
];

export const moduleBySlug = (slug: string) => MODULES.find((m) => m.slug === slug);
