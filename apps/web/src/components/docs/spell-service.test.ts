import { describe, expect, it, vi } from "vitest";
import { spellService, spellWorker, type SpellReply } from "./spell-service";

/*
 * The spelling worker's checker, with a tiny Hunspell dictionary: four words and a plural rule. What
 * the page asks it and what it answers, the words it's lent on top, and what happens when its
 * dictionary can't be had.
 */

const AFF = ["SET UTF-8", "TRY esianrtolcdugmphbyfvkwz'", "SFX S Y 1", "SFX S 0 s ."].join("\n");
const DIC = ["5", "notice/S", "cure", "client/S", "the", "default/S"].join("\n");

describe("the checker", () => {
  it("says which words are misspelled, plurals and possessives included", () => {
    const s = spellService(AFF, DIC);
    expect(
      s.check(["the", "notice", "notices", "cure", "client's", "client’s", "teh", "cures"]),
    ).toEqual(["teh", "cures"]);
  });

  it("suggests corrections, best first, as the word wrote its apostrophes", () => {
    const s = spellService(AFF, DIC);
    expect(s.suggest("notise", 5)).toEqual(["notice"]);
    expect(s.suggest("clients’s", 5).every((w) => !w.includes("'"))).toBe(true);
    expect(s.suggest("defualt", 1)).toEqual(["default"]);
  });

  it("takes the legal words for good, and the firm's until they're taken out", () => {
    const s = spellService(AFF, DIC);
    s.add(["estoppel"]);
    s.addFirm(["Okafor", "estoppel", "notice"]);
    expect(s.check(["estoppel", "Okafor", "Okafor's", "okafor"])).toEqual(["okafor"]);
    s.removeFirm(["Okafor", "estoppel", "notice"]);
    // The firm's own word goes; the legal word and the dictionary's stay.
    expect(s.check(["Okafor", "estoppel", "notice"])).toEqual(["Okafor"]);
  });
});

describe("the worker", () => {
  const start = (load = vi.fn(async () => ({ aff: AFF, dic: DIC }))) => {
    const replies: SpellReply[] = [];
    const answer = spellWorker((r) => replies.push(r), load);
    return { replies, answer, load };
  };

  it("loads the dictionary once, then answers in the order it was asked", async () => {
    const { replies, answer, load } = start();
    const init = answer({ type: "init", url: "/spelling/en-US", words: ["estoppel"] });
    void answer({ type: "init", url: "/spelling/en-US", words: [] });
    const asked = [
      answer({ type: "add", words: ["Okafor"] }),
      answer({ type: "check", id: 1, words: ["estoppel", "Okafor", "teh"] }),
      answer({ type: "suggest", id: 2, word: "notise", limit: 5 }),
    ];
    await init;
    await Promise.all(asked);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("/spelling/en-US");
    expect(replies).toEqual([
      { type: "ready" },
      { type: "checked", id: 1, wrong: ["teh"] },
      { type: "suggested", id: 2, suggestions: ["notice"] },
    ]);
  });

  it("takes a word out of the firm's again", async () => {
    const { replies, answer } = start();
    await answer({ type: "init", url: "/spelling/en-US", words: [] });
    await answer({ type: "add", words: ["Okafor"] });
    await answer({ type: "remove", words: ["Okafor"] });
    await answer({ type: "check", id: 3, words: ["Okafor"] });
    expect(replies.at(-1)).toEqual({ type: "checked", id: 3, wrong: ["Okafor"] });
  });

  it("finds nothing wrong, and says it failed once, when the dictionary can't be had", async () => {
    const { replies, answer } = start(vi.fn(async () => Promise.reject(new Error("offline"))));
    await answer({ type: "init", url: "/spelling/en-US", words: [] });
    await answer({ type: "check", id: 4, words: ["teh"] });
    await answer({ type: "suggest", id: 5, word: "teh", limit: 5 });
    expect(replies).toEqual([
      { type: "failed" },
      { type: "checked", id: 4, wrong: [] },
      { type: "suggested", id: 5, suggestions: [] },
    ]);
  });
  it("says it failed, too, when the dictionary comes but can't be read", async () => {
    const unreadable = {
      get aff(): string {
        throw new Error("not a dictionary");
      },
      dic: "",
    };
    const { replies, answer } = start(vi.fn(async () => unreadable));
    await answer({ type: "init", url: "/spelling/en-US", words: [] });
    await answer({ type: "check", id: 6, words: ["teh"] });
    expect(replies).toEqual([{ type: "failed" }, { type: "checked", id: 6, wrong: [] }]);
  });
});
