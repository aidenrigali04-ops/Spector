/** Text as a vCard value: its separators escaped and line breaks folded in, so nothing typed can add a line. */
const value = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** A person's contact card (vCard 3.0). */
export function vcard(c: { name: string; title?: string; firm?: string; phone?: string; email?: string; street?: string; city?: string; state?: string }, url: string): string {
  const words = c.name.trim().split(/\s+/);
  const last = words.length > 1 ? words.pop()! : "";
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${value(last)};${value(words.join(" "))};;;`,
    `FN:${value(c.name)}`,
    c.firm ? `ORG:${value(c.firm)}` : null,
    c.title ? `TITLE:${value(c.title)}` : null,
    c.phone ? `TEL;TYPE=WORK,VOICE:${value(c.phone)}` : null,
    c.email ? `EMAIL;TYPE=WORK:${value(c.email)}` : null,
    c.street || c.city || c.state ? `ADR;TYPE=WORK:;;${value(c.street ?? "")};${value(c.city ?? "")};${value(c.state ?? "")};;` : null,
    `URL:${value(url)}`,
    "END:VCARD",
    "",
  ]
    .filter((l) => l !== null)
    .join("\r\n");
}
