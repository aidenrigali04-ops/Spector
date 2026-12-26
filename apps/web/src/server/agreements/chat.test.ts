import { afterEach, describe, expect, it, vi } from "vitest";

/* The chat an agreement's panel opens with: it never stops the agreement opening, and says nothing of itself in a log. */

const latest = vi.fn();
const chatOn = vi.fn(() => true);
vi.mock("@spector/db", () => ({ latestAgreementChat: latest }));
vi.mock("@/lib/chat-server", () => ({ chatOn }));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => ({}) }));
vi.mock("@/lib/member", () => ({ currentMember: async () => ({ userId: "u-dana", firmId: "f1" }) }));
vi.mock("@/lib/record-readings-server", () => ({ pagesNow: async () => undefined }));

const { agreementChat } = await import("./chat");
afterEach(() => vi.clearAllMocks());

describe("an agreement's chat, as its panel opens", () => {
  it("is the reader's latest, its messages without their times", async () => {
    const content = { text: "Is anything missing?", slash: null, mode: "quick", document: null };
    latest.mockResolvedValueOnce({ id: "chat-9", title: "Is anything missing?", messages: [{ id: "q1", role: "user", content, createdAt: "2026-12-24T10:00:00Z" }] });
    expect(await agreementChat("a1")).toEqual({ id: "chat-9", messages: [{ id: "q1", role: "user", content }] });
    expect(latest).toHaveBeenCalledWith({}, { userId: "u-dana", firmId: "f1" }, "a1");
  });

  it("is none when there's none, when the firm's chat is off, or when it can't be read", async () => {
    latest.mockResolvedValueOnce(null);
    expect(await agreementChat("a1")).toBeNull();
    chatOn.mockReturnValueOnce(false);
    expect(await agreementChat("a1")).toBeNull();
    expect(latest).toHaveBeenCalledOnce();

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // A deploy ahead of its migration, for a few minutes.
    latest.mockRejectedValueOnce(Object.assign(new Error('column c.agreement_id does not exist, "Is anything missing?"'), { code: "42703" }));
    expect(await agreementChat("a1")).toBeNull();
    expect(log.mock.calls).toEqual([["[spector] Could not read an agreement's chat", "Error 42703"]]);
  });
});
