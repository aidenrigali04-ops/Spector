import { describe, expect, it } from "vitest";
import * as root from "../index";
import * as docs from "./index";

/*
 * Docs' names (doc, para, bold, Platform, Zoom, shortcut, snippet…) are generic, and other modules add
 * their own to @spector/core. Docs keeps them under @spector/core/docs, so no name of another module's
 * can collide with one of Docs' at the root.
 */
describe("@spector/core/docs", () => {
  it("is where Docs' names live: the root re-exports none of them", () => {
    const names = Object.keys(docs);
    expect(names.length).toBeGreaterThan(0);
    const fromRoot = root as Record<string, unknown>;
    const fromDocs = docs as Record<string, unknown>;
    expect(names.filter((name) => name in fromRoot && fromRoot[name] === fromDocs[name])).toEqual(
      [],
    );
  });
});
