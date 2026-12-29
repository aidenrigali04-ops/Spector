import "server-only";
import type { RecordLink } from "@spector/core";
import { recordFieldOf, type BlankValue, type DocBlank } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import type { EditorDoc } from "./queries";
import { mergeValuesOn, type MergeReader } from "./templates";

/*
 * Smart fill (Slice 8): the blanks a document's own client and matter answer on their pages (the client's name, the
 * matter's number), with no model. They're the values a template's merge fields fill from, read as the signed-in
 * person. The rest go to the firm's records (api/docs/[id]/fill).
 */

/** Where a field's value is kept, to open; null for the firm's own, and for today's date. */
function linkOf(key: string, { client, matter }: Pick<EditorDoc, "client" | "matter">): RecordLink | null {
  const [group] = key.split(".");
  const ofClient = { of: `Client ${client.name}`, href: `/clients/${client.id}` };
  if (group === "Client") return { kind: "client", title: client.name, ...ofClient };
  if (group === "Contact") return { kind: "contacts", title: `People at ${client.name}`, ...ofClient };
  if (group !== "Matter" || !matter) return null;
  const called = `Matter ${[matter.number, matter.title].filter(Boolean).join(" ")}`;
  return { kind: "matter", title: called, of: called, href: `/matters/${matter.id}` };
}

/** For each blank, the value its client's or matter's page has; null for one that no page answers. */
export async function fromPagesOn(q: Queryable, reader: MergeReader, doc: Pick<EditorDoc, "client" | "matter">, blanks: readonly DocBlank[]): Promise<(BlankValue | null)[]> {
  const keys = blanks.map(recordFieldOf);
  if (!keys.some(Boolean)) return blanks.map(() => null);
  const values = await mergeValuesOn(q, reader, doc.client.id, doc.matter?.id ?? null);
  return keys.map((key, i) => {
    if (!key || !values[key]) return null;
    // Not one to fill unread: which day it's to say, and whose firm "[Firm name]" is, only the document tells.
    const look = key === "Agreement.Date" ? "Today's date" : !blanks[i]!.key && /^(?:Firm|Lawyer)\./.test(key) ? "Your own firm's" : undefined;
    return { text: values[key], from: linkOf(key, doc), also: [], ...(look ? { look } : {}) };
  });
}
