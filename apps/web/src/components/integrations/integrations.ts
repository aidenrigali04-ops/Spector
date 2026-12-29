/**
 * The tools Spector will connect to, as the Integrations overlay lists them. Each card says "Coming soon", and each is
 * described by what it will do. A tool turned on in lib/integrations/settings (HubSpot) can be connected on its page.
 * To add a tool: one entry here, and its drawing in logos.tsx (else its initials show).
 */

export const INTEGRATION_CATEGORIES = [
  { id: "email", label: "Email" },
  { id: "calendar", label: "Calendar & meetings" },
  { id: "files", label: "Files & docs" },
  { id: "crm", label: "CRM & practice" },
  { id: "billing", label: "Billing" },
  { id: "messaging", label: "Messaging" },
] as const;

export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number]["id"];

export interface Integration {
  id: string;
  name: string;
  category: IntegrationCategory;
  /** What kind of tool it is, e.g. "CRM". */
  type: string;
  /** Its website, without the https://. */
  site: string;
  /** One line on its card. */
  summary: string;
  /** What Spector will be allowed to do with it. */
  access: string;
  syncs: string;
  usedFor: string;
  about: string;
  initials: string;
  /** Spector has the code to connect it. Whether it's turned on here is the server's to say. */
  built?: true;
  /** What a member does with it once it's connected: the page for it. */
  next?: { label: string; href: string };
}

export const COMING_SOON = "Coming soon";

export const INTEGRATIONS: readonly Integration[] = [
  {
    id: "gmail",
    name: "Gmail",
    category: "email",
    type: "Email",
    site: "gmail.com",
    summary: "Threads and attachments in every chat, with replies drafted for you.",
    access: "Read, and drafts you approve",
    syncs: "Threads, labels, attachments",
    usedFor: "Debriefs, follow-ups, review",
    about:
      "You'll be able to ask about any thread with a client, attach what they sent without downloading it, and have Spector draft the reply. Nothing will be sent until you approve it.",
    initials: "Gm",
  },
  {
    id: "outlook",
    name: "Microsoft Outlook",
    category: "email",
    type: "Email and calendar",
    site: "outlook.com",
    summary: "Mail, meetings and attachments beside every client.",
    access: "Read, and drafts you approve",
    syncs: "Mail, events, attachments",
    usedFor: "Debriefs, deadlines, follow-ups",
    about:
      "Spector will read the mail and meetings tied to each client, so a debrief knows what was said and a deadline lands on the right day.",
    initials: "Ou",
  },
  {
    id: "sheets",
    name: "Google Sheets",
    category: "files",
    type: "Spreadsheets",
    site: "sheets.google.com",
    summary: "Trackers and tables, read straight into answers.",
    access: "Read-only",
    syncs: "Sheets you choose",
    usedFor: "Matter trackers, fee tables",
    about:
      "You'll be able to point Spector at a matter tracker or a fee table and ask about it in plain words. It will read only the sheets you pick.",
    initials: "Sh",
  },
  {
    id: "hubspot",
    name: "HubSpot",
    category: "crm",
    type: "CRM",
    site: "hubspot.com",
    summary: "Your companies and contacts, brought into Clients.",
    access: "Read-only",
    syncs: "Companies, contacts",
    usedFor: "Clients",
    about:
      "Bring your HubSpot companies and contacts into Clients, and choose which details come with them. Spector only reads HubSpot. It never changes anything there.",
    initials: "Hs",
    built: true,
    next: { label: "Bring in clients", href: "/clients/imports/hubspot" },
  },
  {
    id: "stripe",
    name: "Stripe",
    category: "billing",
    type: "Payments",
    site: "stripe.com",
    summary: "Payments and invoices for every matter.",
    access: "Read-only",
    syncs: "Customers, invoices, payments",
    usedFor: "Billing questions, collections",
    about:
      "You'll see what a client has paid and what's still open before you send the next invoice or chase a balance.",
    initials: "St",
  },
  {
    id: "quickbooks",
    name: "QuickBooks",
    category: "billing",
    type: "Accounting",
    site: "quickbooks.intuit.com",
    summary: "Invoices, expenses and the books, in plain answers.",
    access: "Read-only",
    syncs: "Invoices, bills, customers",
    usedFor: "Billing, reporting",
    about: "Spector will answer billing questions from the books you already keep, without exporting a report first.",
    initials: "Qb",
  },
  {
    id: "drive",
    name: "Google Drive",
    category: "files",
    type: "File storage",
    site: "drive.google.com",
    summary: "Search and attach files from shared drives.",
    access: "Read-only",
    syncs: "Files and folders you choose",
    usedFor: "Review, research, drafting",
    about:
      "You'll be able to attach a contract from a shared drive in one step, and let Research search only the folders you allow.",
    initials: "Gd",
  },
  {
    id: "gcal",
    name: "Google Calendar",
    category: "calendar",
    type: "Calendar",
    site: "calendar.google.com",
    summary: "Hearings, meetings and deadlines in context.",
    access: "Read, and events you approve",
    syncs: "Events and attendees",
    usedFor: "Prep, debriefs, deadlines",
    about:
      "Spector will know what's on the calendar for each client, so prep and debriefs start from the right meeting.",
    initials: "Gc",
  },
  {
    id: "zoom",
    name: "Zoom",
    category: "calendar",
    type: "Meetings",
    site: "zoom.us",
    summary: "Call transcripts that turn into client debriefs.",
    access: "Read-only",
    syncs: "Recordings, transcripts",
    usedFor: "Client debriefs",
    about:
      "You'll be able to turn a recorded client call into a summary, next steps and a follow-up email you can edit before it goes out.",
    initials: "Zm",
  },
  {
    id: "slack",
    name: "Slack",
    category: "messaging",
    type: "Messaging",
    site: "slack.com",
    summary: "Share answers to a channel once you approve them.",
    access: "Posts you approve",
    syncs: "Channels you pick",
    usedFor: "Team updates",
    about:
      "You'll be able to send a summary or a research answer to your team's channel. Spector will never post without your approval.",
    initials: "Sl",
  },
  {
    id: "docusign",
    name: "DocuSign",
    category: "files",
    type: "E-signature",
    site: "docusign.com",
    summary: "Send drafts for signature and see when they return.",
    access: "Sends you approve",
    syncs: "Envelopes and status",
    usedFor: "Engagement letters, NDAs",
    about:
      "For a firm that already signs with DocuSign: Spector will send an engagement letter through it and show the moment it comes back signed.",
    initials: "DS",
  },
  {
    id: "clio",
    name: "Clio",
    category: "crm",
    type: "Practice management",
    site: "clio.com",
    summary: "Matters, contacts, time and billing.",
    access: "Read-only",
    syncs: "Matters, contacts, time",
    usedFor: "Client context, billing",
    about: "You'll be able to bring your matters and contacts across, so every chat starts with the right client record.",
    initials: "Cl",
  },
];

/** The three on the composer's button, front first. */
export const STACK_TOOLS: readonly Integration[] = ["gmail", "outlook", "sheets"].map(
  (id) => INTEGRATIONS.find((t) => t.id === id)!,
);

export const categoryLabel = (id: IntegrationCategory): string =>
  INTEGRATION_CATEGORIES.find((c) => c.id === id)!.label;

/** The tools in a category (null: all) whose name, kind or category has every word typed. */
export function findIntegrations(query: string, category: IntegrationCategory | null): Integration[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return INTEGRATIONS.filter((t) => {
    if (category && t.category !== category) return false;
    const text = `${t.name} ${t.type} ${categoryLabel(t.category)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
