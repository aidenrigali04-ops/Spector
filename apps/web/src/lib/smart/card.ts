import { addDays } from "@spector/core";
import type { CaseCheck } from "./cases";
import { chipOf, type SmartChip } from "./chips";
import { dateLabel, timeLabel, type Now } from "./dates";
import type { ComposerDocument } from "./load";
import { alsoCalled, entryOf, type About, type NameEntry, type Names } from "./names";
import type { ListChat } from "./options";
import { chipFor, dateChip } from "./recognize";
import type { DayCheck, Tone, Warning } from "./warn";

/*
 * What a chip says when it's opened: who or what it is, what is wrong with it, and what it could be instead. Another
 * person with that name, one part of a document, a time that's free. Choosing one changes the chip and nothing else.
 */

export interface CardRow {
  key: string;
  label: string;
  note: string | null;
  /** It is this one now. */
  on: boolean;
  /** Its picture, where a row is a thing of its own. */
  face: SmartChip | null;
  act:
    | { do: "swap"; chip: SmartChip }
    /** Opens the @ list in the chip's place. */
    | { do: "choose" }
    /** Opens Integrations, at this tool. */
    | { do: "app"; id: string | null };
}

export interface Card {
  title: string;
  about: string | null;
  tone: Tone | null;
  heading: string | null;
  rows: CardRow[];
  /** Something is still being read. */
  loading: boolean;
  /** Its own page. */
  open: { href: string; label: string } | null;
}

export interface CardReading {
  names: Names;
  now: Now;
  about: About;
  warning: Warning | null;
  /** What the lookup said of a citation; undefined while it's looked up. */
  check: CaseCheck | null | undefined;
  /** The document's text and headings; undefined while they're read, null when they can't be. */
  document: ComposerDocument | null | undefined;
  day: DayCheck | undefined;
  chats: readonly ListChat[];
  /** What the sentence does with a document: reads it, or only names it. */
  reads: boolean;
}

const ROWS = 5;
const words = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "word" : "words"}`;
const count = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
const swapRow = (e: NameEntry, raw: string): CardRow => ({ key: `${e.kind}:${e.id}`, label: e.name, note: e.you ? "You" : e.kind === "matter" ? (e.number ?? null) : e.kind === "client" ? "The client" : e.detail, on: false, face: chipFor(e), act: { do: "swap", chip: chipFor(e, raw) } });

/** What each kind's list of others is called. */
const HEADINGS: Partial<Record<SmartChip["kind"], string>> = { person: "Someone else?", client: "One of their matters", matter: "Something else of theirs", document: "Another file" };

export function cardOf(chip: SmartChip, r: CardReading): Card {
  const entry = entryOf(r.names, chip);
  const tone = r.warning?.tone ?? null;
  const card: Card = { title: chip.label, about: r.warning?.text ?? entry?.detail ?? null, tone, heading: null, rows: [], loading: false, open: null };
  const others = alsoCalled(r.names, chip, chip.raw, r.about).slice(0, ROWS).map((e) => swapRow(e, chip.raw));

  switch (chip.kind) {
    case "person": {
      // A colleague has no page of their own here; a contact does.
      const open = entry && !entry.member && chip.id ? { href: `/clients/people/${chip.id}`, label: "Open contact" } : null;
      return { ...card, about: r.warning?.text ?? (entry?.you ? "You" : (entry?.detail ?? null)), heading: others.length ? HEADINGS.person! : null, rows: others, open };
    }
    case "client":
    case "matter": {
      const heading = others.length ? (HEADINGS[chip.kind] ?? null) : null;
      const open = chip.id ? (chip.kind === "client" ? { href: `/clients/${chip.id}`, label: "Open client" } : { href: `/matters/${chip.id}`, label: "Open matter" }) : null;
      return { ...card, about: r.warning?.text ?? entry?.detail ?? (chip.kind === "client" ? "Client" : "Matter"), heading, rows: others, open };
    }
    case "document": {
      const open = chip.id ? { href: `/docs/${chip.id}`, label: "Open document" } : null;
      const doc = r.document;
      if (!r.reads || doc === null) return { ...card, about: r.warning?.text ?? (doc === null ? "It can't be read any more. It may have been moved to the trash." : (entry?.detail ?? null)), tone: tone ?? (doc === null ? "warn" : null), heading: others.length ? HEADINGS.document! : null, rows: others, open };
      const whole: SmartChip = { ...chip, label: entry?.name ?? doc?.title ?? chip.label, part: null };
      const part = (title: string): SmartChip => ({ ...whole, label: `${whole.label}, ${title}`, part: title });
      const rows: CardRow[] = [
        { key: "whole", label: "The whole document", note: doc ? words(doc.words) : null, on: chip.part === null, face: null, act: { do: "swap", chip: whole } },
        // One heading over all of it is the whole document again.
        ...(doc && doc.parts.length > 1 ? doc.parts : []).map((p, i): CardRow => ({ key: `part:${i}`, label: p.title, note: words(count(doc!.text.slice(p.from, p.to))), on: chip.part === p.title, face: null, act: { do: "swap", chip: part(p.title) } })),
        { key: "choose", label: "Choose another file", note: null, on: false, face: null, act: { do: "choose" } },
      ];
      return { ...card, heading: "Read", rows, loading: doc === undefined, open };
    }
    case "date": {
      const { date, time } = chip;
      if (!date) return card;
      const swap = (d: string, t: string | null, label: string, note: string | null): CardRow => ({ key: `${d} ${t}`, label, note, on: false, face: dateChip(d, t, r.now.date), act: { do: "swap", chip: dateChip(d, t, r.now.date, chip.raw) } });
      const free = (r.day?.free ?? []).filter((t) => t !== time).slice(0, 3).map((t) => swap(date, t, timeLabel(t), "Free"));
      const week = addDays(date, 7);
      const half = time ? `${String((Number(time.slice(0, 2)) + 12) % 24).padStart(2, "0")}${time.slice(2)}` : null;
      const about = r.warning?.text ?? (time && r.day ? "Free then." : null);
      return {
        ...card,
        about,
        heading: r.day?.busy ? "Free instead" : "Or",
        rows: [
          ...free,
          // "at 7" may have meant the evening.
          ...(time && half && free.length === 0 ? [swap(date, half, dateLabel(date, half, r.now.date), null)] : []),
          swap(week, time, dateLabel(week, time, r.now.date), "A week later"),
        ],
      };
    }
    case "case":
      return {
        ...card,
        about: r.warning?.text ?? (r.check === undefined ? "Looking it up…" : r.check === null ? "That doesn't read as a citation." : [r.check.said, r.check.note].filter(Boolean).join(" ")),
        open: r.check?.link ?? null,
      };
    case "chat":
      return { ...card, about: ["Spector reads what was said there.", r.chats.find((c) => c.id === chip.id)?.note].filter(Boolean).join(" · "), open: chip.id ? { href: `/chats/${chip.id}`, label: "Open chat" } : null };
    case "app":
      return {
        ...card,
        title: chip.id ? chip.label : "Email",
        about: chip.id ? "It can't be connected yet. Until then Spector writes it here, and you send it." : "No mail app can be connected yet. Spector writes the email here, and you send it.",
        rows: [{ key: "app", label: chip.id ? `See what ${chip.label} will do` : "See which apps are coming", note: "Coming soon", on: false, face: chipOf({ kind: "app", id: chip.id, label: chip.label }), act: { do: "app", id: chip.id } }],
      };
  }
}
