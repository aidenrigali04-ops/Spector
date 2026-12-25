import { z } from "zod";
import { placedChips, SMART_KINDS, type Sentence } from "./chips";
import { entryOf, type Names } from "./names";
import { chipsOf } from "./plan";

/*
 * What goes with a question besides its words: its chips, so the sent message draws them again, and the firm's
 * documents to read with it. The box makes both, the server checks each one as the member before it reads or keeps
 * any, and a stored question is read back through the same shapes.
 */

/** The most documents one question or text reads, and the most chips a message keeps. */
export const READS_LIMIT = 5;
export const CHIPS_LIMIT = 40;
export const READS_LIMIT_COPY = `Spector reads up to ${READS_LIMIT} documents at a time. Take one out to send this.`;

/** A heading longer than this is a paragraph in a heading's clothes: it is no part to choose (`readParts`). */
export const PART_TITLE_MAX = 300;
const LABEL_MAX = 600;

const Part = z.string().min(1).max(PART_TITLE_MAX).nullable();

const SentChipBody = z
  .object({
    kind: z.enum(SMART_KINDS),
    id: z.string().min(1).max(64).nullable(),
    label: z.string().min(1).max(LABEL_MAX),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    time: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
    part: Part,
    /** Where it stands in the message. */
    at: z.number().int().min(0),
    /** A colleague: drawn as one, with no page to open. */
    member: z.literal(true).optional(),
  })
  .strict();
export const SentChips = z.array(SentChipBody).max(CHIPS_LIMIT);
export type SentChip = z.infer<typeof SentChipBody>;

/** A document of the firm's to read with a question: all of it, or one part by its heading. */
export const NamedReads = z.array(z.object({ id: z.string().uuid(), name: z.string().min(1).max(LABEL_MAX), part: Part }).strict()).max(READS_LIMIT);
export type NamedRead = z.infer<typeof NamedReads>[number];

export interface SentWith {
  /** The names in the text, by place. Left out when none. */
  chips?: SentChip[];
  /** The firm's documents read with it. Left out when none. */
  reads?: NamedRead[];
  /** It asks for a text to be written (a message, a letter, notes written up), from those documents where there are any. */
  writes?: true;
}

/** Those of a question, each left out when there are none; anything that isn't in these shapes is dropped. */
export function sentWith(q: { chips?: unknown; reads?: unknown; writes?: unknown }): SentWith {
  const chips = SentChips.safeParse(q.chips);
  const reads = NamedReads.safeParse(q.reads);
  return {
    ...(chips.success && chips.data.length > 0 ? { chips: chips.data } : {}),
    ...(reads.success && reads.data.length > 0 ? { reads: reads.data } : {}),
    ...(q.writes === true ? { writes: true as const } : {}),
  };
}

/** The sentence's chips where they stand in the message, a colleague marked as one. */
export const sentChips = (s: Sentence, names: Names): SentChip[] =>
  placedChips(s)
    .map((chip): SentChip => ({ ...chip, ...(chip.kind === "person" && entryOf(names, chip)?.member ? { member: true as const } : {}) }))
    // One the server wouldn't take stays as its words.
    .filter((chip) => SentChipBody.safeParse(chip).success)
    .slice(0, CHIPS_LIMIT);

export const sameRead = (a: NamedRead, b: NamedRead): boolean => a.id === b.id && a.part === b.part;

/**
 * The documents a question or a text reads: the ones the last one read, then the ones this one names. The whole of a
 * document covers its parts. Past the limit the oldest that this one doesn't name are let go; more than the limit comes
 * back only when the sentence names that many itself.
 */
export function readsOf(s: Sentence, kept: readonly NamedRead[] = []): NamedRead[] {
  const named = chipsOf(s, "document").flatMap((c): NamedRead[] => (c.id ? [{ id: c.id, name: c.label, part: c.part }] : []));
  const all = [...kept, ...named.filter((n) => !kept.some((k) => sameRead(k, n)))];
  const whole = all.filter((r) => r.part === null || !all.some((w) => w.id === r.id && w.part === null));
  const spare = whole.filter((r) => !named.some((n) => sameRead(n, r))).slice(0, Math.max(0, whole.length - READS_LIMIT));
  return whole.filter((r) => !spare.includes(r));
}
