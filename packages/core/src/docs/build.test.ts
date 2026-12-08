import { describe, expect, it } from "vitest";
import { bold, bullets, doc, heading, italic, numbered, para } from "./build";

describe("content builders", () => {
  it("builds a heading and a paragraph with a bold run", () => {
    expect(doc(heading(1, "A"), para("b", bold("c")))).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "A" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "b" },
            { type: "text", text: "c", marks: [{ type: "bold" }] },
          ],
        },
      ],
    });
  });

  it("builds italic runs, an empty paragraph and lists", () => {
    expect(italic("x")).toEqual({ type: "text", text: "x", marks: [{ type: "italic" }] });
    expect(para()).toEqual({ type: "paragraph" });
    expect(numbered(["one", "two"])).toEqual({
      type: "orderedList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }],
        },
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "two" }] }],
        },
      ],
    });
    expect(bullets(["a"]).type).toBe("bulletList");
  });
});
