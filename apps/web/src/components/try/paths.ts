/** Where the sample firm lives; every link in it stays under here. */
export const TRY = "/try";

/** A client's contact and the people across from a matter have no page of their own in the sample: theirs is the client's, or the matter's (office.ts makes these ids). */
const CONTACT = /^(.+)-contact$/;
const SIDE = /^(.+)-side-\d+$/;

/** One of the app's addresses, as the sample's own copy of that page: a new event or invoice opens there filled in. */
export function tryHref(href: string): string {
  const at = href.indexOf("?");
  const path = at < 0 ? href : href.slice(0, at);
  const query = at < 0 ? "" : href.slice(at + 1);
  const person = /^\/clients\/people\/([^/]+)$/.exec(path)?.[1];
  if (person) {
    const client = CONTACT.exec(person)?.[1];
    const matter = SIDE.exec(person)?.[1];
    return client ? `${TRY}/clients/${client}` : matter ? `${TRY}/matters/${matter}` : `${TRY}/clients`;
  }
  const filled = (page: string) => `${TRY}/${page}?new=1${query ? `&${query}` : ""}`;
  if (path === "/invoices/new") return filled("invoices");
  if (path === "/calendar/event/new") return filled("calendar");
  return /^\/(?:clients|matters|docs|chats|agreements|invoices|meetings|calendar)(?:\/|$)/.test(path) ? `${TRY}${href}` : href;
}

/** The pages people land on, in the shape Next takes them. They're drawn when the site is built; a record's page is drawn when somebody first asks for it. */
export const DRAWN_AHEAD: readonly { path: string[] }[] = ["", "clients", "matters", "docs", "agreements", "agreements/templates", "agreements/clauses", "invoices", "calendar", "meetings", "messages"].map((page) => ({ path: page.split("/").filter(Boolean) }));
