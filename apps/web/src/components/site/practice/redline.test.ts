import { describe, expect, it } from "vitest";
import { accept, FIRST, LONGEST, reject, status, tidy, type, undo } from "./redline";

describe("the headline's redline", () => {
  it("puts the suggestion in when it's accepted, and says so", () => {
    const r = accept(FIRST);
    expect(r).toMatchObject({ has: { id: 2, text: "closes" }, takes: null, last: "accepted" });
    expect(status(r)).toBe("Accepted. It closes the deal.");
  });

  it("leaves the word alone when the suggestion is rejected", () => {
    const r = reject(FIRST);
    expect(r.has).toEqual(FIRST.has);
    expect(status(r)).toBe("Rejected. It still kills the deal.");
  });

  it("goes back to the suggestion, whatever was done with it", () => {
    expect(undo(accept(FIRST))).toEqual(FIRST);
    expect(undo(reject(FIRST))).toEqual(FIRST);
    expect(undo(FIRST)).toEqual(FIRST);
  });

  it("starts a new suggestion on the first letter after the last one was settled", () => {
    const r = type(accept(FIRST), "w");
    expect(r).toMatchObject({ has: { text: "closes" }, takes: { text: "w" }, last: null });
    expect(r.takes!.id).not.toBe(r.has.id);
    expect(type(r, "wins").takes).toEqual({ id: r.takes!.id, text: "wins" });
    // Nothing typed, nothing suggested.
    expect(type(accept(FIRST), " ")).toMatchObject({ takes: null, last: "accepted" });
  });

  it("never gives two words on the page the same id", () => {
    const r = type(reject(FIRST), "saves");
    expect(new Set([FIRST.takes!.id, r.has.id, r.takes!.id]).size).toBe(3);
  });

  it("can't accept an empty suggestion, and asks for the word", () => {
    const empty = type(FIRST, "");
    expect(accept(empty)).toBe(empty);
    expect(status(empty)).toBe("Type the word that should replace “kills”.");
    // Taking the word out is not the same as turning the suggestion down.
    expect(empty.takes).not.toBeNull();
  });

  it("keeps to words that fit the line", () => {
    expect(tidy("  <b>saves</b> 100%")).toBe("bsavesb ");
    expect(tidy("renegotiates forever")).toHaveLength(LONGEST);
    expect(tidy("doesn’t kill")).toBe("doesn’t kill");
    expect(accept(type(FIRST, "wins ")).has.text).toBe("wins");
  });
});
