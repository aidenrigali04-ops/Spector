import { describe, expect, it } from "vitest";
import { withReaction } from "./reactions";

describe("withReaction", () => {
  const held = [{ emoji: "👍", users: ["sam"] }];
  it("adds a person to an emoji, or the emoji after the others", () => {
    expect(withReaction(held, "👍", "me", true)).toEqual([{ emoji: "👍", users: ["sam", "me"] }]);
    expect(withReaction(held, "👀", "me", true)).toEqual([...held, { emoji: "👀", users: ["me"] }]);
    expect(withReaction(withReaction(held, "👍", "me", true), "👍", "me", true)).toEqual([{ emoji: "👍", users: ["sam", "me"] }]);
  });
  it("takes a person off, and the emoji with its last", () => {
    expect(withReaction([{ emoji: "👍", users: ["sam", "me"] }], "👍", "me", false)).toEqual(held);
    expect(withReaction([{ emoji: "👍", users: ["me"] }], "👍", "me", false)).toEqual([]);
    expect(withReaction(held, "👀", "me", false)).toEqual(held);
  });
});
