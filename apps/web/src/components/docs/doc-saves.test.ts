import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocSaves, type Snapshot } from "./doc-saves";

/**
 * A document's saves, against a stand-in for the save route. Which answers try again by themselves (the connection,
 * the server) and which don't (a refusal that trying again can't change), and what Reload leaves behind.
 */

const DOC = { id: "d0c00000-0000-4000-8000-000000000001", revision: 0, title: "Brief" };
const snapshot = (text: string): Snapshot => ({
  toJSON: () => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }),
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Leaves time for every retry the saves would make by themselves: well past the 15-second step. */
const waitOut = () => vi.advanceTimersByTimeAsync(120_000);

describe("a save the route refuses", () => {
  it.each([
    [401, { error: "signed_out" }],
    [403, { error: "forbidden" }],
    [404, { error: "not_found" }],
    [400, { error: "bad_request" }],
    [413, { error: "too_large" }],
  ])(
    "%i isn't tried again by itself: the text is kept, unsaved, until it changes or Retry",
    async (status, body) => {
      fetchMock.mockResolvedValue(json(status, body));
      const saves = new DocSaves(DOC);
      saves.change(snapshot("Kept"));
      await saves.flush();
      expect(saves.getStatus()).toBe("error");
      expect(saves.dirty()).toBe(true);
      await waitOut();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      // Retry (or the next change) still tries.
      fetchMock.mockResolvedValue(json(200, { revision: 1 }));
      await saves.flush();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(saves.getStatus()).toBe("saved");
    },
  );

  it("413 is said as too long, not as a failure that will pass; any other answer clears it", async () => {
    fetchMock.mockResolvedValue(json(413, { error: "too_large" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Huge"));
    await saves.flush();
    expect(saves.getStatus()).toBe("error");
    expect(saves.tooLarge).toBe(true);
    fetchMock.mockResolvedValue(json(500, { error: "unavailable" }));
    await saves.flush();
    expect(saves.tooLarge).toBe(false);
    fetchMock.mockResolvedValue(json(413, { error: "too_large" }));
    await saves.flush();
    expect(saves.tooLarge).toBe(true);
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    await saves.flush();
    expect(saves.getStatus()).toBe("saved");
    expect(saves.tooLarge).toBe(false);
  });

  it("a 500 or a lost connection is tried again by itself", async () => {
    fetchMock
      .mockResolvedValueOnce(json(500, { error: "unavailable" }))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue(json(200, { revision: 1 }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Retried"));
    await saves.flush();
    expect(saves.getStatus()).toBe("error");
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(saves.getStatus()).toBe("saved");
    expect(saves.dirty()).toBe(false);
  });
});

describe("Reload while a save is on its way", () => {
  it.each([
    ["fails", () => Promise.reject(new TypeError("offline"))],
    ["answers 500", () => Promise.resolve(json(500, { error: "unavailable" }))],
  ])(
    "and then %s: nothing comes back to save, no error shows, nothing tries again",
    async (_, outcome) => {
      let answer!: () => void;
      fetchMock.mockImplementationOnce(
        () =>
          new Promise<Response>((resolve, reject) => {
            answer = () => void outcome().then(resolve, reject);
          }),
      );
      const saves = new DocSaves(DOC);
      const statuses: string[] = [];
      saves.subscribe(() => statuses.push(saves.getStatus()));
      saves.change(snapshot("Typed before Reload"));
      const flushed = saves.flush();
      await vi.advanceTimersByTimeAsync(0);
      expect(saves.getStatus()).toBe("saving");

      saves.discard();
      answer();
      await flushed;
      await waitOut();

      expect(saves.dirty()).toBe(false);
      expect(saves.resumeFrom(0)).toBeNull();
      expect(statuses).not.toContain("error");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
});
