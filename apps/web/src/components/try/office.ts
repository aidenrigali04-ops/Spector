import { defaultHours, fold, zonedTime } from "@spector/core";
import { bodyText } from "@spector/core/docs";
import type { CaseCheck } from "@/lib/smart/cases";
import type { PersonDay } from "@/lib/smart/day";
import type { ComposerDocument, ComposerNames } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";
import { readParts } from "@/lib/smart/parts";
import type { ConflictHit } from "@/server/crm/conflicts";
import { courtListener } from "@/components/site/cites/books";
import { SITE_LINKS } from "@/components/site/links";
import { ME, TEAM } from "./data/people";
import type { Client, Demo } from "./types";

/*
 * What the question box asks a firm, answered by the sample one: its names, a document's words, whose day is full, the
 * conflict search and the cases it knows. A member's box asks the server (components/composer/smart/services.ts); here
 * all of it is worked out in the visitor's tab, from the sample as they have changed it.
 */

/** A client's contact has no record of their own in the sample: their page is the client's (paths.ts). */
const contactId = (client: string) => `${client}-contact`;

/** Someone across from a client on a matter, or who speaks for them. */
interface Side {
  id: string;
  kind: "person" | "organization";
  name: string;
  role: "adverse_party" | "opposing_counsel";
  matter: { number: string; name: string };
}

/** What the names are made of: the rest of the sample can change without the box reading them again. */
type Named = Pick<Demo, "clients" | "matters" | "docs">;

/** The other side of every matter. "Gordon Teague, Teague & Moss" is a lawyer and their firm. */
export function sidesOf(d: Named): Side[] {
  return d.matters.flatMap((m) =>
    m.other.flatMap(({ name, role }, i): Side[] => {
      const side = { id: `${m.id}-side-${i}`, matter: { number: m.number, name: m.name } };
      if (!/counsel$/i.test(role)) return [{ ...side, kind: role === "Co-parent" ? "person" : "organization", name, role: "adverse_party" }];
      const [person, firm] = name.split(", ");
      return [
        { ...side, kind: "person", name: person!, role: "opposing_counsel" },
        ...(firm ? [{ ...side, kind: "organization" as const, name: firm, role: "opposing_counsel" as const }] : []),
      ];
    }),
  );
}

/** A client who is a person speaks for themselves. An estate doesn't: its personal representative does. */
const isTheirOwn = (c: Client) => c.kind === "Person" && c.contact === c.name;

const ROLE_WORD = { adverse_party: "Adverse party", opposing_counsel: "Opposing counsel" } as const;

/** Whether a document says it's privileged where it starts: the box warns before it goes to the other side. */
const saysPrivileged = (start: string) => /\b(?:privileged|work product)\b/i.test(start) && !/\bnot privileged\b/i.test(start);

/** Every name a member of the sample firm could use, in the order the product lists them (server/composer/names.ts). */
export function namesOf(d: Named): NameEntry[] {
  const client = (id: string | null) => d.clients.find((c) => c.id === id);
  const of = (id: string | null) => {
    const c = client(id);
    return c ? { clientId: c.id, clientName: c.name } : {};
  };
  return [
    ...TEAM.map((m): NameEntry => ({ kind: "person", id: m.id, name: m.name, detail: m.role, member: true, ...(m.id === ME ? { you: true as const } : {}) })),
    ...d.clients.filter((c) => !isTheirOwn(c)).map((c): NameEntry => ({ kind: "person", id: contactId(c.id), name: c.contact, detail: `${c.title} · ${c.name}`, ...of(c.id) })),
    ...sidesOf(d)
      .filter((s) => s.kind === "person")
      .map((s): NameEntry => ({ kind: "person", id: s.id, name: s.name, detail: `${ROLE_WORD[s.role]} · ${s.matter.name}`, opposed: { role: ROLE_WORD[s.role], matter: s.matter.name } })),
    ...d.clients.map((c): NameEntry => ({ kind: "client", id: c.id, name: c.name, detail: null, ...(isTheirOwn(c) ? { individual: true as const } : {}) })),
    ...d.matters.map((m): NameEntry => ({ kind: "matter", id: m.id, name: m.name, detail: `${m.number} · ${client(m.client)?.name ?? ""}`, number: m.number, ...of(m.client) })),
    ...d.docs.map((x): NameEntry => {
      const matter = d.matters.find((m) => m.id === x.matter);
      return {
        kind: "document", id: x.id, name: x.title, detail: matter?.name ?? client(x.client)?.name ?? null, ...of(x.client),
        ...(matter ? { matterId: matter.id } : {}),
        ...(saysPrivileged(bodyText(x.body).trimStart().slice(0, 240)) ? { privileged: true as const } : {}),
      };
    }),
  ];
}

/**
 * The words of the sample's names that people use for other things too: said alone, they are only words. The product
 * works them out on the server from its long list (server/composer/ordinary.ts); a test holds these to it.
 */
export const ORDINARY_HERE: readonly string[] =
  "acquisition bylaws cafe deposit estate foods freight harbor holdings lease marine of parenting pine plan security series storage street studios supply trademark vendor warehouse".split(" ");

export const composerNamesOf = (d: Named, timeZone: string): ComposerNames => ({ entries: namesOf(d), more: false, ordinary: [...ORDINARY_HERE], timeZone, connected: [], invoices: true });

/** A document's words, with where each of its headings starts. */
export function documentOf(d: Demo, id: string): ComposerDocument | null {
  const x = d.docs.find((doc) => doc.id === id);
  if (!x) return null;
  const { text, parts } = readParts(x.body);
  return { id: x.id, title: x.title, text, words: text.split(/\s+/).filter(Boolean).length, parts };
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const LAST_MINUTE = 24 * 60 - 1;

/** When each of these colleagues is busy on a day, on the visitor's own clock. Everyone here works nine to five. */
export function daysOf(d: Demo, date: string, members: readonly string[], timeZone: string): PersonDay[] {
  const at = (minutes: number) => zonedTime(date, hhmm(Math.min(minutes, LAST_MINUTE)), timeZone);
  return TEAM.filter((m) => members.includes(m.id)).map((m) => ({
    id: m.id,
    name: m.name,
    hours: defaultHours(timeZone),
    busy: d.events.flatMap((e) => (e.day === date && e.start !== null && e.who.includes(m.id) ? [{ from: at(e.start), to: at(e.end ?? e.start + 60), away: false }] : [])),
  }));
}

/** Words that say nothing about who a name is, and the most names one search gives: both as public.conflict_search has them. */
const FILLER = new Set("the and of for llc inc co corp corporation company ltd limited pllc llp lp pc pa plc group holdings".split(" "));
const MOST_HITS = 50;
const STATUS = { Lead: "lead", Active: "client", Past: "former" } as const;

/** Every client, contact and other side that shares a word with the name, those sharing the most first. */
export function conflictsFor(d: Demo, name: string): ConflictHit[] {
  const said = fold(name.trim().slice(0, 200));
  if (said.length < 2) return [];
  const words = [...new Set(said.split(/[\s\p{P}]+/u))].filter((w) => w.length >= 2 && !FILLER.has(w));
  const needles = words.length > 0 ? words : [said];
  const hit = (h: Pick<ConflictHit, "kind" | "id" | "name"> & Partial<ConflictHit>): ConflictHit => ({ status: null, role: null, matter: null, deleted: false, removed: false, ...h });
  const all = [
    ...d.clients.map((c) => hit({ kind: "client", id: c.id, name: c.name, status: STATUS[c.status] })),
    ...d.clients.filter((c) => !isTheirOwn(c)).map((c) => hit({ kind: "person", id: contactId(c.id), name: c.contact })),
    ...sidesOf(d).map((s) => hit({ kind: s.kind, id: s.id, name: s.name, role: s.role, matter: s.matter })),
  ];
  return all
    .map((h) => ({ h, matched: needles.filter((w) => fold(h.name).includes(w)).length }))
    .filter((x) => x.matched > 0)
    .sort((a, b) => b.matched - a.matched || a.h.kind.localeCompare(b.h.kind) || a.h.name.localeCompare(b.h.name) || (a.h.matter?.number ?? "").localeCompare(b.h.matter?.number ?? ""))
    .slice(0, MOST_HITS)
    .map((x) => x.h);
}

/**
 * The cases the sample's own work cites, by where they're printed, and what the book prints there: looked up in the
 * public case law library, and said in the words the product's look-up uses (components/site/cites/judge.ts). Whether a
 * quote is word for word is the citation check's to say, not this one's.
 */
const CASES: readonly { at: readonly [abbr: string, volume: number, page: number]; state: "ok" | "problem"; said: string; note?: string }[] = [
  { at: ["U.S.", 550, 544], state: "ok", said: "It’s there: Bell Atlantic Corp. v. Twombly (2007)." },
  { at: ["U.S.", 556, 662], state: "ok", said: "It’s there: Ashcroft v. Iqbal (2009)." },
  { at: ["F.3d", 512, 881], state: "problem", said: "Page 881 is inside Richman v. Sheahan (7th Cir. 2008), pages 876 to 886.", note: "Harlow Marine Co. v. Pine Ridge Supply isn’t on it." },
  { at: ["F.3d", 267, 30], state: "ok", said: "It’s there, listed as Alternative Energy, Inc. v. St. Paul Fire & Marine Insurance (1st Cir. 2001)." },
  { at: ["F.2d", 987, 1], state: "ok", said: "It’s there: Watterson v. Page (1st Cir. 1993)." },
];

/** What is known of a citation as it's typed. The sample knows its own; the free checker reads any. */
export function citeOf(label: string): CaseCheck {
  const [, volume, book, page] = /\b(\d{1,4}) (U\. ?S\.|F\. ?[23]d) (\d{1,5})\b/.exec(label) ?? [];
  const known = book ? CASES.find(({ at }) => at[0] === book.replace(" ", "") && at[1] === Number(volume) && at[2] === Number(page)) : undefined;
  if (known) return { state: known.state, said: known.said, note: known.note ?? null, link: { href: courtListener(...known.at), label: "Open it on CourtListener" } };
  return { state: null, said: "In your own firm, Spector looks this up as you type.", note: null, link: { href: SITE_LINKS.citations, label: "Check it free" } };
}
