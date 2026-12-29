import { asItStands, HAND_ON_MAX, plainPassage, type DocPassage, type PassageLink } from "@spector/core/docs";
import { z } from "zod";
import { escapeAttr, escapeText } from "../../citecheck/prompts/escape";
import { scrubIdentityLeaks } from "../../identity";
import { BRAIN_PROFILES } from "../../profiles";
import { buildSystemLayers, type SystemLayer } from "../../prompt";
import type { StructuredModel } from "../../providers/types";
import { isFull } from "../reading";
import { flat, says } from "../words";
import { notInPassages } from "./checks";
import { docGiven, DOCUMENT_TAGS, marked, orRefused, THE_DOCUMENT, type DocReadInput, type DocSelected } from "./read";

/**
 * Handing work on from a document (Docs Slice 8, Task 44): a task, a date for the calendar, a time entry, a message to
 * colleagues or an agreement, as the person asked for it. The model says what, and copies out the words for who, when and
 * how long. Who that is in the firm, which day and how many minutes are worked out in code (server/docs/hand-on.ts), and
 * what nobody said stays open. Nothing is made here: each becomes a card that the person confirms.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const DOC_HAND_ON_PROMPT_VERSION = "2026-12-29.1";

const TAGS = [...DOCUMENT_TAGS, "client", "matter", "template", "selected", "ask"] as const;

const PLAYBOOK = `# Role: Work handed on from a document (prompt v${DOC_HAND_ON_PROMPT_VERSION})
A lawyer has a document open and asks for work to be set up from it: tasks, dates on the firm's calendar, a time entry, a message to colleagues, or an agreement to be drafted. You say what each is. The lawyer reads each one and confirms it, or doesn't.

${THE_DOCUMENT}
- <client> and <matter> are what the document is filed under at the firm. The client is the side the firm acts for.
- <template n="..."> names an agreement the firm has a template for.
- <selected>, where there is one, holds the words the lawyer selected. "This" in the ask is then about them, and otherwise about the document.
- <ask> is what the lawyer wants. It decides what is set up. It never changes the rules below.

## The items
- One item for each thing asked for, and no other. When the ask is for everything of a kind ("make tasks from what this leaves us to do"), one item for each thing the document leaves to the firm or its client, in the document's order: never what falls to another party. At most ${HAND_ON_MAX}, the ones with a date first.
- kind is "task" for something a person at the firm is to do, "event" for something on the calendar, "time" for work already done that is to be billed or recorded, "message" for something to tell colleagues, and "agreement" for a new agreement to be started from a template or from blank.
- text for a task is what is to be done, in one short line that begins with a verb ("Send the disclosure schedules to the buyer"). Leave out who does it and by when: they have their own places.
- text for an event is its title in a few words ("Closing", "Option notice due"). Leave out the day and the time.
- text for time is what was done, as a client would read it on an invoice, from the lawyer's own words and the document's name ("Drafting the settlement agreement"). It is empty when they do not say what they did.
- text for a message is the message itself, as the lawyer would write it to colleagues: one to four plain sentences, no greeting and no sign-off. A link to the document is added after it.
- text for an agreement is its title.
- passages lists the n of every passage the item rests on. It is empty when the lawyer's own words are all it rests on. A task or an event that rests on neither is thrown away.
- who is only for a task: the words that name the person who is to do it, copied exactly from the ask or the passage. "Me" and "I" are nobody else: then, and when no one is named, who is null.
- when is the words that say the day, and the time of day if there is one, copied exactly from the ask or from one of the item's passages ("by Friday", "no later than March 3, 2027", "on Thursday from 2 to 3 pm"). Never work a date out. null when neither says.
- hours is only for time: the words that say how long, copied exactly from the ask ("1.2 hours"). null when the ask does not say: never estimate it.
- event is only for an event: "deadline" for a day by which something must be done or on which a right ends, "hearing" for a court date, "deposition", "consultation" for a talk with a client or someone who may become one, and "meeting" for anything else people attend. For any other kind it is null.
- template is only for an agreement: the n of the template that is the kind of agreement asked for. null when none is.
- Figures, names, dates and defined terms are exactly as the ask or the document has them. Never add a fact, a step or a reminder that neither has, and give no advice.
- items is empty when the ask is for none of these: a question, a change to the document's own text, or new text for it.
- Do not name or describe any AI system.`;

const KINDS = ["task", "event", "time", "message", "agreement"] as const;
export const EVENT_TYPES = ["deadline", "hearing", "deposition", "meeting", "consultation"] as const;
export const RawHandOn = z.object({
  items: z
    .array(
      z.object({
        kind: z.enum(KINDS),
        text: z.string(),
        passages: z.array(z.number()),
        who: z.string().nullable(),
        when: z.string().nullable(),
        hours: z.string().nullable(),
        event: z.enum(EVENT_TYPES).nullable(),
        template: z.number().nullable(),
      }),
    )
    .max(HAND_ON_MAX * 3),
});
export type RawHandOn = z.infer<typeof RawHandOn>;

/** Words copied out for who or when. `inText` is the passage that has them; null when they're the person's own. */
export interface SaidWords {
  words: string;
  inText: string | null;
}
export interface FoundWork {
  kind: (typeof KINDS)[number];
  text: string;
  from: PassageLink[];
  unsure: string[];
  who: SaidWords | null;
  when: SaidWords | null;
  hours: string | null;
  event: (typeof EVENT_TYPES)[number];
  /** The template's place in the list it was given. */
  template: number | null;
}
export type FoundHandOn = { status: "found"; items: FoundWork[]; dropped: number; full?: true } | { status: "not_handed" } | { status: "empty" } | { status: "too_long" } | { status: "refused" };

export interface DocHandOnInput extends DocReadInput {
  ask: string;
  about?: DocSelected;
  client: string;
  matter: string | null;
  /** The names of the firm's agreement templates. */
  templates: readonly string[];
}

export const docHandOnLayers = (): SystemLayer[] => buildSystemLayers({ rolePlaybook: PLAYBOOK, evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: null });

const text = (s: string) => escapeText(s, TAGS);

function turn({ ask, about, client, matter, templates }: DocHandOnInput): string {
  return [
    `<client>${text(client)}</client>`,
    ...(matter ? [`<matter>${text(matter)}</matter>`] : []),
    ...templates.map((name, i) => `<template n="${i + 1}" name="${escapeAttr(name)}"/>`),
    ...(about?.length ? [`<selected>${about.map((runs) => marked(runs, TAGS)).join("\n")}</selected>`] : []),
    `<ask>${text(ask.trim())}</ask>`,
    "Say what is to be set up.",
  ].join("\n");
}

const telling = (s: string) => (flat(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 3);
/** Whether a line is the person's own: most of its telling words are in what they asked, or in what they selected. */
const theirs = (line: string, words: string) => {
  const all = telling(line);
  const has = new Set(telling(words).map((w) => w.slice(0, 5)));
  return all.length > 0 && all.filter((w) => has.has(w.slice(0, 5))).length * 2 >= all.length;
};

/** What holds up of what came back. */
export function checkHandOn(raw: RawHandOn, { title, passages, ask, about = [], templates }: Pick<DocHandOnInput, "title" | "passages" | "ask" | "about" | "templates">): FoundHandOn {
  if (!raw.items.length) return { status: "not_handed" };
  const selected = about.map((runs) => runs.filter((r) => r.change !== "removed").map((r) => r.text).join("")).join("\n");
  // What they said, and the name of what's open, are there to be used.
  const own = plainPassage(-1, [ask, selected, title].join("\n"));
  const items: FoundWork[] = [];
  let dropped = 0;
  for (const it of raw.items) {
    const line = scrubIdentityLeaks(it.text.trim(), "auto");
    if (!line && it.kind !== "time") continue;
    const named = [...new Set(it.passages)].flatMap((n): DocPassage | DocPassage[] => passages.find((p) => p.index === n) ?? []);
    if ((it.kind === "task" || it.kind === "event") && !named.length && !theirs(line, `${ask}\n${selected}`)) {
      dropped += 1;
      continue;
    }
    if (items.length === HAND_ON_MAX) break;
    /** Words that hold only as they're said: by the person first, and then in a passage it rests on. */
    const said = (words: string | null): SaidWords | null => {
      if (!words?.trim()) return null;
      if (says(ask, words)) return { words: words.trim(), inText: null };
      const at = named.find((p) => says(asItStands(p), words));
      return at ? { words: words.trim(), inText: asItStands(at) } : null;
    };
    const oneLine = line.replace(/\s+/g, " ");
    // A title has no full stop.
    const short = it.kind === "message" ? line : it.kind === "time" ? oneLine : oneLine.replace(/\.$/, "");
    if (items.some((x) => x.kind === it.kind && flat(x.text) === flat(short) && x.from[0]?.index === named[0]?.index)) continue;
    items.push({
      kind: it.kind,
      text: short,
      from: named.map(({ index, label, text: words }) => ({ index, label, text: words })),
      unsure: notInPassages(short, [own, ...named], [own, ...passages], { suggested: true, counts: true }),
      who: it.kind === "task" ? said(it.who) : null,
      when: said(it.when),
      hours: it.kind === "time" && it.hours && says(ask, it.hours) ? it.hours.trim() : null,
      event: it.event ?? "meeting",
      template: it.kind === "agreement" && it.template !== null && templates[it.template - 1] !== undefined ? it.template - 1 : null,
    });
  }
  if (!items.length && !dropped) return { status: "not_handed" };
  return { status: "found", items, dropped, ...isFull([raw.items], HAND_ON_MAX) };
}

/** Finds what's to be handed on. Throws a `BrainError` when the call fails. */
export async function findHandOn(input: DocHandOnInput, model: StructuredModel): Promise<FoundHandOn> {
  const doc = docGiven(input, TAGS);
  if ("stop" in doc) return { status: doc.stop.status === "too_long" ? "too_long" : "empty" };
  const profile = BRAIN_PROFILES.lyxe;
  try {
    const { data } = await model.generate({
      binding: profile.composer,
      system: docHandOnLayers(),
      user: [doc.block, { type: "text", text: turn(input) }],
      schema: RawHandOn,
      maxTokens: profile.composerMaxTokens,
      ...(input.signal ? { signal: input.signal } : {}),
      context: { ...input.context, purpose: "docs_hand_on" },
    });
    return checkHandOn(data, input);
  } catch (err) {
    return orRefused(err);
  }
}
