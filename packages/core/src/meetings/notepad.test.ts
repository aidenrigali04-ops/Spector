import { describe, expect, it } from "vitest";
import { isMeetingTemplate, isParticipantRole, MEETING_TEMPLATE, MEETING_TEMPLATES, roleOf, templateBlocks, textBlocks } from "./index";

describe("templates", () => {
  it("gives each template its headings, each with a point to write in", () => {
    for (const t of MEETING_TEMPLATES) {
      const blocks = templateBlocks(t) as { type: string; content?: { text?: string }[] }[];
      expect(blocks).toHaveLength(MEETING_TEMPLATE[t].headings.length * 2);
      expect(blocks[0]).toMatchObject({ type: "heading", content: [{ text: MEETING_TEMPLATE[t].headings[0] }] });
      expect(blocks[1]!.type).toBe("bulletList");
    }
  });
  it("knows its own keys only", () => {
    expect(isMeetingTemplate("settlement_call")).toBe(true);
    expect(isMeetingTemplate("toString")).toBe(false);
  });
});

describe("older notes", () => {
  it("become one paragraph per line, blank lines kept", () => {
    expect(textBlocks("One\n\nTwo")).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "One" }] },
      { type: "paragraph" },
      { type: "paragraph", content: [{ type: "text", text: "Two" }] },
    ]);
  });
});

describe("roles", () => {
  it("reads a member as the firm's unless someone said otherwise", () => {
    expect(roleOf({ role: null, userId: "u1" })).toBe("firm");
    expect(roleOf({ role: "client", userId: "u1" })).toBe("client");
    expect(roleOf({ role: null, userId: null })).toBeNull();
    expect(isParticipantRole("opposing_counsel")).toBe(true);
    expect(isParticipantRole("judge")).toBe(false);
  });
});
