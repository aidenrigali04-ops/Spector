import { LEGAL_WORDS } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import type { SpellReply, SpellRequest } from "./spell-service";
import { Speller, type SpellPort, type SpellerChange } from "./speller";

/*
 * The page's speller against a stand-in worker: it starts the worker with the legal words, asks about
 * each new word once, in batches, remembers the answers, and tells the worker and the editors when the
 * firm's dictionary changes. A dictionary that can't load leaves nothing underlined.
 */

class FakePort implements SpellPort {
  readonly sent: SpellRequest[] = [];
  onmessage: ((event: MessageEvent<SpellReply>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  postMessage(request: SpellRequest) {
    this.sent.push(request);
  }
  terminate() {}
  reply(reply: SpellReply) {
    this.onmessage?.({ data: reply } as MessageEvent<SpellReply>);
  }
  /** Answers the last check: these are the misspelled ones. */
  answer(wrong: string[]) {
    const check = this.sent.filter((r) => r.type === "check").at(-1);
    if (check?.type !== "check") throw new Error("nothing asked");
    this.reply({ type: "checked", id: check.id, wrong });
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function start() {
  const port = new FakePort();
  const speller = new Speller(port, "https://spector.example/spelling/en-US");
  const changes: SpellerChange[] = [];
  speller.subscribe((c) => changes.push(c));
  return { port, speller, changes };
}

describe("the speller", () => {
  it("starts the worker with the legal words", () => {
    const { port } = start();
    expect(port.sent[0]).toEqual({
      type: "init",
      url: "https://spector.example/spelling/en-US",
      words: LEGAL_WORDS,
    });
  });

  it("asks about each word once, in one batch, and remembers the answers", async () => {
    const { port, speller, changes } = start();
    speller.ask(["teh", "client", "teh", "client’s"]);
    speller.ask(["client"]);
    expect(speller.isWrong("teh")).toBeUndefined();
    await tick();
    expect(port.sent.filter((r) => r.type === "check")).toEqual([
      { type: "check", id: 1, words: ["teh", "client", "client's"] },
    ]);
    port.answer(["teh"]);
    expect(speller.isWrong("teh")).toBe(true);
    expect(speller.isWrong("client’s")).toBe(false);
    expect(changes).toEqual([{ checked: true }]);
    speller.ask(["teh", "client"]);
    await tick();
    expect(port.sent.filter((r) => r.type === "check")).toHaveLength(1);
  });

  it("gets suggestions from the worker", async () => {
    const { port, speller } = start();
    const found = speller.suggest("indemnfy");
    const ask = port.sent.at(-1);
    expect(ask).toEqual({ type: "suggest", id: 1, word: "indemnfy", limit: 5 });
    port.reply({ type: "suggested", id: 1, suggestions: ["indemnify"] });
    await expect(found).resolves.toEqual(["indemnify"]);
  });

  it("tells the worker and the editors of the firm's words", async () => {
    const { port, speller, changes } = start();
    speller.ask(["Okafor", "Okafor's"]);
    await tick();
    port.answer(["Okafor", "Okafor's"]);
    speller.setFirm({ words: ["Brightwater", "okafor"], removable: true });
    expect(port.sent.at(-1)).toEqual({ type: "add", words: ["Brightwater", "okafor"] });
    expect(speller.isWrong("Okafor")).toBeUndefined();
    expect(speller.isWrong("Okafor's")).toBeUndefined();
    expect(changes).toContainEqual({ forget: "okafor" });
    // The possessive's underline goes with the word's.
    expect(changes).toContainEqual({ forget: "okafor's" });
    expect(speller.firm).toEqual({ words: ["Brightwater", "okafor"], removable: true });
    // Heard again with nothing new: nothing more to the worker.
    const sent = port.sent.length;
    speller.setFirm({ words: ["okafor", "Brightwater"], removable: true });
    expect(port.sent).toHaveLength(sent);

    speller.addFirmWord("Lindqvist");
    expect(port.sent.at(-1)).toEqual({ type: "add", words: ["Lindqvist"] });
    expect(speller.firm.words).toEqual(["Brightwater", "Lindqvist", "okafor"]);
    speller.addFirmWord("LINDQVIST");
    expect(speller.firm.words).toHaveLength(3);

    speller.removeFirmWord("Brightwater");
    expect(port.sent.at(-1)).toEqual({ type: "remove", words: ["Brightwater"] });
    expect(speller.firm.words).toEqual(["Lindqvist", "okafor"]);
    expect(changes.at(-1)).toEqual({ refresh: true });
  });

  it("hears of a word another admin took out, with the next document opened", async () => {
    const { port, speller, changes } = start();
    speller.setFirm({ words: ["Okafor", "Brightwater"], removable: false });
    speller.ask(["Okafor", "Okafor's", "Brightwater"]);
    await tick();
    port.answer([]);
    expect(speller.isWrong("Okafor")).toBe(false);
    speller.setFirm({ words: ["Brightwater"], removable: false });
    expect(port.sent.at(-1)).toEqual({ type: "remove", words: ["Okafor"] });
    expect(speller.isWrong("Okafor")).toBeUndefined();
    expect(speller.isWrong("Okafor's")).toBeUndefined();
    expect(speller.isWrong("Brightwater")).toBe(false);
    expect(changes.at(-1)).toEqual({ refresh: true });
  });

  it("underlines nothing when the dictionary can't load", async () => {
    const { port, speller, changes } = start();
    speller.ask(["teh"]);
    await tick();
    port.reply({ type: "failed" });
    expect(speller.status).toBe("failed");
    expect(speller.isWrong("teh")).toBe(false);
    expect(changes).toContainEqual({ checked: true });
    await expect(speller.suggest("teh")).resolves.toEqual([]);
  });
  it("asks again about words checked before the firm's words came, so a firm word isn't left underlined", async () => {
    const { port, speller, changes } = start();
    // The first paragraph is asked about while the firm's words are still on their way…
    speller.ask(["Okafor", "teh"]);
    await tick();
    // …they arrive before the worker answers, and the worker answers the check it read first.
    speller.setFirm({ words: ["Okafor"], removable: false });
    port.answer(["Okafor", "teh"]);
    expect(speller.isWrong("Okafor")).toBeUndefined();
    expect(speller.isWrong("teh")).toBeUndefined();
    expect(changes.at(-1)).toEqual({ checked: true });
    // Asked again, after the firm's words in the worker's queue: now it's right.
    speller.ask(["Okafor", "teh"]);
    await tick();
    const sent = port.sent.map((r) => r.type);
    expect(sent.slice(sent.indexOf("add"))).toEqual(["add", "check"]);
    port.answer(["teh"]);
    expect(speller.isWrong("Okafor")).toBe(false);
    expect(speller.isWrong("teh")).toBe(true);
  });

  it("gives up when the worker itself fails: nothing underlined, questions answered with nothing", async () => {
    const { port, speller, changes } = start();
    speller.ask(["teh"]);
    await tick();
    const suggestions = speller.suggest("teh");
    port.onerror?.(new Event("error"));
    expect(speller.status).toBe("failed");
    expect(speller.isWrong("teh")).toBe(false);
    await expect(suggestions).resolves.toEqual([]);
    expect(changes.at(-1)).toEqual({ checked: true });
  });
});
