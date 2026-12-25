import { beforeEach, describe, expect, it, vi } from "vitest";

const CHANNEL = "5eed0000-0000-4000-8000-0000000d0001";
const SEND = "5eed0000-0000-4000-8000-0000000d0002";

/** What the database answers, one per call, in order. */
const answers: { data: unknown; error: { code?: string; message: string } | null }[] = [];
const tryAsViewer = vi.fn(async () => answers.shift());
vi.mock("@/server/sql", () => ({
  tryAsViewer,
  tryAsMember: vi.fn(),
  call: vi.fn(),
  row: vi.fn(),
  rows: vi.fn(),
  pgCode: (e: { code?: string } | null) => e?.code,
}));
vi.mock("./history", () => ({ messagesBefore: vi.fn() }));
vi.mock("./panels", () => ({}));
vi.mock("./rows", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/message-file-storage", () => ({ messageFileStore: () => null }));
vi.mock("./channel", () => ({ LAST_CHANNEL_COOKIE: "c" }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

const { postMessage } = await import("./actions");
const post = () => postMessage(CHANNEL, { text: "hello", mentions: [] }, SEND);
const taken = { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };

describe("postMessage", () => {
  beforeEach(() => {
    answers.length = 0;
    tryAsViewer.mockClear();
  });

  it("gives back the stored message when the same send got there first", async () => {
    answers.push(taken, { data: { id: "stored" }, error: null });
    expect(await post()).toEqual({ ok: true, data: { id: "stored" } });
    expect(tryAsViewer).toHaveBeenCalledTimes(2);
  });

  it("asks once more, not for ever", async () => {
    answers.push(taken, taken, taken);
    expect(await post()).toEqual({ ok: false, error: "That didn't go through. Try again." });
    expect(tryAsViewer).toHaveBeenCalledTimes(2);
  });

  it("doesn't repeat a send the database refused", async () => {
    answers.push({ data: null, error: { code: "42501", message: "This channel is archived." } });
    expect(await post()).toEqual({ ok: false, error: "This channel is archived." });
    expect(tryAsViewer).toHaveBeenCalledTimes(1);
  });
});
