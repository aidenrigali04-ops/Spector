import { describe, expect, it } from "vitest";
import { EMOJI, emojiByCode, isKnownEmoji, quickReactions, reactionShortcut, searchEmoji, withTone } from "./emoji";

describe("skin tones", () => {
  it("go on emoji that take one, and Spector knows the result", () => {
    expect(withTone("👍", 3)).toBe("👍🏽");
    expect(withTone("👍", 0)).toBe("👍");
    expect(withTone("✅", 3)).toBe("✅");
    expect(isKnownEmoji("👍🏽")).toBe(true);
    expect(isKnownEmoji("✅🏽")).toBe(false);
    expect(isKnownEmoji("🏽")).toBe(false);
  });
});

describe("emoji", () => {
  it("has unique codes and characters", () => {
    expect(new Set(EMOJI.map((e) => e.code)).size).toBe(EMOJI.length);
    expect(new Set(EMOJI.map((e) => e.char)).size).toBe(EMOJI.length);
  });
  it("finds by code, word and alias", () => {
    expect(emojiByCode(":+1:")?.char).toBe("👍");
    expect(searchEmoji("tad")[0]?.code).toBe("tada");
    expect(searchEmoji("law").map((e) => e.code)).toContain("scales");
    expect(searchEmoji("check").map((e) => e.code)).toContain("white_check_mark");
  });
  it("reads +:emoji: only when it is the whole message", () => {
    expect(reactionShortcut("+:eyes:")?.char).toBe("👀");
    expect(reactionShortcut("ok +:eyes:")).toBeNull();
    expect(reactionShortcut("+:not_an_emoji:")).toBeNull();
  });
  it("leads quick reactions with recent ones", () => {
    expect(quickReactions(["🔥", "nope"])).toEqual(["🔥", "✅", "👀"]);
    expect(quickReactions([])).toEqual(["✅", "👀", "🙌"]);
    expect(isKnownEmoji("<b>")).toBe(false);
  });
});
