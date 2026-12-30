/**
 * "Add to client context": where a selection says it came from, checked on the server. Browser-safe (no
 * server imports); the action supplies the readers.
 */

import { quotedWordCount, sourceWords } from "@spector/core";

export type SelectionSourceKind = "case" | "check" | "chat";

export interface SelectionSourceRef {
  kind: SelectionSourceKind;
  ref: string;
  title: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;
const CL_HOST = "www.courtlistener.com";

/** The check run or chat id in an internal path, or null when the path isn't one. */
function internalId(kind: "check" | "chat", ref: string): string | null {
  const m = (kind === "check" ? /^\/checks\/([^/?#]+)$/ : /^\/chats\/([^/?#]+)$/).exec(ref);
  const id = m?.[1];
  if (!id) return null;
  return (kind === "check" ? RUN_ID : UUID).test(id) ? id : null;
}

/**
 * Whether `ref` is allowed for its kind: a case's is an https link on CourtListener; a check's is
 * `/checks/<run id>` and a chat's `/chats/<uuid>`, paths inside Spector. Nothing else (no other host, no
 * `javascript:`), so a later link built from it can't go anywhere else.
 */
export function refAllowed(source: Pick<SelectionSourceRef, "kind" | "ref">): boolean {
  if (source.kind === "case") {
    try {
      const url = new URL(source.ref);
      return (
        url.protocol === "https:" &&
        url.hostname === CL_HOST &&
        url.username === "" &&
        url.password === ""
      );
    } catch {
      return false;
    }
  }
  return internalId(source.kind, source.ref) !== null;
}

/** The texts a selection may be checked against; each answers null when the member can't read it. */
export interface SourceTexts {
  /** A chat's stored messages, as the member can read them. */
  chat(id: string): Promise<unknown[] | null>;
  /** A check run's stored events, as the member can read them. */
  check(id: string): Promise<unknown[] | null>;
  /** A CourtListener opinion's full text, by cluster id. */
  opinion(clusterId: number): Promise<string | null>;
}

/** Every string inside a stored message or event, in order. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) strings(v, out);
  return out;
}

/** A quote has four words or twenty characters: "the" is in every opinion, and says nothing about this one. */
const isQuotable = (text: string) => quotedWordCount(text) >= 4 || text.trim().length >= 20;

function foundIn(text: string, stored: readonly string[]): boolean {
  if (!isQuotable(text)) return false;
  // One field, or a selection that runs across fields shown one after another.
  return [...stored, stored.join(" ")].some((s) => sourceWords(s, text, { anyCase: true }) !== null);
}

/**
 * Whether `text` appears word for word (spacing and curly quotes aside) in the source it claims: the
 * chat's stored answers, the check run's stored results, or the CourtListener opinion the link names. A
 * link with no opinion id (the overruled-decisions table's) can't be checked, so it is false, and so is a
 * selection too short to be a quote (`isQuotable`) or that starts or ends inside a word.
 */
export async function textInSource(
  text: string,
  source: SelectionSourceRef,
  texts: SourceTexts,
): Promise<boolean> {
  if (!refAllowed(source)) return false;
  if (source.kind === "case") {
    const cluster = /^\/opinion\/(\d+)\//.exec(new URL(source.ref).pathname)?.[1];
    if (!cluster) return false;
    const opinion = await texts.opinion(Number(cluster));
    return opinion !== null && foundIn(text, [opinion]);
  }
  const id = internalId(source.kind, source.ref)!;
  const stored = source.kind === "chat" ? await texts.chat(id) : await texts.check(id);
  return stored !== null && foundIn(text, strings(stored));
}
