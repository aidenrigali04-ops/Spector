import nspell from "nspell";

/*
 * The spelling checker the worker runs (spell-worker.ts), kept apart from the worker so a test can
 * drive it with a tiny dictionary. Hunspell's rules, through nspell, with words added on top: Spector's
 * legal words and the firm's own. A word is asked about with a plain apostrophe; a possessive ("Okafor's")
 * is right when the word it's made from is, as Hunspell's own words already are. Taking a firm word out
 * takes out only what adding it put in: a word the dictionary or the legal words already had stays.
 */

/** What the worker is asked, and what it answers. */
export type SpellRequest =
  /** `words` are Spector's legal words; the firm's come with `add`. */
  | { type: "init"; url: string; words: readonly string[] }
  | { type: "add"; words: readonly string[] }
  | { type: "remove"; words: readonly string[] }
  | { type: "check"; id: number; words: readonly string[] }
  | { type: "suggest"; id: number; word: string; limit: number };

export type SpellReply =
  | { type: "ready" }
  | { type: "failed" }
  | { type: "checked"; id: number; wrong: string[] }
  | { type: "suggested"; id: number; suggestions: string[] };

export interface SpellService {
  /** Adds words for good: Spector's legal words. */
  add(words: readonly string[]): void;
  /** Adds the firm's words, which `remove` may take out again. */
  addFirm(words: readonly string[]): void;
  removeFirm(words: readonly string[]): void;
  /** The words of `words` that are misspelled, in order. */
  check(words: readonly string[]): string[];
  /** At most `limit` corrections for `word`, best first, with its apostrophes as it wrote them. */
  suggest(word: string, limit: number): string[];
}

const plain = (word: string) => word.replace(/’/g, "'");

export function spellService(aff: string, dic: string): SpellService {
  const spell = nspell({ aff, dic });
  const correct = (word: string) => {
    const w = plain(word);
    if (spell.correct(w)) return true;
    const stem = /^(.+)'s$/u.exec(w)?.[1];
    return stem !== undefined && spell.correct(stem);
  };
  // The firm's words adding put in (by key): the ones the checker didn't know already.
  const firm = new Map<string, string>();
  return {
    add(words) {
      for (const word of words) spell.add(plain(word));
    },
    addFirm(words) {
      for (const word of words) {
        const w = plain(word);
        if (firm.has(w.toLowerCase()) || spell.correct(w)) continue;
        spell.add(w);
        firm.set(w.toLowerCase(), w);
      }
    },
    removeFirm(words) {
      for (const word of words) {
        const key = plain(word).toLowerCase();
        const added = firm.get(key);
        if (added === undefined) continue;
        spell.remove(added);
        firm.delete(key);
      }
    },
    check: (words) => words.filter((w) => !correct(w)),
    suggest(word, limit) {
      const curly = word.includes("’");
      return spell
        .suggest(plain(word))
        .slice(0, limit)
        .map((s) => (curly ? s.replace(/'/g, "’") : s));
    },
  };
}

/**
 * The worker's side of the conversation: `post` answers, `load` fetches the dictionary's two files from
 * the address `init` names. Questions that come after `init` but before the dictionary is in wait for it;
 * if it can't be had, every question is answered with nothing found, and `failed` says so once.
 */
export function spellWorker(
  post: (reply: SpellReply) => void,
  load: (url: string) => Promise<{ aff: string; dic: string }>,
): (request: SpellRequest) => Promise<void> {
  let service: Promise<SpellService | null> | null = null;
  const pending: string[][] = [];
  return async (request) => {
    if (request.type === "init") {
      // A dictionary that can't be fetched, or can't be read, is the same failure.
      service ??= load(request.url)
        .then(({ aff, dic }) => {
          const s = spellService(aff, dic);
          s.add(request.words);
          for (const words of pending.splice(0)) s.addFirm(words);
          post({ type: "ready" });
          return s;
        })
        .catch(() => {
          post({ type: "failed" });
          return null;
        });
      return;
    }
    if (!service) {
      // Asked before init, which Spector's own page never does: words are kept for the dictionary, and a
      // question is answered with nothing found.
      if (request.type === "add") pending.push([...request.words]);
      else if (request.type === "remove") return;
      else if (request.type === "check") post({ type: "checked", id: request.id, wrong: [] });
      else post({ type: "suggested", id: request.id, suggestions: [] });
      return;
    }
    const s = await service;
    if (request.type === "add") s?.addFirm(request.words);
    else if (request.type === "remove") s?.removeFirm(request.words);
    else if (request.type === "check")
      post({ type: "checked", id: request.id, wrong: s ? s.check(request.words) : [] });
    else
      post({
        type: "suggested",
        id: request.id,
        suggestions: s ? s.suggest(request.word, request.limit) : [],
      });
  };
}
