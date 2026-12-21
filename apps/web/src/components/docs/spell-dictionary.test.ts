import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LEGAL_WORDS } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { spellService } from "./spell-service";

/*
 * The dictionary the spelling worker fetches is a copy of dictionary-en's (US English Hunspell, from SCOWL;
 * MIT and BSD, its licence served beside it), kept in public/spelling so the browser can have it. It
 * must stay the package's, byte for byte; and Spector's legal words must each be one it doesn't know.
 */

const PACKAGE = resolve(process.cwd(), "node_modules", "dictionary-en");
const SERVED = resolve(process.cwd(), "public", "spelling");
const read = (path: string) => readFileSync(path);

describe("the served dictionary", () => {
  it("is dictionary-en 4.0.0's, with its licence", () => {
    expect(JSON.parse(read(resolve(PACKAGE, "package.json")).toString()).version).toBe("4.0.0");
    expect(read(resolve(SERVED, "en-US.aff")).equals(read(resolve(PACKAGE, "index.aff")))).toBe(true);
    expect(read(resolve(SERVED, "en-US.dic")).equals(read(resolve(PACKAGE, "index.dic")))).toBe(true);
    expect(read(resolve(SERVED, "LICENSE.txt")).equals(read(resolve(PACKAGE, "license")))).toBe(true);
  });

  it("knows none of the legal words, and with them added knows them all", () => {
    const s = spellService(
      read(resolve(SERVED, "en-US.aff")).toString(),
      read(resolve(SERVED, "en-US.dic")).toString(),
    );
    expect(s.check(LEGAL_WORDS)).toEqual([...LEGAL_WORDS]);
    s.add(LEGAL_WORDS);
    expect(s.check(LEGAL_WORDS)).toEqual([]);
    expect(s.check(["Movant", "movant's", "Okafor"])).toEqual(["Okafor"]);
  }, 60_000);
});
