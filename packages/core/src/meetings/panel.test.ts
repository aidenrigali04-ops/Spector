import { describe, expect, it } from "vitest";
import { followUpFields, followUpTitle, memoToFile, type MemoInput } from "./index";

describe("the follow-up (redesign R3)", () => {
  it("is a week later, at the same time, for as long", () => {
    // 2:00–2:44 PM in New York on Monday, Dec 21.
    const f = followUpFields({ startsAt: "2026-12-21T19:00:00Z", endsAt: "2026-12-21T19:44:00Z" }, "America/New_York");
    expect(f).toEqual({ date: "2026-12-28", start: "14:00", end: "14:44" });
  });

  it("crosses a month and a year", () => {
    expect(followUpFields({ startsAt: "2026-12-29T15:00:00Z", endsAt: "2026-12-29T15:30:00Z" }, "UTC").date).toBe("2027-01-05");
  });

  it("says Follow-up once, and keeps to the title's length", () => {
    expect(followUpTitle("Settlement strategy call")).toBe("Follow-up: Settlement strategy call");
    expect(followUpTitle("Follow-up: Settlement strategy call")).toBe("Follow-up: Settlement strategy call");
    expect(followUpTitle("x".repeat(300))).toHaveLength(300);
  });
});

const base: MemoInput = {
  title: "Settlement strategy call",
  when: "Dec 21, 2026 · 2:00 – 2:44 PM · Zoom · 44 min",
  filed: "Bellhaven v. Corran",
  author: "Dana Okafor",
  people: ["Dana Okafor (Firm)", "Rhea Bell (Client)"],
  notes: {
    doc: { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Where things stand" }] }] },
    body: "Where things stand",
  },
  team: [{ by: "Sam Ruiz", doc: null, body: "Floor is $240k\nShe drops the abatement" }],
  tasks: [{ title: "Draft the mediation statement", detail: "Sam Ruiz, due Jan 7" }],
};

const text = (node: unknown): string =>
  typeof node !== "object" || node === null
    ? ""
    : ((node as { text?: string }).text ?? "") + ((node as { content?: unknown[] }).content ?? []).map(text).join("|");

describe("the memo to file (redesign R3)", () => {
  it("is titled for the meeting, and starts with the privilege line and who it's from", () => {
    const memo = memoToFile(base);
    expect(memo.title).toBe("Memo to file: Settlement strategy call");
    const [privilege, to, from, re, meeting, people] = memo.content.content.map(text);
    expect(privilege).toBe("Privileged and confidential · Attorney work product");
    expect([to, from, re, meeting]).toEqual([
      "To: |File",
      "From: |Dana Okafor",
      "Re: |Bellhaven v. Corran: Settlement strategy call",
      "Meeting: |Dec 21, 2026 · 2:00 – 2:44 PM · Zoom · 44 min",
    ]);
    expect(people).toBe("People: |Dana Okafor (Firm), Rhea Bell (Client)");
  });

  it("keeps the notepad's blocks, puts a colleague's under their name, and lists the action items", () => {
    const all = memoToFile(base).content.content.map(text).join("\n");
    expect(all).toContain("Notes\nWhere things stand");
    expect(all).toContain("Sam Ruiz's notes\nFloor is $240k\nShe drops the abatement");
    expect(all).toContain("Action items\nDraft the mediation statement (Sam Ruiz, due Jan 7)");
  });

  it("says when no notes were taken, and leaves out an empty colleague and no tasks", () => {
    const memo = memoToFile({ ...base, notes: { doc: { type: "doc", content: [{ type: "paragraph" }] }, body: " " }, team: [{ by: "Sam", doc: null, body: "" }], tasks: [] });
    const all = memo.content.content.map(text).join("\n");
    expect(all).toContain("Notes\nNo notes were taken.");
    expect(all).not.toContain("Sam's notes");
    expect(all).not.toContain("Action items");
  });

  it("keeps the title to Docs' 200 characters", () => {
    expect(memoToFile({ ...base, title: "x".repeat(300) }).title).toHaveLength(200);
  });
});
