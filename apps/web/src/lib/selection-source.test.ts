import { describe, expect, it } from "vitest";
import { refAllowed, textInSource, type SourceTexts } from "./selection-source";

const CHAT_ID = "6f1c2f8e-0000-4000-8000-000000000001";
const texts = (over: Partial<SourceTexts> = {}): SourceTexts => ({
  chat: async () => null,
  check: async () => null,
  opinion: async () => null,
  ...over,
});

describe("refAllowed", () => {
  it("takes CourtListener https links for cases and Spector's own paths for checks and chats", () => {
    expect(refAllowed({ kind: "case", ref: "https://www.courtlistener.com/opinion/1/x/" })).toBe(
      true,
    );
    expect(refAllowed({ kind: "case", ref: "https://www.courtlistener.com/c/U.S./539/558/" })).toBe(
      true,
    );
    expect(refAllowed({ kind: "check", ref: "/checks/wrun_01ABC" })).toBe(true);
    expect(refAllowed({ kind: "chat", ref: `/chats/${CHAT_ID}` })).toBe(true);
    for (const ref of [
      "javascript:alert(1)",
      "data:text/html,x",
      "http://www.courtlistener.com/x",
      "https://user:pw@www.courtlistener.com/x",
      "/checks/1",
    ]) {
      expect(refAllowed({ kind: "case", ref })).toBe(false);
    }
    expect(refAllowed({ kind: "chat", ref: "/checks/wrun_01ABC" })).toBe(false);
    expect(refAllowed({ kind: "check", ref: "//evil.example/checks/1" })).toBe(false);
  });
});

describe("textInSource", () => {
  it("finds text in a chat's stored answer, across fields shown one after another, spacing and quotes aside", async () => {
    const answer = {
      bottomLine: "The lease ends on 31 March 2027.",
      why: [{ point: "Clause 2 sets the “term”." }],
    };
    const t = texts({ chat: async () => [answer] });
    const source = { kind: "chat" as const, ref: `/chats/${CHAT_ID}`, title: "Lease" };
    expect(await textInSource("ends on 31  March 2027.", source, t)).toBe(true);
    expect(await textInSource('31 March 2027. Clause 2 sets the "term"', source, t)).toBe(true);
    expect(await textInSource("The lease ends in 2030.", source, t)).toBe(false);
  });

  it("a word or two, or part of a word, is no quote", async () => {
    const opinion = "The department may dismiss the claim for want of prosecution.";
    const t = texts({ opinion: async () => opinion });
    const source = { kind: "case" as const, ref: "https://www.courtlistener.com/opinion/12/a-v-b/", title: "A v. B" };
    for (const text of ["the", "may dismiss", "artment may dismiss the claim", "department may dismiss the cla"]) {
      expect([text, await textInSource(text, source, t)]).toEqual([text, false]);
    }
    expect(await textInSource("may dismiss the claim", source, t)).toBe(true);
    expect(await textInSource("want of prosecution.", source, t)).toBe(true);
  });

  it("is false for a source the member can't read, and for a case link with no opinion id", async () => {
    expect(
      await textInSource("x", { kind: "chat", ref: `/chats/${CHAT_ID}`, title: "t" }, texts()),
    ).toBe(false);
    const table = {
      kind: "case" as const,
      ref: "https://www.courtlistener.com/c/U.S./539/558/",
      title: "Lawrence v. Texas",
    };
    expect(await textInSource("x", table, texts({ opinion: async () => "x" }))).toBe(false);
  });
});
