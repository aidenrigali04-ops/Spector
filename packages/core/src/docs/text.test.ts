import { describe, expect, it } from "vitest";
import { bold, bullets, doc, heading, numbered, para } from "./build";
import { bodyText, snippet, standingDocument } from "./text";

describe("bodyText", () => {
  it("joins block text with newlines and includes chip labels", () => {
    const chip = { type: "chip", attrs: { label: "Maria Lopez", id: "x" } };
    const d = doc(heading(1, "Title"), numbered(["one", "two"]), {
      type: "paragraph",
      content: [{ type: "text", text: "Call " }, chip, bold(" today")],
    });
    expect(bodyText(d)).toBe("Title\none\ntwo\nCall Maria Lopez today");
  });

  it("handles bullets, empty docs and a hard cap", () => {
    expect(bodyText(doc(bullets(["a", "b"])))).toBe("a\nb");
    expect(bodyText(doc())).toBe("");
    expect(bodyText(doc(para("x".repeat(300_000)))).length).toBe(200_000);
    expect(bodyText(doc(para("x".repeat(300_000))), { whole: true }).length).toBe(300_000);
  });
});

describe("snippet", () => {
  it("centers on the first folded match", () => {
    const text = `${"a ".repeat(100)}José Álvarez signed${" b".repeat(100)}`;
    const s = snippet(text, "jose", 40)!;
    expect(s.length).toBeLessThanOrEqual(42);
    expect(s).toContain("José");
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
  });

  it("returns null with no match or an empty query, and no ellipses for short text", () => {
    expect(snippet("hello", "zzz")).toBeNull();
    expect(snippet("hello", "  ")).toBeNull();
    expect(snippet("José Álvarez signed", "alvarez")).toBe("José Álvarez signed");
  });
});

describe("the document as it stands", () => {
  it("leaves out what a waiting suggestion would put in, and keeps what one would take out", () => {
    const at = { id: "s1", by: "u1", name: null };
    const d = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "for " }, { type: "text", text: "three", marks: [{ type: "deletion", attrs: at }] }, { type: "text", text: "five", marks: [{ type: "insertion", attrs: at }] }, { type: "text", text: " years" }] },
        { type: "paragraph", marks: [{ type: "insertion", attrs: at }], content: [{ type: "text", text: "A new clause." }] },
      ],
    };
    expect(bodyText(standingDocument(d))).toBe("for three years");
    expect(bodyText(d)).toBe("for threefive years\nA new clause.");
  });
});
