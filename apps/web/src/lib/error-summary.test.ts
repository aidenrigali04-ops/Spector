import { describe, expect, it } from "vitest";
import { errorSummary } from "./error-summary";

describe("errorSummary", () => {
  it("keeps an error's name and a database code, never its message or detail", () => {
    const pg = Object.assign(new Error('duplicate key: fact "Ridgeway pays $4m"'), {
      name: "DatabaseError",
      code: "23505",
      detail: "Key (label)=(Ridgeway pays $4m) already exists.",
    });
    expect(errorSummary(pg)).toBe("DatabaseError 23505");
    expect(errorSummary(new TypeError("Ridgeway"))).toBe("TypeError");
  });

  it("drops a code that isn't a short plain token, and anything that isn't an Error", () => {
    expect(errorSummary(Object.assign(new Error("x"), { code: "Ridgeway memo.pdf" }))).toBe("Error");
    expect(errorSummary("Ridgeway")).toBe("unknown");
    expect(errorSummary({ name: "Ridgeway", code: "1" })).toBe("unknown");
  });
});
