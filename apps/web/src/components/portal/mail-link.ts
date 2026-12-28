import { firstName } from "./names";

/** A message with a link in it, in the sender's own mail app: Spector sends nothing. */
export function mailLink({ to, subject, message, url }: { to: { name: string; email: string | null }; subject: string; message: string; url: string }): string {
  const first = firstName(to.name);
  const body = [`Hello${first ? ` ${first}` : ""},`, message, url].join("\n\n");
  return `mailto:${encodeURIComponent(to.email ?? "").replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Opens that message in the mail app, once what it says is ready: a page can't press its own link for them. */
export function openMail(href: string) {
  window.location.assign(href);
}
