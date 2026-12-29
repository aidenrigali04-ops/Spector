import { describe, expect, it } from "vitest";
import { linkAt, linkedWords, linkMarkup, splitLinks } from "./links";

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

describe("linkedWords", () => {
  const read = (t: string, at = 0) => linkedWords(t, at);

  it("reads words that lead to an address, with the brackets each has of its own", () => {
    expect(read("[the markup](https://example.com/a) now")).toEqual({ words: "the markup", href: "https://example.com/a", end: 35 });
    expect(read("[the [draft] order](https://example.com/a_(b))")).toMatchObject({ words: "the [draft] order", href: "https://example.com/a_(b)" });
    expect(read("see [it](http://x.co)and", 4)).toMatchObject({ words: "it", href: "http://x.co", end: 21 });
  });

  it("leaves what only looks like it, and any address but http and https", () => {
    for (const s of ["[sic] (see n. 4)", "[a](b)", "[a](javascript:alert(1))", "[a](https://x.co y)", "[a](https://x.co", "[ ](https://x.co)", "[](https://x.co)", "[a] b](https://x.co)", "[a\nb](https://x.co)", "a](https://x.co)", '[a](https://x.co/"onclick)'])
      expect(read(s), s).toBeNull();
  });

  it("doesn't dress one address up as another", () => {
    expect(read("[https://bank.example](https://other.example)")).toBeNull();
    expect(read("[sign in at https://bank.example now](https://other.example)")).toBeNull();
    expect(read("[https://x.co](https://x.co)")).toMatchObject({ words: "https://x.co", href: "https://x.co" });
  });

  it("reads a long paste of brackets once", () => {
    const started = performance.now();
    for (const s of ["[".repeat(40_000), `${"[a](".repeat(10_000)}`, `${"[".repeat(20_000)}](https://x.co)`]) for (let i = 0; i < s.length; i++) read(s, i);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("linkMarkup", () => {
  it("writes words and an address as typed markup, which reads back as them", () => {
    for (const [words, address, href] of [
      ["the markup", "https://example.com/a", "https://example.com/a"],
      ["the [draft] order", " example.com/a_(b) ", "https://example.com/a_(b)"],
      ["one\ntwo", "https://example.com/a(b", "https://example.com/a%28b"],
      ["x", "HTTP://EXAMPLE.com", "HTTP://EXAMPLE.com"],
    ] as const) {
      const made = linkMarkup(words, address);
      expect(made, address).not.toBeNull();
      expect(linkedWords(made!, 0), made!).toEqual({ words: words.replace("\n", " "), href, end: made!.length });
    }
  });

  it("writes an address alone when there are no words for it, or they are it", () => {
    expect(linkMarkup("", "https://example.com/a")).toBe("https://example.com/a");
    expect(linkMarkup("https://example.com/a", "https://example.com/a")).toBe("https://example.com/a");
    expect(linkMarkup("example.com/a", "example.com/a")).toBe("https://example.com/a");
  });

  it("answers null for what isn't an address, and for words it couldn't read back", () => {
    for (const address of ["", "the markup", "javascript:alert(1)", "https://", "file:///etc/passwd", "mailto:sam@example.com", "https://x.co/a b", "nodots"]) expect(linkMarkup("x", address), address).toBeNull();
    expect(linkMarkup("half [a bracket", "https://x.co")).toBeNull();
    expect(linkMarkup("https://bank.example", "https://other.example")).toBeNull();
  });
});

describe("linkAt", () => {
  const text = "see [the markup](https://x.co/a) and https://x.co/b.\n[two](https://x.co/c)";
  const at = (from: string, to = from) => linkAt(text, text.indexOf(from), text.indexOf(to) + (to === from ? 0 : to.length));

  it("finds the link the caret or the selection is in", () => {
    expect(at("markup")).toEqual({ from: 4, to: 32, words: "the markup", href: "https://x.co/a" });
    expect(at("the markup", "x.co/a")).toMatchObject({ words: "the markup" });
    expect(at("/b")).toEqual({ from: 37, to: 51, words: "", href: "https://x.co/b" });
    expect(at("two")).toMatchObject({ words: "two", href: "https://x.co/c" });
    expect(linkAt(text, text.length)).toMatchObject({ words: "two" });
  });

  it("answers null beside one, across two, and in plain text", () => {
    expect(at("see")).toBeNull();
    expect(at("and")).toBeNull();
    expect(at("the markup", "x.co/b")).toBeNull();
    expect(linkAt("", 0)).toBeNull();
    expect(linkAt("plain", 5)).toBeNull();
  });
});

describe("recordLink", () => {
  it("reads a record's links on any host, and nothing else", async () => {
    const { recordLink } = await import("./links");
    const id = "5eed3000-0000-4000-8000-000000000001";
    expect(recordLink(`https://spector.example/matters/${id}`)).toEqual({ href: `https://spector.example/matters/${id}`, kind: "matter", id });
    expect(recordLink(`/clients/${id}?tab=notes`)?.kind).toBe("client");
    expect(recordLink(`https://spector.example/docs/${id}?comment=1`)?.kind).toBe("document");
    expect(recordLink(`https://spector.example/invoices/${id}`)?.kind).toBe("invoice");
    expect(recordLink(`https://spector.example/calendar/event/${id}?at=2026-12-28`)).toMatchObject({ kind: "event", id });
    expect(recordLink(`https://spector.example/calendar?view=week&date=2026-12-28&event=${id.toUpperCase()}&at=x`)).toMatchObject({ kind: "event", id });
    expect(recordLink(`https://spector.example/calendar?date=2026-12-28`)).toBeNull();
    expect(recordLink(`https://spector.example/calendar/event/new`)).toBeNull();
    expect(recordLink(`https://spector.example/meetings/${id}`)).toMatchObject({ kind: "meeting", id });
    expect(recordLink(`https://spector.example/meetings/new`)).toBeNull();
    expect(recordLink(`https://spector.example/documents/${id}`)).toBeNull();
    expect(recordLink(`https://spector.example/matters/not-an-id`)).toBeNull();
    expect(recordLink("javascript:alert(1)")).toBeNull();
  });
});
