import { describe, expect, it, vi } from "vitest";
import type { DbError } from "@/server/sql";
import { importRefusal } from "./imports";

const said = (code: string, message = "") => importRefusal({ code, message } as DbError);

describe("an import that didn't run", () => {
  it("says when it was too much at once, and that nothing was saved", () => {
    expect(said("57014", "canceling statement due to statement timeout")).toEqual({ ok: false, status: 413, message: "That's too much to import at once, so nothing was saved. Split it, then import each part." });
  });

  it("says anything else is worth another try, without the database's words", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(said("XX000", "relation 7 is broken")).toEqual({ ok: false, status: 500, message: "The import didn't run. Try again." });
    log.mockRestore();
  });
});
