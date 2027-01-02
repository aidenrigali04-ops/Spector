import { describe, expect, it, vi } from "vitest";
import type { ConnectorLink } from "@spector/db";
import {
  clip,
  CONTEXT_INSTRUCTION,
  DECLINED_LEFT_OUT,
  DECLINED_MATTER_COPY,
  matchMatters,
  matterContext,
  matterText,
  MATTER_UNAVAILABLE_COPY,
  NO_MATTERS_COPY,
  SAMPLE_NOTICE,
  type MatterChoice,
  type MatterContext,
  type MatterContextDeps,
  type MatterSource,
} from "./matter-context";

const M = (id: string, name: string, number: string | null, clientName = "Bellhaven Marine"): MatterChoice => ({ id, name, number, clientName, status: "open" });
const ALL = [M("m1", "Bellhaven v. Coastline Freight", "2026-0014"), M("m2", "Pier 4 warehouse lease", "2026-0021"), M("m3", "Coastline insurance claim", null, "Ridgeway")];
const CONTEXT: MatterContext = {
  sample: false,
  matter: { ...ALL[0]!, practiceArea: "Litigation", jurisdiction: "D. Me.", summary: null },
  parties: [{ name: "Coastline Freight LLC", role: "Defendant" }],
  facts: [{ label: "Crates delivered", value: "340", source: 'verified; "340 crates of fittings"' }],
  documents: [{ title: "Supply agreement", detail: "document" }],
  agreements: [{ title: "Hourly fee agreement", detail: "completed", terms: ["Fee.Retainer: $10,000"] }],
  dates: [{ on: "2026-12-31", title: "Opposition due", kind: "deadline", note: null }],
  notes: [{ on: "2026-12-27", title: "Call", text: "Coastline never answered." }],
  passages: [{ file: "Invoice.pdf", page: 3, text: "Net 30 days." }],
  gaps: ["Meeting notes: not read by this tool yet."],
};

const MEMBER = { id: "l1", kind: "member", ownerId: "u1", firmId: "f1" } as ConnectorLink;
const DEMO = { id: "l2", kind: "demo", ownerId: null, firmId: null } as ConnectorLink;

function deps(member: Partial<MatterSource> = {}, sample: Partial<MatterSource> = {}) {
  const m: MatterSource = { list: vi.fn(async () => ALL), read: vi.fn(async () => CONTEXT), ...member };
  const s: MatterSource = { list: vi.fn(async () => [M("coastline", "Bellhaven v. Coastline Freight", "2026-0014")]), read: vi.fn(async () => ({ ...CONTEXT, sample: true })), ...sample };
  const d: MatterContextDeps = { member: vi.fn(() => m), sample: vi.fn(() => s) };
  return { d, m, s };
}

describe("matching a matter by what the lawyer called it", () => {
  it("finds a matter by its number, its exact name, or words of its name or client", () => {
    expect(matchMatters(ALL, "2026-0021").map((m) => m.id)).toEqual(["m2"]);
    expect(matchMatters(ALL, "bellhaven v. coastline freight").map((m) => m.id)).toEqual(["m1"]);
    expect(matchMatters(ALL, "pier 4").map((m) => m.id)).toEqual(["m2"]);
    expect(matchMatters(ALL, "Ridgeway").map((m) => m.id)).toEqual(["m3"]);
  });
  it("gives every matter that matches, and none for words that are in no matter", () => {
    expect(matchMatters(ALL, "coastline").map((m) => m.id)).toEqual(["m1", "m3"]);
    expect(matchMatters(ALL, "northgate")).toEqual([]);
    expect(matchMatters(ALL, "  ")).toEqual([]);
  });
  it("matches whole words only: part of a word never opens a matter", () => {
    expect(matchMatters(ALL, "coast")).toEqual([]);
    expect(matchMatters(ALL, "pier")).toHaveLength(1);
    expect(matchMatters(ALL, "0021")).toHaveLength(1);
  });
});

describe("opening a matter", () => {
  it("reads a member's matter as that member, with the question", async () => {
    const { d, m } = deps();
    const answer = await matterContext(d, MEMBER, "pier 4", " What is the notice period? ");
    expect(d.member).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" });
    expect(m.read).toHaveBeenCalledWith("m2", "What is the notice period?");
    expect(answer).toEqual({ kind: "context", context: CONTEXT });
  });
  it("asks which matter when none is named, several match, or none does, and reads nothing", async () => {
    const { d, m } = deps();
    expect(await matterContext(d, MEMBER, undefined, undefined)).toMatchObject({ kind: "choose", why: "none_named", matters: ALL });
    expect(await matterContext(d, MEMBER, "coastline", undefined)).toMatchObject({ kind: "choose", why: "several", matters: [ALL[0], ALL[2]] });
    expect(await matterContext(d, MEMBER, "northgate", undefined)).toMatchObject({ kind: "choose", why: "no_match", asked: "northgate", matters: ALL });
    expect(m.read).not.toHaveBeenCalled();
  });
  it("doesn't open or offer a matter whose client declined AI use, and says why", async () => {
    const declined = (...ids: string[]) => ({ list: vi.fn(async () => ALL.map((x) => (ids.includes(x.id) ? { ...x, declined: true as const } : x))) });
    const one = deps(declined("m3"));
    const no = { kind: "message", text: DECLINED_MATTER_COPY };
    expect(await matterContext(one.d, MEMBER, "Coastline insurance claim", undefined)).toEqual(no);
    const several = await matterContext(one.d, MEMBER, "coastline", undefined);
    expect(several).toEqual({ kind: "choose", why: "several", asked: "coastline", matters: [ALL[0]], leftOut: true });
    expect(matterText(several)).toContain(DECLINED_LEFT_OUT);
    expect(await matterContext(one.d, MEMBER, undefined, undefined)).toEqual({ kind: "choose", why: "none_named", asked: null, matters: [ALL[0], ALL[1]], leftOut: true });
    expect(await matterContext(deps(declined("m1", "m2", "m3")).d, MEMBER, undefined, undefined)).toEqual(no);
    expect(one.m.read).not.toHaveBeenCalled();
    // Nothing is said of it when nobody declined.
    expect(matterText(await matterContext(deps().d, MEMBER, undefined, undefined))).not.toContain("declined");
  });
  it("a demo link opens the sample matter whatever was asked for, and never a firm", async () => {
    const { d, s } = deps();
    const answer = await matterContext(d, DEMO, "Pier 4 warehouse lease", undefined);
    expect(answer).toMatchObject({ kind: "context", context: { sample: true } });
    expect(s.read).toHaveBeenCalledWith("coastline", null);
    expect(d.member).not.toHaveBeenCalled();
    // The sample's made-up facts are never passed off as the matter that was asked for.
    const gaps = (answer as { context: { gaps: string[] } }).context.gaps;
    expect(gaps[0]).toBe(`"Pier 4 warehouse lease": not opened. A free link opens only Spector's sample matter, which is what is shown here. Sign in at Spector to open your own matters.`);
    // Asked for by nothing, or by the sample's own name, there is nothing to say.
    for (const asked of [undefined, "Coastline"]) {
      const plain = await matterContext(deps().d, DEMO, asked, undefined);
      expect((plain as { context: { gaps: string[] } }).context.gaps.some((g) => g.includes("not opened"))).toBe(false);
    }
  });
  it("says so plainly when there are no matters, the matter is gone, or the read fails", async () => {
    expect(await matterContext(deps({ list: async () => [] }).d, MEMBER, "x", undefined)).toEqual({ kind: "message", text: NO_MATTERS_COPY });
    expect(await matterContext(deps({ read: async () => null }).d, MEMBER, "pier 4", undefined)).toEqual({ kind: "message", text: MATTER_UNAVAILABLE_COPY });
    const failing = deps({ list: async () => Promise.reject(new Error("Bellhaven secret")) });
    expect(await matterContext(failing.d, MEMBER, "pier 4", undefined)).toEqual({ kind: "message", text: MATTER_UNAVAILABLE_COPY });
    expect(await matterContext(deps().d, { ...MEMBER, firmId: null } as ConnectorLink, "pier 4", undefined)).toEqual({ kind: "message", text: MATTER_UNAVAILABLE_COPY });
  });
});

describe("the answer in words", () => {
  it("gives each part with its source, names what was not read, and ends with how to use it", () => {
    const text = matterText({ kind: "context", context: CONTEXT });
    expect(text).toContain("Matter: Bellhaven v. Coastline Freight (2026-0014)");
    expect(text).toContain("Client: Bellhaven Marine");
    expect(text).toContain("Status: open · Practice area: Litigation · Jurisdiction: D. Me.");
    expect(text).toContain("- Coastline Freight LLC, Defendant");
    expect(text).toContain('- Crates delivered: 340 [from: verified; "340 crates of fittings"]');
    expect(text).toContain("    Fee.Retainer: $10,000");
    expect(text).toContain("- 2026-12-31: Opposition due (deadline)");
    expect(text).toContain('- Invoice.pdf, page 3: "Net 30 days."');
    expect(text).toContain("Not read:\n- Meeting notes: not read by this tool yet.");
    expect(text.endsWith(CONTEXT_INSTRUCTION)).toBe(true);
    expect(text).not.toContain(SAMPLE_NOTICE);
  });
  it("leaves out empty parts, and says first that the sample matter is made up", () => {
    const text = matterText({ kind: "context", context: { ...CONTEXT, sample: true, parties: [], passages: [], gaps: [] } });
    expect(text.startsWith(SAMPLE_NOTICE)).toBe(true);
    expect(text).not.toContain("Parties:");
    expect(text).not.toContain("Not read:");
  });
  it("says beside a page that a person typed in its text", () => {
    const text = matterText({ kind: "context", context: { ...CONTEXT, passages: [{ file: "Fax.pdf", page: 2, typed: true, text: "Filed under seal." }] } });
    expect(text).toContain('- Fax.pdf, page 2, typed by a person: "Filed under seal."');
  });
  it("a pick list names the matters and says to call again", () => {
    const text = matterText({ kind: "choose", why: "several", asked: "coastline", matters: [ALL[0]!, ALL[2]!] });
    expect(text).toBe(
      'More than one matter matches "coastline". Ask the lawyer which one.\n- Bellhaven v. Coastline Freight (2026-0014), Bellhaven Marine\n- Coastline insurance claim, Ridgeway\nCall get_matter_context again with the matter\'s name or number.',
    );
  });
  it("cuts long text at a word and marks the cut", () => {
    const cut = clip(`${"word ".repeat(200)}`, 50);
    expect(cut.endsWith(" […]")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(55);
    expect(clip("short  text\nhere")).toBe("short text here");
  });
});
