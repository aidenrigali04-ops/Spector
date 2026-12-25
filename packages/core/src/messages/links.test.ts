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

  it("trims what a sentence put after a link, however much of it there is", () => {
    expect(links("(https://example.com/a_(b)).")).toEqual(["https://example.com/a_(b)"]);
    expect(links("https://example.com/a)...)!")).toEqual(["https://example.com/a"]);
    const started = performance.now();
    expect(links(`https://example.com/a${")".repeat(40_000)}`)).toEqual(["https://example.com/a"]);
    expect(links(`https://example.com/a${".".repeat(40_000)}b`)[0]).toHaveLength(40_022);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("leaves a script tag as text", () => {
    expect(splitLinks("<script>alert(1)</script>")).toEqual([{ type: "text", text: "<script>alert(1)</script>" }]);
  });
});

describe("recordLink", () => {
  it("reads client and matter links on any host, and nothing else", async () => {
    const { recordLink } = await import("./links");
    const id = "5eed3000-0000-4000-8000-000000000001";
    expect(recordLink(`https://spector.example/matters/${id}`)).toEqual({ href: `https://spector.example/matters/${id}`, kind: "matter", id });
    expect(recordLink(`/clients/${id}?tab=notes`)?.kind).toBe("client");
    expect(recordLink(`https://spector.example/documents/${id}`)).toBeNull();
    expect(recordLink(`https://spector.example/matters/not-an-id`)).toBeNull();
    expect(recordLink("javascript:alert(1)")).toBeNull();
  });
});
