import {
  isAcronym,
  isAlsoAPlace,
  isAlsoAWord,
  isCapitalized,
  isGeneral,
  joined,
  LEGAL_FORMS,
  MONTHS,
  OPENERS,
  startsSentence,
  TAKES_A_NAME,
  TITLES,
  WEEKDAYS,
  wordsOf,
  type Word,
} from "./words";

/*
 * The names the box knows, as the member may see them, and where a sentence says one. A person by their first, last or
 * full name; a client without its "Inc.", or by a first word that is only theirs; a matter by its name, its number or
 * "the Bellhaven matter"; a document after "the" or "my", or by its whole title. A word that is only a word is left alone.
 */

export interface NameEntry {
  kind: "person" | "client" | "matter" | "document" | "chat";
  id: string;
  name: string;
  /** What tells two of the same name apart: "Primary contact at Bellhaven Marine", "2026-0001 · Bellhaven Marine". */
  detail: string | null;
  /** A client who is a person: known by their first and last name too. */
  individual?: true;
  /** Someone at the firm: their calendar can be asked about. */
  member?: true;
  /** The person signed in. */
  you?: true;
  /** On the other side of a matter: what they are there, and which matter. */
  opposed?: { role: string; matter: string };
  /** A matter's number. */
  number?: string;
  /** The client a contact, a matter or a document belongs to, and its name. */
  clientId?: string;
  clientName?: string;
  matterId?: string;
  /** The document says it's privileged where it starts. */
  privileged?: true;
}

interface Alias {
  words: string[];
  entry: NameEntry;
  /** full: their whole name. part: one word of it, which other people may share. */
  how: "full" | "part";
}

interface Title {
  entry: NameEntry;
  head: string[];
  title: string[];
}

export interface Names {
  entries: readonly NameEntry[];
  /** By first word, the longest first. */
  aliases: ReadonlyMap<string, readonly Alias[]>;
  documents: readonly Title[];
  /** The documents a word is in the title of. */
  titled: ReadonlyMap<string, readonly Title[]>;
  /** The one-word names of clients, so "the Bellhaven matter" and "the Bellhaven lease" find theirs. */
  shorts: ReadonlyMap<string, readonly NameEntry[]>;
}

const words = (text: string) => wordsOf(text).map((w) => w.fold);
const withoutForm = (w: string[]) => {
  let end = w.length;
  while (end > 1 && LEGAL_FORMS.has(w[end - 1]!)) end--;
  return w.slice(0, end);
};

/** A title's own name, before what it's about: "Demand letter" of "Demand letter to Coastline Freight". */
function headOf(title: string): string[] {
  const cut = title.search(/(?::| [-–—|] | \(| (?:to|for|re|with|regarding|between|from|v\.?|vs\.?) )/i);
  return words(cut > 0 ? title.slice(0, cut) : title);
}

/** "bellhaven_lease-v2.pdf" as words a person would type. */
const readable = (title: string) => title.replace(/\.(?:pdf|docx?|txt|rtf|pages|odt)$/i, "").replace(/_+/g, " ");

export function buildNames(entries: readonly NameEntry[]): Names {
  const aliases = new Map<string, Alias[]>();
  const shorts = new Map<string, NameEntry[]>();
  const documents: Title[] = [];
  const titled = new Map<string, Title[]>();
  const add = (w: string[], entry: NameEntry, how: Alias["how"]) => {
    if (w.length === 0 || w.some((x) => !x)) return;
    const held = aliases.get(w[0]!) ?? [];
    if (held.some((a) => a.entry === entry && a.words.join(" ") === w.join(" "))) return;
    aliases.set(w[0]!, [...held, { words: w, entry, how }].sort((a, b) => b.words.length - a.words.length));
  };
  const addPerson = (entry: NameEntry) => {
    const all = words(entry.name).filter((w) => !TITLES.has(w));
    const own = withoutForm(all);
    add(own, entry, own.length > 1 ? "full" : "part");
    if (own.length < 2) return;
    add([own[0]!, own.at(-1)!], entry, "full");
    add([own[0]!], entry, "part");
    add([own.at(-1)!], entry, "part");
  };
  for (const entry of entries) {
    if (entry.kind === "person") addPerson(entry);
    else if (entry.kind === "client") {
      if (entry.individual) addPerson(entry);
      const all = words(entry.name);
      const own = withoutForm(all);
      add(all, entry, all.length > 1 ? "full" : "part");
      add(own, entry, own.length > 1 ? "full" : "part");
      const first = own[0];
      if (!entry.individual && first && first.length >= 4 && !isGeneral(first)) {
        add([first], entry, "part");
        shorts.set(first, [...(shorts.get(first) ?? []), entry]);
      }
    } else if (entry.kind === "matter") {
      add(words(entry.name), entry, "full");
      if (entry.number) add(words(entry.number), entry, "full");
    } else if (entry.kind === "document") {
      const name = readable(entry.name);
      const title = { entry, head: headOf(name), title: words(name) };
      documents.push(title);
      for (const word of new Set([...title.head, ...title.title])) {
        const held = titled.get(word);
        if (held) held.push(title);
        else titled.set(word, [title]);
      }
    }
  }
  // "the Bellhaven matter": that client's matters, when their name leaves no doubt whose.
  for (const entry of entries) {
    if (entry.kind !== "matter" || !entry.clientName) continue;
    const first = withoutForm(words(entry.clientName))[0];
    if (!first || !shorts.has(first)) continue;
    for (const noun of ["matter", "case", "file"]) add([first, noun], entry, "part");
  }
  return { entries, aliases, documents, titled, shorts };
}

export const NO_NAMES: Names = buildNames([]);

/** What the chat is about already: a name there is more likely the one meant. */
export interface About {
  clientId?: string | null;
  matterId?: string | null;
}

/** The likelier first: the chat's own client and matter, then anyone but you, then the order the names came in. */
function likelier(about: About) {
  const weight = (e: NameEntry) => {
    const matter = about.matterId && (e.id === about.matterId || e.matterId === about.matterId) ? 4 : 0;
    const client = about.clientId && (e.id === about.clientId || e.clientId === about.clientId) ? 2 : 0;
    return matter + client - (e.you ? 1 : 0);
  };
  return (a: NameEntry, b: NameEntry) => weight(b) - weight(a);
}

export interface NameFound {
  from: number;
  to: number;
  entry: NameEntry;
  /** Others the same words could mean. */
  others: number;
}

export interface Reading {
  /** The caret, or -1 when it isn't in the text. A word being typed is never taken. */
  caret: number;
  /** The person paused: a name at the caret is finished, and nothing longer is waited for. */
  settled: boolean;
  about: About;
  /** Words the person has said are only words (lower case). */
  dismissed: ReadonlySet<string>;
}

const said = (text: string) => text.toLocaleLowerCase().replace(/^@/, "");

/** Whether a word on its own is a name here, not a word that happens to be one. */
function standsAlone(text: string, all: readonly Word[], i: number, names: Names): boolean {
  const w = all[i]!;
  if (w.at) return true;
  const prev = all[i - 1] && joined(text, all[i - 1]!, w) ? all[i - 1]! : null;
  const next = all[i + 1] && joined(text, w, all[i + 1]!) ? all[i + 1]! : null;
  const starts = startsSentence(text, all, i);
  if (prev && TITLES.has(prev.fold)) return true;
  // "Dana Whitlock" isn't the Dana we know, and "Maria Reyes" isn't our Reyes.
  const stranger = (n: Word) =>
    isCapitalized(n.typed) && !isAcronym(n.typed) && !WEEKDAYS.includes(n.fold) && !MONTHS.includes(n.fold) && !LEGAL_FORMS.has(n.fold) && !names.aliases.has(n.fold) && !OPENERS.has(n.fold);
  if (next && stranger(next) && text.slice(w.to, next.from) === " ") return false;
  if (prev && stranger(prev) && text.slice(prev.to, w.from) === " ") return false;
  if (isAlsoAPlace(w.fold)) return isCapitalized(w.typed) && prev !== null && TAKES_A_NAME.has(prev.fold);
  if (isAlsoAWord(w.fold)) {
    if (!isCapitalized(w.typed) || starts) return false;
    if (prev && /^(?:the|a|an|this|that|no|any|in|on|by|since|until|of|during|next|last|early|late|mid)$/.test(prev.fold)) return false;
    return !(next && /^\d/.test(next.typed));
  }
  // Two letters in lower case ("al", "jo") are more often a slip than a person.
  return w.fold.length > 2 || isCapitalized(w.typed);
}

/** Every person, client and matter the text names, longest name first where they overlap. */
export function namesIn(text: string, names: Names, r: Reading): NameFound[] {
  const all = wordsOf(text);
  const found: NameFound[] = [];
  for (let i = 0; i < all.length; i++) {
    const held = names.aliases.get(all[i]!.fold);
    if (!held) continue;
    const reach = (alias: Alias) => {
      let k = 1;
      while (k < alias.words.length && all[i + k]?.fold === alias.words[k] && joined(text, all[i + k - 1]!, all[i + k]!)) k++;
      return k;
    };
    let best = 0;
    let growing = false;
    for (const alias of held) {
      const k = reach(alias);
      if (k === alias.words.length) best = Math.max(best, k);
      else if (!r.settled) {
        // The next word is still being typed, or hasn't been started: it may be the rest of a longer name.
        const next = all[i + k];
        const rest = text.slice(all[i + k - 1]!.to);
        if (next && next.to >= r.caret && r.caret >= next.from && joined(text, all[i + k - 1]!, next) && alias.words[k]!.startsWith(next.fold)) growing = true;
        if (!next && /^[ \u00a0]?$/.test(rest)) growing = true;
      }
    }
    if (best === 0) continue;
    // "Bellhaven LLC": the ending is part of the name, whatever the record says it is.
    let words = best;
    if (held.some((a) => a.entry.kind === "client" && a.words.length === best && reach(a) === best)) {
      while (all[i + words] && LEGAL_FORMS.has(all[i + words]!.fold) && joined(text, all[i + words - 1]!, all[i + words]!)) words++;
    }
    const last = all[i + words - 1]!;
    let from = all[i]!.from;
    if (all[i]!.at) from -= 1;
    const to = last.to;
    if (r.caret > from && r.caret <= to && !r.settled) continue;
    if (r.caret > from && r.caret < to) continue;
    if (growing) continue;
    const matches = held.filter((a) => a.words.length === best && reach(a) === best);
    if (best === 1 && matches.every((a) => a.how === "part") && !standsAlone(text, all, i, names)) continue;
    if (r.dismissed.has(said(text.slice(from, to)))) continue;
    // "Mr. Reyes" is one name.
    const title = all[i - 1];
    if (title && TITLES.has(title.fold) && joined(text, title, all[i]!)) from = title.from;
    const entries = [...new Set(matches.map((a) => a.entry))].sort(likelier(r.about));
    found.push({ from, to, entry: entries[0]!, others: entries.length - 1 });
    i += words - 1;
  }
  return found;
}

/** Said alone after "the" or "my", these are enough when only one document is one. */
const TYPES = new Set("letter memo memorandum lease contract agreement brief motion complaint amendment nda affidavit declaration retainer addendum petition deed subpoena".split(" "));
/** After one of these comes something that exists. */
const POINTS_AT = new Set("the my our this that your his her their attach attached send forward share review read compare check summarize summarise open redline proofread".split(" "));
/** After one of these comes something to be written. */
const MAKES = new Set("draft write prepare create make generate start need want".split(" "));

/** Every document the text points at: "the demand letter", "my Bellhaven lease", or a whole title. */
export function documentsIn(text: string, names: Names, r: Reading): NameFound[] {
  if (names.documents.length === 0) return [];
  const all = wordsOf(text);
  const found: NameFound[] = [];
  for (let i = 0; i < all.length; i++) {
    const prev = all[i - 1] && joined(text, all[i - 1]!, all[i]!) ? all[i - 1]!.fold : null;
    const before = all[i - 2] && joined(text, all[i - 2]!, all[i - 1]!) ? all[i - 2]!.fold : null;
    // "the Bellhaven lease": the client's word, then the document's.
    const owner = names.shorts.get(all[i]!.fold)?.map((c) => c.id) ?? null;
    let best: { count: number; whole: boolean; entries: NameEntry[] } | null = null;
    let growing = false;
    const here = names.titled.get(all[i]!.fold) ?? [];
    const next = (owner && all[i + 1] && names.titled.get(all[i + 1]!.fold)) || [];
    for (const doc of next.length > 0 ? names.documents.filter((d) => here.includes(d) || next.includes(d)) : here) {
      for (const [skip, head] of [[0, doc.head], [0, doc.title], ...(owner && doc.entry.clientId && owner.includes(doc.entry.clientId) ? [[1, doc.head] as const] : [])] as const) {
        const start = i + skip;
        if (!all[start] || (skip && !joined(text, all[i]!, all[start]!))) continue;
        for (let h = 0; h < head.length; h++) {
          if (head[h] !== all[start]!.fold) continue;
          let k = 1;
          while (h + k < head.length && all[start + k]?.fold === head[h + k] && joined(text, all[start + k - 1]!, all[start + k]!)) k++;
          const after = all[start + k];
          if (!r.settled && h + k < head.length) {
            if (!after && /^[ \u00a0]?$/.test(text.slice(all[start + k - 1]!.to)) && k > 1) growing = true;
            if (after && after.to >= r.caret && r.caret >= after.from && joined(text, all[start + k - 1]!, after) && head[h + k]!.startsWith(after.fold)) growing = true;
          }
          const endsHead = head[h + k - 1] === doc.head.at(-1);
          const whole = head === doc.title && h === 0 && k === doc.title.length;
          const enough =
            whole ? k > 1 || isCapitalized(all[start]!.typed)
            : skip ? endsHead
            : k === 1 ? endsHead && TYPES.has(head[h]!)
            : endsHead || (h === 0 && k >= doc.head.length - 1);
          if (!enough) continue;
          const count = k + skip;
          // As many words of two titles: the one they are all of.
          if (!best || count > best.count || (count === best.count && whole && !best.whole)) best = { count, whole, entries: [doc.entry] };
          else if (count === best.count && whole === best.whole && !best.entries.includes(doc.entry)) best.entries.push(doc.entry);
        }
      }
    }
    if (!best || growing) continue;
    const { count, whole } = best;
    const from = all[i]!.at ? all[i]!.from - 1 : all[i]!.from;
    const to = all[i + count - 1]!.to;
    if (r.caret > from && (r.settled ? r.caret < to : r.caret <= to)) continue;
    // A whole title. One of two words is one only written as a name: "Exhibit B", not "demand letter".
    const named = whole && (count > 2 || (count === 2 && [i, i + 1].every((w) => isCapitalized(all[w]!.typed))));
    const pointed = prev !== null && POINTS_AT.has(prev) && !(before && MAKES.has(before));
    const made = prev !== null && (MAKES.has(prev) || /^(?:a|an|new|another|any)$/.test(prev));
    if (made || !(pointed || named || all[i]!.at)) continue;
    const entries = best.entries.sort(likelier(r.about));
    // "the letter" with two letters to choose from says neither.
    const near = r.about.matterId ? entries.filter((e) => e.matterId === r.about.matterId) : [];
    if (count === 1 && entries.length > 1 && near.length !== 1) continue;
    if (r.dismissed.has(said(text.slice(from, to)))) continue;
    found.push({ from, to, entry: entries[0]!, others: entries.length - 1 });
    i += count - 1;
  }
  return found;
}

/** Everyone and everything the same words could mean, for a chip's card: "Aiden" gives every Aiden. */
export function alsoCalled(names: Names, entry: { kind: string; id: string | null; label: string }, raw: string, about: About): NameEntry[] {
  const first = words(raw || entry.label).filter((w) => !TITLES.has(w));
  const same = new Set<NameEntry>();
  const take = (w: string[]) => {
    for (const a of names.aliases.get(w[0] ?? "") ?? []) if (a.words.length === w.length && a.words.every((x, i) => x === w[i])) same.add(a.entry);
  };
  if (first.length > 0) take(first);
  // The first name alone, for a person picked by their whole one.
  if (entry.kind === "person" && first.length > 1) take([first[0]!]);
  if (entry.kind === "matter" || entry.kind === "client") {
    const it = names.entries.find((e) => e.kind === entry.kind && e.id === entry.id);
    const client = entry.kind === "client" ? entry.id : it?.clientId;
    if (client) for (const e of names.entries) if ((e.kind === "matter" && e.clientId === client) || (e.kind === "client" && e.id === client)) same.add(e);
  }
  if (entry.kind === "document") {
    const it = names.documents.find((d) => d.entry.id === entry.id);
    const type = it?.head.at(-1);
    if (it && type) for (const d of names.documents) if (d.head.at(-1) === type || (it.entry.matterId && d.entry.matterId === it.entry.matterId)) same.add(d.entry);
  }
  return [...same].filter((e) => !(e.kind === entry.kind && e.id === entry.id)).sort(likelier(about));
}

/** The entry a chip names, while the list still has it. */
export const entryOf = (names: Names, chip: { kind: string; id: string | null }): NameEntry | null =>
  chip.id === null ? null : (names.entries.find((e) => e.kind === chip.kind && e.id === chip.id) ?? null);
