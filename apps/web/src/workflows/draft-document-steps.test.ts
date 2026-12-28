import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DraftDocumentInput } from "./draft-document-steps";

vi.mock("server-only", () => ({}));
const draftFromMatter = vi.fn();
vi.mock("@spector/brain", () => ({ draftFromMatter: (...a: unknown[]) => draftFromMatter(...a) }));
const live = vi.fn();
vi.mock("@/lib/connector/live-model", () => ({ liveModelFromEnv: () => live }));

const { draftStep } = await import("./draft-document-steps");

const INPUT: DraftDocumentInput = { kind: "Demand letter", instructions: "To counsel.", matterId: "m1", matterName: "Bellhaven", sample: false, sources: [{ id: "S1", label: "Fact sheet: Crates", text: "340 crates" }], member: { userId: "u1", firmId: "f1" } };
const DRAFTED = { status: "drafted", title: "Demand letter", text: "Dear Counsel:", paragraphs: [], gaps: [], blanks: 0, sourcesRead: 1, partial: false };

describe("draftStep", () => {
  beforeEach(() => {
    draftFromMatter.mockReset();
    live.mockReset();
  });

  it("is never tried twice: a second attempt would pay for the draft again", () => {
    expect((draftStep as unknown as { maxRetries: number }).maxRetries).toBe(0);
  });

  it("drafts once, as the member, with a time limit, and waits for the work log", async () => {
    const done = vi.fn(async () => undefined);
    const model = {};
    live.mockResolvedValue({ model, done });
    draftFromMatter.mockResolvedValue(DRAFTED);
    expect(await draftStep(INPUT)).toEqual(DRAFTED);
    expect(live).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" }, "m1");
    expect(draftFromMatter).toHaveBeenCalledTimes(1);
    const [asked, used] = draftFromMatter.mock.calls[0]!;
    expect(asked).toMatchObject({ kind: "Demand letter", instructions: "To counsel.", sources: INPUT.sources });
    expect((asked as { signal: unknown }).signal).toBeInstanceOf(AbortSignal);
    expect(used).toBe(model);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("is unavailable where no live model can run, or when anything throws: it never throws itself", async () => {
    live.mockResolvedValue(null);
    expect(await draftStep(INPUT)).toEqual({ status: "unavailable" });
    live.mockRejectedValue(new Error("no database"));
    expect(await draftStep(INPUT)).toEqual({ status: "unavailable" });
    expect(draftFromMatter).not.toHaveBeenCalled();
    const done = vi.fn(async () => Promise.reject(new Error("log")));
    live.mockResolvedValue({ model: {}, done });
    draftFromMatter.mockRejectedValue(new Error("stopped"));
    expect(await draftStep(INPUT)).toEqual({ status: "unavailable" });
    expect(done).toHaveBeenCalledTimes(1);
  });
});
