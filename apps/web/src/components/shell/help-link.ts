import type { HelpGroup } from "../site/help/types";

/** The help center's subject for each part of the app. Elsewhere, Help opens at the question to finish. */
const SUBJECT: Partial<Record<string, HelpGroup>> = {
  clients: "clients",
  matters: "clients",
  docs: "documents",
  agreements: "agreements",
  invoices: "invoices",
  calendar: "calendar",
  meetings: "calendar",
  checks: "answers",
  settings: "start",
  setup: "start",
};

/** Where Help goes from a page: to the questions about what's on it. */
export function helpHref(pathname: string | null): string {
  const subject = SUBJECT[pathname?.split("/")[1] ?? ""];
  return subject ? `/help#${subject}` : "/help";
}
