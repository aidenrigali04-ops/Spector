import { describe, expect, it } from "vitest";
import { bodyText, isValidBody } from "./body";
import { parseMarkup, prefixLines, toMarkup, wrapSelection } from "./markup";

const SAM = { id: "00000000-0000-4000-8000-000000000002", label: "Sam Reyes" };

const p = (text: string, mentions = [SAM]) => parseMarkup(text, mentions);
const first = (text: string) => (p(text).content[0] as { content: unknown[] }).content;

describe("parseMarkup", () => {
  it("reads bold, italic, strike and code, nested", () => {
    expect(first("*bold* and _it_ ~gone~ `x`")).toEqual([
      { type: "text", text: "bold", marks: [{ type: "bold" }] },
      { type: "text", text: " and " },
      { type: "text", text: "it", marks: [{ type: "italic" }] },
      { type: "text", text: " " },
      { type: "text", text: "gone", marks: [{ type: "strike" }] },
      { type: "text", text: " " },
      { type: "text", text: "x", marks: [{ type: "code" }] },
    ]);
    expect(first("*_~all~_*")).toEqual([{ type: "text", text: "all", marks: [{ type: "bold" }, { type: "italic" }, { type: "strike" }] }]);
  });

  it("leaves text that only looks like markup alone", () => {
    for (const s of ["2*3*4", "snake_case_name", "a ~ b ~ c", "* not a list", "price * 2", "`unclosed", "*open"]) {
      const out = p(s);
      expect(bodyText(out)).toBe(s.startsWith("* ") ? "not a list" : s);
    }
  });

  it("reads nothing inside code", () => {
    expect(first("`*not bold* @Sam Reyes`")).toEqual([{ type: "text", text: "*not bold* @Sam Reyes", marks: [{ type: "code" }] }]);
  });

  it("turns picked people, @here and @channel into mentions, and nobody else", () => {
    expect(first("hi @Sam Reyes, @here and @Priya")).toEqual([
      { type: "text", text: "hi " },
      { type: "mention", attrs: { id: SAM.id, label: "Sam Reyes" } },
      { type: "text", text: ", " },
      { type: "mention", attrs: { id: "here", label: "here" } },
      { type: "text", text: " and @Priya" },
    ]);
    expect(first("email sam@here.example")).toEqual([{ type: "text", text: "email sam@here.example" }]);
    expect(first("@Sam Reyesx")).toEqual([{ type: "text", text: "@Sam Reyesx" }]);
  });

  it("reads quotes, lists and code blocks", () => {
    const body = p("> quoted\n> more\n- one\n- two\n3. three\n```\nconst a = *b*;\n  x\n```\nafter");
    expect(body.content.map((b) => (b as { type: string }).type)).toEqual(["blockquote", "bulletList", "orderedList", "codeBlock", "paragraph"]);
    expect(body.content[2]).toMatchObject({ attrs: { start: 3 } });
    expect(body.content[3]).toEqual({ type: "codeBlock", content: [{ type: "text", text: "const a = *b*;\n  x" }] });
    expect(isValidBody(body)).toBe(true);
    expect(bodyText(body)).toBe("quoted\nmore\none\ntwo\nthree\nconst a = *b*;\n  x\nafter");
  });

  it("keeps a one-line fence and an unclosed one", () => {
    expect(p("```npm test```").content).toEqual([{ type: "codeBlock", content: [{ type: "text", text: "npm test" }] }]);
    expect(p("```\nleft open").content).toEqual([{ type: "codeBlock", content: [{ type: "text", text: "left open" }] }]);
  });

  it("keeps HTML as text", () => {
    const body = p("<script>alert(1)</script>");
    expect(first("<script>alert(1)</script>")).toEqual([{ type: "text", text: "<script>alert(1)</script>" }]);
    expect(isValidBody(body)).toBe(true);
  });

  it("round-trips through toMarkup", () => {
    for (const s of ["*bold* _it_ ~s~ `c`", "> q\n- a\n- b\n1. x\n2. y", "```\ncode\n```", "hi @Sam Reyes"]) {
      const body = p(s);
      const back = toMarkup(body);
      expect(parseMarkup(back.text, back.mentions)).toEqual(body);
    }
    expect(toMarkup(p("hi @Sam Reyes")).mentions).toEqual([SAM]);
  });
});

describe("isValidBody", () => {
  it("refuses unknown marks, repeated marks, marks with attributes and unknown blocks", () => {
    const text = (marks: unknown) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks }] }] });
    expect(isValidBody(text([{ type: "bold" }]))).toBe(true);
    expect(isValidBody(text([{ type: "link", attrs: { href: "javascript:alert(1)" } }]))).toBe(false);
    expect(isValidBody(text([{ type: "bold" }, { type: "bold" }]))).toBe(false);
    expect(isValidBody(text([{ type: "bold", attrs: {} }]))).toBe(false);
    expect(isValidBody(text([]))).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "heading", content: [] }] })).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "blockquote", content: [] }] })).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "bulletList", content: [{ type: "listItem", content: [] }] }] })).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "x", marks: [{ type: "bold" }] }] }] })).toBe(false);
  });
});

describe("toolbar edits", () => {
  it("wraps and unwraps a selection", () => {
    expect(wrapSelection("say hi now", 4, 6, "bold")).toEqual({ text: "say *hi* now", start: 5, end: 7 });
    expect(wrapSelection("say *hi* now", 5, 7, "bold")).toEqual({ text: "say hi now", start: 4, end: 6 });
  });
  it("prefixes and unprefixes lines", () => {
    expect(prefixLines("a\nb", 0, 3, "bullet").text).toBe("- a\n- b");
    expect(prefixLines("- a\n- b", 0, 7, "bullet").text).toBe("a\nb");
    expect(prefixLines("a\nb", 0, 3, "number").text).toBe("1. a\n2. b");
    expect(prefixLines("x", 0, 1, "codeBlock").text).toBe("```\nx\n```");
  });
});
