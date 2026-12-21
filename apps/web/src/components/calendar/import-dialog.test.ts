import { describe, expect, it } from "vitest";
import { importedText } from "./import-dialog";

describe("the toast after an import", () => {
  it("counts what came and what was already there", () => {
    expect(importedText({ imported: 1, already: 0 })).toBe("Imported 1 event");
    expect(importedText({ imported: 12, already: 3 })).toBe("Imported 12 events. 3 were already there.");
    expect(importedText({ imported: 2, already: 1 })).toBe("Imported 2 events. 1 was already there.");
    expect(importedText({ imported: 0, already: 4 })).toBe("Nothing new: all 4 events were already there.");
    expect(importedText({ imported: 0, already: 1 })).toBe("Nothing new: the event was already there.");
    expect(importedText({ imported: 0, already: 0 })).toBe("Nothing was imported.");
  });
});
