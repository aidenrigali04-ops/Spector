import { describe, expect, it } from "vitest";
import { partlyUndone, restoredText } from "./undo-message";

const word = (n: number) => (n === 1 ? "client" : "clients");

describe("partlyUndone", () => {
  it("says nothing more when every record went back", () => {
    expect(partlyUndone("Change undone", { count: 3, skipped: 0, kept: 0 }, word)).toBe(true);
  });

  it("names records someone has changed since", () => {
    expect(partlyUndone("Change undone", { count: 3, skipped: 2, kept: 0 }, word)).toBe("Change undone, except 2 clients changed since");
  });

  it("names records that kept the new value because what they held can't be set again, not as changed since", () => {
    expect(partlyUndone("Change undone", { count: 3, skipped: 0, kept: 1 }, word)).toBe("Change undone, except 1 client whose earlier value can't be set again");
    expect(partlyUndone("Change undone", { count: 3, skipped: 1, kept: 1_200 }, word)).toBe(
      "Change undone, except 1 client changed since and 1,200 clients whose earlier value can't be set again",
    );
  });

  it("says nothing was undone when no record went back", () => {
    expect(partlyUndone("Change undone", { count: 0, skipped: 1, kept: 0 }, word)).toBe("Nothing was undone: 1 client was changed since");
    expect(partlyUndone("Change undone", { count: 0, skipped: 0, kept: 1 }, word)).toBe("Nothing was undone: 1 client held a value that can't be set again");
    expect(partlyUndone("Change undone", { count: 0, skipped: 2, kept: 3 }, word)).toBe(
      "Nothing was undone: 2 clients were changed since and 3 clients held values that can't be set again",
    );
  });
});

describe("restoredText", () => {
  it("says how many came back, and how many couldn't", () => {
    expect(restoredText({ count: 2, skipped: 0 }, word)).toBe("Restored 2 clients");
    expect(restoredText({ count: 1_200, skipped: 1 }, word)).toBe("Restored 1,200 clients. 1 couldn't be brought back");
    expect(restoredText({ count: 0, skipped: 2 }, word)).toBe("Nothing was restored: 2 clients couldn't be brought back");
  });
});
