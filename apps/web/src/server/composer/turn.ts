import "server-only";
import type { ConversationContext } from "@spector/brain";
import { isUuid, type Actor, type Queryable, type SpectorDb } from "@spector/db";
import type { Turn } from "@/lib/chat-server";
import { partOf } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";
import { sentWith, type NamedRead, type SentChip } from "@/lib/smart/sent";
import { UPLOAD_LIMIT_BYTES } from "@/lib/run-ui";
import { composerDocumentOn } from "./document";
import { composerNamesOn } from "./names";

/*
 * What a question names, read again on the server as the member who sent it: the firm's documents it reads, and who
 * and what its other names are. The box only says which. A document they can't open is never read, a name they can't see
 * is left as the words it stands on, and neither says more than that it isn't there.
 */

export const TOO_LONG_TOGETHER_COPY = "Those documents are too long to read together. Take one out, or open its chip and choose one part.";
export const cantReadCopy = (name: string) => `${name} can’t be read any more. Take it out, then ask again.`;
export const emptyDocumentCopy = (name: string) => `${name} has no text to read yet.`;

type Named = NonNullable<ConversationContext["named"]>;
export type NamedInTurn =
  /** `turn`: the same question, holding only the names and documents the member may see. */
  { ok: true; turn: Turn; documents: { name: string; text: string }[]; named: Named } | { ok: false; status: number; message: string };

const bytes = (s: string) => new TextEncoder().encode(s).byteLength;

export async function namedInTurn(db: SpectorDb, member: Actor, turn: Turn): Promise<NamedInTurn> {
  const { chips = [], reads = [], ...rest } = turn;
  if (chips.length === 0 && reads.length === 0) return { ok: true, turn: rest, documents: [], named: [] };
  return db.asMember(member.userId, async (q): Promise<NamedInTurn> => {
    const read = await documentsOn(q, member.firmId, reads, bytes(turn.text) + bytes(turn.document?.text ?? ""));
    if (!read.ok) return read;
    const names = await namesOn(q, member, turn.text, chips, new Set(read.reads.map((r) => r.id)));
    return { ok: true, turn: { ...rest, ...sentWith({ chips: names.chips, reads: read.reads }) }, documents: read.documents, named: names.named };
  });
}

/** The documents to read, by the name and with the text they have now. `size`: what the question already holds. */
async function documentsOn(q: Queryable, firmId: string, reads: readonly NamedRead[], size: number) {
  const documents: { name: string; text: string }[] = [];
  const kept: NamedRead[] = [];
  // One at a time: they share the member's one connection.
  for (const r of reads) {
    const doc = await composerDocumentOn(q, firmId, r.id);
    if (!doc) return { ok: false as const, status: 404, message: cantReadCopy(r.name) };
    const text = partOf(doc, r.part);
    if (!text.trim()) return { ok: false as const, status: 400, message: emptyDocumentCopy(r.name) };
    size += bytes(text);
    // Up to 4 MB, as a file: the question and everything read with it.
    if (size > UPLOAD_LIMIT_BYTES) return { ok: false as const, status: 413, message: TOO_LONG_TOGETHER_COPY };
    // A part whose heading is gone: the whole of it was read.
    const part = doc.parts.some((p) => p.title === r.part) ? r.part : null;
    const name = part === null ? doc.title : `${doc.title}, ${part}`;
    documents.push({ name, text });
    kept.push({ id: doc.id, name, part });
  }
  return { ok: true as const, documents, reads: kept };
}

const RECORDS: ReadonlySet<SentChip["kind"]> = new Set(["person", "client", "matter", "document"]);

/** The chips that stand where they say, on something the member can see; and what each is, for the answer. */
async function namesOn(q: Queryable, member: Actor, text: string, chips: readonly SentChip[], read: ReadonlySet<string>): Promise<{ chips: SentChip[]; named: Named }> {
  const standing = chips.filter((c) => text.startsWith(c.label, c.at));
  const ids = [...new Set(standing.flatMap((c) => (RECORDS.has(c.kind) && c.id && isUuid(c.id) ? [c.id] : [])))];
  const { entries } = ids.length > 0 ? await composerNamesOn(q, { id: member.userId, firm: { id: member.firmId } }, { ids }) : { entries: [] };
  const kept: SentChip[] = [];
  const named = new Map<string, string>();
  for (const sent of standing) {
    const entry = entries.find((e) => e.kind === sent.kind && e.id === sent.id);
    if (RECORDS.has(sent.kind) && !entry) continue;
    // Who works here is ours to say, whatever was sent.
    const chip: SentChip = { ...sent };
    delete chip.member;
    if (entry?.member) chip.member = true;
    kept.push(chip);
    // A document that is read is there to read; a case is looked up; a chat comes as what was said in it.
    const is = entry ? (entry.kind === "document" && read.has(entry.id) ? null : whatIs(entry)) : chip.date ? `${chip.date}${chip.time ? ` at ${chip.time}` : ""}` : null;
    if (is && !named.has(chip.label)) named.set(chip.label, is);
  }
  return { chips: kept, named: [...named].map(([name, is]) => ({ name, is })) };
}

const spoken = (detail: string) => detail.replaceAll(" · ", ", ");

/** Who or what a record is, in a few words: "Attorney at this firm", "Opposing counsel, Bellhaven contract dispute". */
function whatIs(e: NameEntry): string {
  switch (e.kind) {
    case "person":
      if (e.member) return `${e.detail ?? "a colleague"} at this firm${e.you ? ", and the person asking" : ""}`;
      return e.detail ? spoken(e.detail) : "a contact of this firm";
    case "client":
      return e.opposed ? `${e.opposed.role}, ${e.opposed.matter}` : "a client of this firm";
    case "matter":
      return `matter ${e.number}${e.clientName ? `, for ${e.clientName}` : ""}`;
    default:
      return "a document of this firm that is only named here: its text isn't included";
  }
}
