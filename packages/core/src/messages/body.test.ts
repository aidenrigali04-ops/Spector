import { describe, expect, it } from "vitest";
import { bodyText, isValidBody, MESSAGE_LIMIT, textBody } from "./body";

const para = (...content: unknown[]) => ({ type: "doc", content: [{ type: "paragraph", content }] });

describe("isValidBody", () => {
  it("accepts text, hard breaks and mentions, and a script tag as plain text", () => {
    expect(isValidBody(para({ type: "text", text: "<script>alert(1)</script>" }))).toBe(true);
    expect(isValidBody(para({ type: "text", text: "a" }, { type: "hardBreak" }, { type: "mention", attrs: { id: "u1", label: "Sam" } }))).toBe(true);
    expect(isValidBody({ type: "doc", content: [{ type: "paragraph" }] })).toBe(true);
  });

  it("refuses unknown nodes, unknown marks, empty text and a mention without an id", () => {
    expect(isValidBody(para({ type: "image", attrs: { src: "x" } }))).toBe(false);
    expect(isValidBody(para({ type: "text", text: "a", marks: [{ type: "link" }] }))).toBe(false);
    expect(isValidBody(para({ type: "text", text: "" }))).toBe(false);
    expect(isValidBody(para({ type: "mention", attrs: {} }))).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "heading", content: [] }] })).toBe(false);
    expect(isValidBody({ type: "html", content: [] })).toBe(false);
    expect(isValidBody(null)).toBe(false);
  });
});

describe("bodyText and textBody", () => {
  it("round-trips typed text, with right-to-left text and emoji untouched", () => {
    for (const t of ["Hello", "line one\nline two", "שלום עולם", "🎉🎉", "a\n\nb"]) expect(bodyText(textBody(t))).toBe(t);
  });

  it("writes mentions as @Name", () => {
    expect(bodyText(para({ type: "text", text: "Ask " }, { type: "mention", attrs: { id: "u1", label: "Sam Reyes" } }) as never)).toBe("Ask @Sam Reyes");
  });

  it("caps messages at 40,000 characters", () => {
    expect(MESSAGE_LIMIT).toBe(40_000);
  });
});
