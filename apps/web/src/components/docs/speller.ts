import { LEGAL_WORDS, MAX_SUGGESTIONS, spellForm, spellKey } from "@spector/core/docs";
import { useSyncExternalStore } from "react";
import type { SpellReply, SpellRequest } from "./spell-service";

/*
 * The page's side of spelling (M4 Task 18): one checker a tab, shared by every document opened in it,
 * so the dictionary loads once. It asks the worker about words it hasn't heard of, in batches, and
 * remembers each answer; the editor's spelling plugin (extensions/spelling.ts) underlines from what's
 * remembered, and hears when there's more. It holds the firm's dictionary as last heard
 * (GET /api/docs/firm-words) for the Firm dictionary dialog, and tells the worker of a word added or
 * taken out here.
 */

/** The firm's dictionary: its words, and whether this person may take them out (owners and admins). */
export interface FirmWords {
  words: readonly string[];
  removable: boolean;
}

/**
 * What changed: words now known (`checked`); a word that's now right wherever it's underlined
 * (`forget`, by its key); or anything at all (`refresh`), after a word went out of the firm's dictionary.
 */
export type SpellerChange = { checked: true } | { forget: string } | { refresh: true };

export type SpellerStatus = "loading" | "ready" | "failed";

/** A worker as the speller uses one, so a test can stand in for it. */
export interface SpellPort {
  postMessage(request: SpellRequest): void;
  onmessage: ((event: MessageEvent<SpellReply>) => void) | null;
  /** The worker's script couldn't load or threw (an old tab after a deploy, say). */
  onerror?: ((event: Event) => void) | null;
  terminate(): void;
}

export class Speller {
  status: SpellerStatus = "loading";
  firm: FirmWords = { words: [], removable: false };
  private readonly port: SpellPort;
  /** Each word heard of, as asked (a plain apostrophe), and whether it's misspelled. */
  private readonly verdicts = new Map<string, boolean>();
  private readonly asked = new Set<string>();
  private batch: string[] = [];
  private nextId = 1;
  private readonly answers = new Map<number, (reply: SpellReply) => void>();
  private readonly listeners = new Set<(change: SpellerChange) => void>();
  private readonly firmListeners = new Set<() => void>();
  /**
   * Counts changes to the firm's words sent to the worker. An answer to a check sent before the latest one
   * may be wrong about a firm word (the worker read it first), so it's thrown away and its words asked again.
   */
  private firmChanges = 0;

  constructor(port: SpellPort, dictionaryUrl: string) {
    this.port = port;
    port.onmessage = (event) => this.hear(event.data);
    port.onerror = () => this.hear({ type: "failed" });
    port.postMessage({ type: "init", url: dictionaryUrl, words: LEGAL_WORDS });
  }

  /** Whether `word` is misspelled; undefined until the worker has said, and never when it can't. */
  isWrong(word: string): boolean | undefined {
    return this.status === "failed" ? false : this.verdicts.get(spellForm(word));
  }

  /** Asks about the words not yet heard of; listeners hear `checked` when the answers come. */
  ask(words: Iterable<string>): void {
    if (this.status === "failed") return;
    const first = this.batch.length === 0;
    for (const word of words) {
      const w = spellForm(word);
      if (this.verdicts.has(w) || this.asked.has(w)) continue;
      this.asked.add(w);
      this.batch.push(w);
    }
    if (first && this.batch.length > 0) queueMicrotask(() => this.send());
  }

  /** At most five corrections for `word`, best first; none when the dictionary couldn't load. */
  suggest(word: string): Promise<string[]> {
    if (this.status === "failed") return Promise.resolve([]);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.answers.set(id, (reply) => resolve(reply.type === "suggested" ? reply.suggestions : []));
      this.port.postMessage({ type: "suggest", id, word, limit: MAX_SUGGESTIONS });
    });
  }

  /** The firm's dictionary as the page heard it: the worker hears what's new in it, and what somebody took out. */
  setFirm(firm: FirmWords): void {
    const had = new Set(this.firm.words.map(spellKey));
    const has = new Set(firm.words.map(spellKey));
    const added = firm.words.filter((w) => !had.has(spellKey(w)));
    const removed = this.firm.words.filter((w) => !has.has(spellKey(w)));
    this.firm = { words: sortWords(firm.words), removable: firm.removable };
    if (added.length > 0) {
      this.firmChanges++;
      this.port.postMessage({ type: "add", words: added });
      for (const word of added) this.forget(word);
    }
    if (removed.length > 0) this.checkAgain(removed);
    this.firmChanged();
  }

  /** A word added to the firm's dictionary here: right from now on, in every document open here. */
  addFirmWord(word: string): void {
    if (this.firm.words.some((w) => spellKey(w) === spellKey(word))) return;
    this.firm = { ...this.firm, words: sortWords([...this.firm.words, word]) };
    this.firmChanges++;
    this.port.postMessage({ type: "add", words: [word] });
    this.forget(word);
    this.firmChanged();
  }

  /** A word taken out of the firm's dictionary here: checked again wherever it is. */
  removeFirmWord(word: string): void {
    const key = spellKey(word);
    this.firm = { ...this.firm, words: this.firm.words.filter((w) => spellKey(w) !== key) };
    this.checkAgain([word]);
    this.firmChanged();
  }

  /** Words out of the firm's dictionary: the worker lets them go, and they're checked again wherever they are. */
  private checkAgain(words: readonly string[]) {
    this.firmChanges++;
    this.port.postMessage({ type: "remove", words });
    const keys = new Set(words.flatMap((w) => [spellKey(w), `${spellKey(w)}'s`]));
    for (const w of [...this.verdicts.keys()]) if (keys.has(spellKey(w))) this.verdicts.delete(w);
    this.emit({ refresh: true });
  }

  subscribe(listener: (change: SpellerChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** For the Firm dictionary dialog: hears when the firm's words change. */
  subscribeFirm(listener: () => void): () => void {
    this.firmListeners.add(listener);
    return () => this.firmListeners.delete(listener);
  }

  private send() {
    const words = this.batch;
    this.batch = [];
    const id = this.nextId++;
    const firmChanges = this.firmChanges;
    this.answers.set(id, (reply) => {
      const stale = firmChanges !== this.firmChanges && this.status !== "failed";
      const wrong = new Set(reply.type === "checked" ? reply.wrong : []);
      for (const w of words) {
        this.asked.delete(w);
        if (!stale) this.verdicts.set(w, wrong.has(w));
      }
      // Stale: the paragraphs waiting on these words ask again, after the firm's change.
      this.emit({ checked: true });
    });
    this.port.postMessage({ type: "check", id, words });
  }

  private hear(reply: SpellReply) {
    if (reply.type === "ready") {
      this.status = "ready";
      return;
    }
    if (reply.type === "failed") {
      // No dictionary, or no worker: nothing is underlined, paragraphs waiting on an answer are done, and
      // questions not yet answered get nothing.
      if (this.status === "failed") return;
      this.status = "failed";
      const waiting = [...this.answers.values()];
      this.answers.clear();
      for (const answer of waiting) answer(reply);
      this.emit({ checked: true });
      return;
    }
    const answer = this.answers.get(reply.id);
    this.answers.delete(reply.id);
    answer?.(reply);
  }

  /** A word, and its possessive, are right now: what's remembered of them goes. */
  private forget(word: string) {
    const key = spellKey(word);
    for (const [w, wrong] of this.verdicts)
      if (wrong && (spellKey(w) === key || spellKey(w) === `${key}'s`)) this.verdicts.delete(w);
    this.emit({ forget: key });
    this.emit({ forget: `${key}'s` });
  }

  private emit(change: SpellerChange) {
    for (const listener of this.listeners) listener(change);
  }

  private firmChanged() {
    for (const listener of this.firmListeners) listener();
  }
}

const sortWords = (words: readonly string[]) =>
  [...words].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

let shared: Speller | null = null;

/**
 * The tab's speller, made the first time spelling is on in a document; null where there are no
 * workers (a test's DOM, a very old browser), and nothing is underlined.
 */
export function tabSpeller(): Speller | null {
  if (shared) return shared;
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  const worker = new Worker(new URL("./spell-worker.ts", import.meta.url), { type: "module" });
  shared = new Speller(worker as unknown as SpellPort, `${window.location.origin}/spelling/en-US`);
  return shared;
}

const unchanging = () => () => {};

/**
 * The tab's speller for a component, made the first time `wanted` is true (spelling is on, or the Firm
 * dictionary is open); null before, on the server, and where there are no workers.
 */
export function useTabSpeller(wanted: boolean): Speller | null {
  return useSyncExternalStore(
    unchanging,
    () => (wanted ? tabSpeller() : shared),
    () => null,
  );
}

/**
 * Hears the firm's dictionary from the server, as each document opens; without it, only the legal and US
 * English words count.
 */
export async function loadFirmWords(speller: Speller): Promise<void> {
  try {
    const response = await fetch("/api/docs/firm-words", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as { words?: unknown; removable?: unknown };
    if (!Array.isArray(body.words)) return;
    speller.setFirm({
      words: body.words.filter((w): w is string => typeof w === "string"),
      removable: body.removable === true,
    });
  } catch {
    // Offline, or the session ended: the firm's words come with the next document opened.
  }
}
