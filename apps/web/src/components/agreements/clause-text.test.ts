import type { PMDoc, PMNode } from "@spector/core/agreements";
import { describe, expect, it } from "vitest";
import { written } from "./clause-text";

const line = (text = ""): PMNode => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
const list: PMNode = { type: "orderedList", content: [{ type: "listItem", content: [line("Hourly")] }] };
const doc = (...content: PMNode[]): PMDoc => ({ type: "doc", content });

describe("a clause's text when it's saved", () => {
  it("hasn't the line the editor adds after a list, so nothing written means nothing changed", () => {
    // Else the clause would lose the numbering and tables it has in Docs.
    expect(written(doc(list, line()), doc(list))).toEqual(doc(list));
  });

  it("keeps what was written there, and an empty line the clause had already", () => {
    expect(written(doc(list, line("As agreed.")), doc(list))).toEqual(doc(list, line("As agreed.")));
    expect(written(doc(list, line()), doc(list, line()))).toEqual(doc(list, line()));
    expect(written(doc(line()), doc(line()))).toEqual(doc(line()));
  });
});
