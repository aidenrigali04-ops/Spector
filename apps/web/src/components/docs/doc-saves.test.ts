import { DOC_SCHEMA } from "@spector/core/docs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keptKey, memoryKeeper, setTextKeeper, type TextKeeper } from "./doc-keep";
import { DocSaves, type Snapshot } from "./doc-saves";

/**
 * A document's saves, against a stand-in for the save route. Which answers try again by themselves (the connection,
 * the server) and which don't (a refusal that trying again can't change, said as why), what's kept in the browser
 * while it can't save (offline), and what Reload leaves behind.
 */

const PERSON = "5eed0000-0000-4000-8000-00000000da7a";
const DOC = {
  id: "d0c00000-0000-4000-8000-000000000001",
  revision: 0,
  title: "Brief",
  person: PERSON,
};
const KEY = keptKey(PERSON, DOC.id);
const snapshot = (text: string): Snapshot => ({
  toJSON: () => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }),
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let keeper: TextKeeper;
/** Whether the browser says it's online. */
let online = true;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  online = true;
  vi.stubGlobal("navigator", {
    get onLine() {
      return online;
    },
  });
  keeper = memoryKeeper();
  setTextKeeper(keeper);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setTextKeeper(null);
});

/** The text a keeper holds, as the editor typed it. */
const textOf = (kept: { content: unknown } | null) =>
  (kept?.content as { content?: { content?: { text?: string }[] }[] } | undefined)?.content?.[0]
    ?.content?.[0]?.text;

/** Leaves time for every retry the saves would make by themselves: well past the 15-second step. */
const waitOut = () => vi.advanceTimersByTimeAsync(120_000);

describe("a save the route refuses", () => {
  it.each([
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

describe("a save refused for a reason that saving again can't change, said as that reason", () => {
  it("401: signed out. It stops trying by itself, keeps the text in the browser, and saves once signed in again", async () => {
    fetchMock.mockResolvedValue(json(401, { error: "signed_out" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Before signing in again"));
    await saves.flush();
    expect(saves.getStatus()).toBe("signed_out");
    expect(saves.dirty()).toBe(true);
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textOf(await keeper.read(KEY))).toBe("Before signing in again");

    // Signed in again (another tab), then back here: it saves, and the browser's copy goes.
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    await saves.flush();
    expect(saves.getStatus()).toBe("saved");
    expect(await keeper.read(KEY)).toBeNull();
  });

  it.each([
    [404, { error: "not_found" }, "missing"],
    [403, { error: "forbidden" }, "forbidden"],
  ] as const)(
    "%i: the document is gone for this person. Saving stops for good; the text stays on screen to copy",
    async (status, body, why) => {
      fetchMock.mockResolvedValue(json(status, body));
      const saves = new DocSaves(DOC);
      saves.change(snapshot("Typed after it went"));
      await saves.flush();
      expect(saves.getStatus()).toBe("gone");
      expect(saves.goneBecause).toBe(why);
      expect(saves.resumeFrom(0)).not.toBeNull();
      // Nothing tries again: not time, not Retry, not the next change.
      await waitOut();
      await saves.flush();
      saves.change(snapshot("And more"));
      await waitOut();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      // Nothing to offer back later: there's no document to save it to.
      expect(await keeper.read(KEY)).toBeNull();
    },
  );

  it("423: someone else is editing. Saving stops, the text is kept to copy, and the notice names them", async () => {
    fetchMock.mockResolvedValue(json(423, { locked: { holder_name: "Dana Okafor" } }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed while Dana edits"));
    await saves.flush();
    expect(saves.getStatus()).toBe("locked");
    expect(saves.newer).toEqual({ by: "Dana Okafor", at: null });
    expect(saves.dirty()).toBe(true);
    await waitOut();
    saves.change(snapshot("More"));
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("a tab left open on an older build", () => {
  /** A browser whose copy outlives the page, as IndexedDB's does. */
  const lasting = (): TextKeeper => ({
    ...keeper,
    keep: async (key, text) => {
      await keeper.keep(key, text);
      return true;
    },
  });

  it("every save says the document schema this build knows, and so does the text kept in the browser", async () => {
    fetchMock.mockResolvedValue(json(500, { error: "unavailable" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed"));
    await saves.flush();
    const sent = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as unknown;
    expect(sent).toMatchObject({ schema: DOC_SCHEMA, revision: 0 });
    expect(await keeper.read(KEY)).toMatchObject({ schema: DOC_SCHEMA, revision: 0 });
  });

  it("refused as outdated: it stops, keeps the text in the browser for after a reload, and leaving doesn't ask", async () => {
    setTextKeeper(lasting());
    fetchMock.mockResolvedValue(json(400, { error: "outdated" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed in the old tab"));
    await saves.flush();
    expect(saves.getStatus()).toBe("outdated");
    expect(saves.keptForReload).toBe(true);
    expect(saves.asksBeforeLeaving()).toBe(false);
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textOf(await keeper.read(KEY))).toBe("Typed in the old tab");

    // Reloaded: the new build opens the same revision, and offers it back.
    const reopened = new DocSaves(DOC);
    expect(textOf(await reopened.keptCopy())).toBe("Typed in the old tab");
  });

  it("what's typed while it's refused, and before the editor reads only, is kept too", async () => {
    setTextKeeper(lasting());
    let answer!: (res: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("One"));
    const flushed = saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    saves.change(snapshot("One, two"));
    answer(json(400, { error: "outdated" }));
    await flushed;
    expect(textOf(await keeper.read(KEY))).toBe("One, two");
    saves.change(snapshot("One, two, three"));
    await vi.advanceTimersByTimeAsync(0);
    expect(textOf(await keeper.read(KEY))).toBe("One, two, three");
    expect(saves.getStatus()).toBe("outdated");
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("where the browser keeps nothing past the page, leaving still asks", async () => {
    fetchMock.mockResolvedValue(json(400, { error: "outdated" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Only here"));
    await saves.flush();
    expect(saves.getStatus()).toBe("outdated");
    expect(saves.keptForReload).toBe(false);
    expect(saves.asksBeforeLeaving()).toBe(true);
  });

  it("text arriving from a newer build that this one can't show stops it too, with nothing typed", async () => {
    const saves = new DocSaves(DOC);
    saves.outdate();
    expect(saves.getStatus()).toBe("outdated");
    expect(saves.dirty()).toBe(false);
    saves.change(snapshot("Typed after"));
    await waitOut();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("offline", () => {
  it("says Offline as soon as the browser is, keeps the text in the browser, and saves when the connection is back", async () => {
    online = false;
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed on the train"));
    expect(saves.getStatus()).toBe("offline");
    await saves.flush();
    expect(saves.getStatus()).toBe("offline");
    expect(await keeper.read(KEY)).toMatchObject({ revision: 0 });
    expect(textOf(await keeper.read(KEY))).toBe("Typed on the train");
    // Still offline while typing: it doesn't flicker back to Saving.
    saves.change(snapshot("Typed on the train, more"));
    expect(saves.getStatus()).toBe("offline");
    await vi.advanceTimersByTimeAsync(1000);
    expect(textOf(await keeper.read(KEY))).toBe("Typed on the train, more");

    online = true;
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    await saves.flush();
    expect(saves.getStatus()).toBe("saved");
    expect(saves.dirty()).toBe(false);
    expect(await keeper.read(KEY)).toBeNull();
  });

  it("a failure while the browser says it's online is Couldn't save, with Retry, not Offline", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Server away"));
    await saves.flush();
    expect(saves.getStatus()).toBe("error");
    expect(textOf(await keeper.read(KEY))).toBe("Server away");
  });

  it("back online after someone else saved: the stale check refuses it, and the text is kept to copy", async () => {
    online = false;
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Offline edit"));
    await saves.flush();
    online = true;
    fetchMock.mockResolvedValue(
      json(409, {
        stale: {
          revision: 1,
          updated_by_name: "Sam Reyes",
          updated_at: "2026-12-13T15:00:00Z",
          save_id: "0badc0de-0000-4000-8000-000000000001",
        },
      }),
    );
    await saves.flush();
    expect(saves.getStatus()).toBe("stale");
    expect(saves.newer).toEqual({ by: "Sam Reyes", at: "2026-12-13T15:00:00Z" });
    const kept = saves.resumeFrom(0);
    expect(kept?.toJSON()).toEqual(snapshot("Offline edit").toJSON());
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("text kept in the browser, offered back on opening", () => {
  it("is offered while its revision is still the document's", async () => {
    await keeper.keep(KEY, { revision: 3, content: snapshot("Kept").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, revision: 3 });
    expect(textOf(await saves.keptCopy())).toBe("Kept");
  });

  it("isn't offered, and is let go, once the document has a newer revision", async () => {
    await keeper.keep(KEY, { revision: 2, content: snapshot("Old").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, revision: 3 });
    expect(await saves.keptCopy()).toBeNull();
    expect(await keeper.read(KEY)).toBeNull();
  });

  it("isn't offered over text this tab hasn't saved yet, and Discard lets it go", async () => {
    await keeper.keep(KEY, { revision: 0, content: snapshot("Kept").toJSON(), at: 1 });
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed here"));
    expect(await saves.keptCopy()).toBeNull();
    await saves.forgetKept();
    expect(await keeper.read(KEY)).toBeNull();
  });

  it("is another person's own: Sam isn't offered Dana's", async () => {
    await keeper.keep(KEY, { revision: 0, content: snapshot("Dana's").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, person: "5eed0000-0000-4000-8000-000000005a77" });
    expect(await saves.keptCopy()).toBeNull();
    expect(await keeper.read(KEY)).not.toBeNull();
  });
});

describe("Reload while a save is on its way", () => {
  it.each([
    ["fails", () => Promise.reject(new TypeError("offline"))],
    ["answers 500", () => Promise.resolve(json(500, { error: "unavailable" }))],
    ["answers 200", () => Promise.resolve(json(200, { revision: 1 }))],
    ["answers 401", () => Promise.resolve(json(401, { error: "signed_out" }))],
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

  it("is dropped: the request is called off, and nothing it would have left is kept in the browser", async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    online = false;
    const saves = new DocSaves(DOC);
    await keeper.keep(KEY, { revision: 0, content: snapshot("Kept before").toJSON(), at: 1 });
    saves.change(snapshot("In flight"));
    const flushed = saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    saves.discard();
    await flushed;
    await waitOut();
    expect(signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await keeper.read(KEY)).toBeNull();
    expect(saves.dirty()).toBe(false);
  });

  it("whose answer says the newer revision was its own lost attempt sends nothing again", async () => {
    // The first attempt's answer is lost; the second is on its way when Reload is pressed.
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Once"));
    await saves.flush();
    const lost = (JSON.parse(fetchMock.mock.calls[0]![1].body as string) as { attempt: string })
      .attempt;
    let answer!: () => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          answer = () =>
            resolve(
              json(409, {
                stale: {
                  revision: 1,
                  updated_by_name: "Dana Okafor",
                  updated_at: null,
                  save_id: lost,
                },
              }),
            );
        }),
    );
    const flushed = saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    saves.discard();
    answer();
    await flushed;
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
