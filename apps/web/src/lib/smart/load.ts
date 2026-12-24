import type { NameEntry } from "./names";

/*
 * What the box asks the server for: the names a member may see (once, then kept while the page is open), what is
 * typed after an @ when there are more than fit, and a document's text when one is sent. Read as the member, so what
 * is behind a wall never arrives.
 */

export interface ComposerNames {
  entries: NameEntry[];
  /** There are more than were sent: the @ list also asks the server. */
  more: boolean;
  /** The words of those names that are ordinary ones too ("superior", "injury"): said alone, they are only words. */
  ordinary: string[];
  /** The clock their calendar runs on: "Friday at 10" is read against it. */
  timeZone: string;
  /** Ids of the tools the firm has connected (components/integrations). */
  connected: string[];
  /** They see billing, so an invoice can be started. */
  invoices: boolean;
}

/** One part of a document, by its heading: where its text starts and ends. */
export interface DocumentPart {
  title: string;
  level: number;
  from: number;
  to: number;
}

export interface ComposerDocument {
  id: string;
  title: string;
  text: string;
  words: number;
  parts: DocumentPart[];
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

async function read<T>(url: string, signal: AbortSignal | undefined, fetchImpl: FetchLike): Promise<T | null> {
  try {
    const res = await fetchImpl(url, { signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const go: FetchLike = (url, init) => fetch(url, init);

/** Everything the member may name, or null when it couldn't be read (the box then has no chips, and still works). */
export const loadNames = (signal?: AbortSignal, fetchImpl: FetchLike = go) => read<ComposerNames>("/api/composer/names", signal, fetchImpl);

/** The names that hold what's typed after an @. */
export async function searchNames(q: string, signal?: AbortSignal, fetchImpl: FetchLike = go): Promise<NameEntry[] | null> {
  return (await read<{ entries: NameEntry[] }>(`/api/composer/names?q=${encodeURIComponent(q)}`, signal, fetchImpl))?.entries ?? null;
}

/** A document's text, to send with a question; null when it can't be read (gone, or behind a wall). */
export const loadDocument = (id: string, signal?: AbortSignal, fetchImpl: FetchLike = go) => read<ComposerDocument>(`/api/composer/documents/${encodeURIComponent(id)}`, signal, fetchImpl);

/** The text of one part, or the whole when it isn't there any more. */
export function partOf(doc: ComposerDocument, part: string | null): string {
  const p = part === null ? undefined : doc.parts.find((x) => x.title === part);
  return p ? doc.text.slice(p.from, p.to) : doc.text;
}
