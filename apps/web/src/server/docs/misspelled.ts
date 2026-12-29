import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { LEGAL_WORDS, spellKey } from "@spector/core/docs";
import { spellService, type SpellService } from "@/components/docs/spell-service";
import type { Member } from "@/lib/member";
import { tryAsMember } from "@/server/sql";
import { firmWordsOn } from "./firm-words";

/*
 * Which words are misspelled, on the server: the same dictionary the page underlines by (public/spelling), with
 * Spector's legal words and the firm's own. A proofread asks it which fixes only put a word's spelling right.
 */

/** next.config.ts packs these two with the proofread's route: a deployed site hasn't `public` beside it. */
const file = (ext: "aff" | "dic") => readFile(join(process.cwd(), "public/spelling", `en-US.${ext}`), "utf8");

let dictionary: Promise<SpellService | null> | null = null;
function loaded(): Promise<SpellService | null> {
  dictionary ??= Promise.all([file("aff"), file("dic")])
    .then(([aff, dic]) => {
      const spell = spellService(aff, dic);
      spell.add(LEGAL_WORDS);
      return spell;
    })
    .catch((err: unknown) => {
      dictionary = null;
      console.error("[spector] Couldn't read the dictionary", err);
      return null;
    });
  return dictionary;
}

/**
 * Whether a word is misspelled, in this person's firm. Undefined when the dictionary or the firm's words can't be
 * read: then no word is known to be, and every fix that would have gone by it waits to be looked at.
 */
export async function misspelledFor(member: Member): Promise<((word: string) => boolean) | undefined> {
  const [spell, firm] = await Promise.all([loaded(), tryAsMember(member.userId, (q) => firmWordsOn(q, { firm: { id: member.firmId } }))]);
  if (firm.error) console.error("[spector] The firm's dictionary couldn't be read", firm.error);
  if (!spell || firm.error) return undefined;
  // The dictionary is every firm's: theirs is asked beside it, never added to it.
  const theirs = new Set(firm.data.words.map(spellKey));
  return (word) => !theirs.has(spellKey(word)) && !theirs.has(spellKey(word).replace(/'s$/, "")) && spell.check([word]).length > 0;
}
