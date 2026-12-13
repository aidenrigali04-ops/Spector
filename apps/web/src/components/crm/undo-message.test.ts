import { describe, expect, it } from "vitest";
import { partlyUndone } from "./undo-message";

const word = (n: number) => (n === 1 ? "client" : "clients");

describe("partlyUndone", () => {
  it("says nothing more when every record went back", () => {
    expect(partlyUndone("Change undone", { skipped: 0, kept: 0 }, word)).toBe(true);
  });

  it("names records someone has changed since", () => {
    expect(partlyUndone("Change undone", { skipped: 2, kept: 0 }, word)).toBe("Change undone, except 2 clients changed since");
  });

  it("names records that kept the new value because what they held can't be set again, not as changed since", () => {
    expect(partlyUndone("Change undone", { skipped: 0, kept: 1 }, word)).toBe("Change undone, except 1 client whose earlier value can't be set again");
    expect(partlyUndone("Change undone", { skipped: 1, kept: 1_200 }, word)).toBe(
      "Change undone, except 1 client changed since and 1,200 clients whose earlier value can't be set again",
    );
  });
});
