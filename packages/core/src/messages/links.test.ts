import { describe, expect, it } from "vitest";
import { splitLinks } from "./links";

const links = (t: string) => splitLinks(t).filter((p) => p.type === "link").map((p) => p.text);

describe("splitLinks", () => {
  it("keeps a link's own parentheses and leaves a sentence's", () => {
    expect(links("See https://example.com/cle/courses_(ny-nj).")).toEqual(["https://example.com/cle/courses_(ny-nj)"]);
    expect(links("(see https://example.com/a)")).toEqual(["https://example.com/a"]);
    expect(links("Is it https://example.com/x?")).toEqual(["https://example.com/x"]);
  });

  it("makes only http and https links, and keeps the text around them whole", () => {
    expect(links("javascript:alert(1) ftp://example.com mailto:a@example.com")).toEqual([]);
    const parts = splitLinks("a https://example.com b");
    expect(parts.map((p) => p.text).join("")).toBe("a https://example.com b");
  });

  it("leaves a script tag as text", () => {
    expect(splitLinks("<script>alert(1)</script>")).toEqual([{ type: "text", text: "<script>alert(1)</script>" }]);
  });
});
