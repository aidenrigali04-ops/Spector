import { BrainError, publicErrorMessage } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { canReadAgain, COULD_NOT_READ, COULD_NOT_START, DECLINED_PAGE, PAGES_LEFT, SPENDING_LIMIT } from "./record-reasons";

/** Which records offer Try again: ones that failed for something that may have passed, not for what the file is. */
describe("canReadAgain", () => {
  it("is yes for what may have passed, in today's words and the ones stored before them", () => {
    for (const said of [
      COULD_NOT_READ,
      COULD_NOT_START,
      SPENDING_LIMIT,
      publicErrorMessage(new BrainError("no key", "config")),
      publicErrorMessage(new BrainError("busy", "provider")),
      publicErrorMessage(new BrainError("cap", "spend_cap")),
      "Spector couldn't read this record. Remove it and add it again.",
      "Spector couldn't start reading this record. Remove it and add it again.",
    ])
      expect(canReadAgain(said), said).toBe(true);
  });

  it("is no for the file's own fault, which a second reading finds again", () => {
    for (const said of [
      null,
      "",
      "The file is not a readable PDF.",
      "The uploaded file doesn't match the record that was filed.",
      "The record wasn't found in storage. Remove it and add it again.",
      DECLINED_PAGE,
      PAGES_LEFT,
    ])
      expect(canReadAgain(said), String(said)).toBe(false);
  });
});
