import { DOC_SCHEMA } from "@spector/core/docs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetEverything,
  keptKey,
  keptPrefix,
  memoryKeeper,
  setTextKeeper,
  type TextKeeper,
} from "./doc-keep";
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
/** Where every tab of Dana's keeps this document's text, and an earlier tab's own key. */
const PREFIX = keptPrefix(PERSON, DOC.id);
const OLD = keptKey(PERSON, DOC.id, "earlier-tab");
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

/** What the browser keeps of this document now: one tab's, the newest. */
const keptNow = async () =>
  (await keeper.readAll(PREFIX)).sort((a, b) => b.text.at - a.text.at)[0]?.text ?? null;

/** A browser whose copy outlives the page, as IndexedDB's does. */
const lasting = (): TextKeeper => ({
  ...keeper,
  keep: async (key, text) => {
    await keeper.keep(key, text);
    return true;
  },
});

/** The text a keeper holds (or keptCopy found), as the editor typed it. */
const textOf = (found: { content: unknown } | { text: { content: unknown } } | null) =>
  (
    (found && "text" in found ? found.text : found)?.content as
      { content?: { content?: { text?: string }[] }[] } | undefined
  )?.content?.[0]?.content?.[0]?.text;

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
    expect(textOf(await keptNow())).toBe("Before signing in again");

    // Signed in again (another tab), then back here: it saves, and the browser's copy goes.
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    await saves.flush();
    expect(saves.getStatus()).toBe("saved");
    expect(await keptNow()).toBeNull();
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
      expect(await keptNow()).toBeNull();
    },
  );

  it("403 read_only: made a viewer while editing. Saving stops, and the text stays in the browser for when they can edit again", async () => {
    fetchMock.mockResolvedValue(json(403, { error: "read_only" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed after the change"));
    await saves.flush();
    expect(saves.getStatus()).toBe("view_only");
    expect(saves.dirty()).toBe(true);
    // Typed in the moment before the editor reads only: kept with the rest, and not sent.
    saves.change(snapshot("Typed after the change, and more"));
    await waitOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textOf(await keptNow())).toBe("Typed after the change, and more");
    // Reloaded and an editor again: offered back.
    saves.discard();
    await vi.advanceTimersByTimeAsync(0);
    const found = await new DocSaves(DOC).keptCopy();
    expect(found).toMatchObject({ kind: "restore" });
    expect(textOf(found)).toBe("Typed after the change, and more");
  });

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
  it("every save says the document schema this build knows, and so does the text kept in the browser", async () => {
    fetchMock.mockResolvedValue(json(500, { error: "unavailable" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed"));
    await saves.flush();
    const sent = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as unknown;
    expect(sent).toMatchObject({ schema: DOC_SCHEMA, revision: 0 });
    expect(await keptNow()).toMatchObject({ schema: DOC_SCHEMA, revision: 0 });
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
    expect(textOf(await keptNow())).toBe("Typed in the old tab");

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
    expect(textOf(await keptNow())).toBe("One, two");
    saves.change(snapshot("One, two, three"));
    await vi.advanceTimersByTimeAsync(0);
    expect(textOf(await keptNow())).toBe("One, two, three");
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
    expect(await keptNow()).toMatchObject({ revision: 0 });
    expect(textOf(await keptNow())).toBe("Typed on the train");
    // Still offline while typing: it doesn't flicker back to Saving.
    saves.change(snapshot("Typed on the train, more"));
    expect(saves.getStatus()).toBe("offline");
    await vi.advanceTimersByTimeAsync(1000);
    expect(textOf(await keptNow())).toBe("Typed on the train, more");

    online = true;
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    await saves.flush();
    expect(saves.getStatus()).toBe("saved");
    expect(saves.dirty()).toBe(false);
    expect(await keptNow()).toBeNull();
  });

  it("a failure while the browser says it's online is Couldn't save, with Retry, not Offline", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Server away"));
    await saves.flush();
    expect(saves.getStatus()).toBe("error");
    expect(textOf(await keptNow())).toBe("Server away");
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

describe("refused for someone else's newer text", () => {
  const STALE = {
    stale: {
      revision: 1,
      updated_by_name: "Sam Reyes",
      updated_at: "2026-12-13T15:00:00Z",
      save_id: null,
    },
  };

  it("keeps the text in the browser, and Reload leaves it there for the reloaded editor to offer as a conflict", async () => {
    fetchMock.mockResolvedValue(json(409, STALE));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Mine"));
    await saves.flush();
    expect(saves.getStatus()).toBe("stale");
    expect(textOf(await keptNow())).toBe("Mine");
    saves.discard();
    await vi.advanceTimersByTimeAsync(0);
    const reopened = new DocSaves({ ...DOC, revision: 1 });
    const found = await reopened.keptCopy();
    expect(found).toMatchObject({ kind: "conflict" });
    expect(textOf(found)).toBe("Mine");
  });

  it("gone for this person: nothing is kept", async () => {
    fetchMock.mockResolvedValue(json(404, { error: "not_found" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Mine"));
    await saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(await keptNow()).toBeNull();
  });
});

describe("who typed it", () => {
  it("every save names the person, so it isn't saved as whoever signs in to this browser next", async () => {
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Mine"));
    await saves.flush();
    const sent = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as unknown;
    expect(sent).toMatchObject({ person: PERSON });
  });

  it("kept text says who, which firm and which document", async () => {
    fetchMock.mockResolvedValue(json(500, { error: "unavailable" }));
    const saves = new DocSaves({ ...DOC, firm: "f1" });
    saves.change(snapshot("Mine"));
    await saves.flush();
    expect(await keptNow()).toMatchObject({ person: PERSON, firm: "f1", doc: DOC.id });
  });
});

describe("outdated by newer text arriving while a save is on its way", () => {
  it("keeps the text being sent, in the browser too", async () => {
    setTextKeeper(lasting());
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("On its way"));
    void saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    saves.outdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(saves.getStatus()).toBe("outdated");
    expect(saves.dirty()).toBe(true);
    expect(saves.resumeFrom(0)?.toJSON()).toEqual(snapshot("On its way").toJSON());
    expect(textOf(await keptNow())).toBe("On its way");
    expect(saves.keptForReload).toBe(true);
  });

  it("the save on its way is kept as one that may land: a revision it made reads as saved after a reload", async () => {
    const keep = lasting();
    setTextKeeper(keep);
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("On its way"));
    void saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)) as { attempt: string };
    saves.outdate();
    await vi.advanceTimersByTimeAsync(0);
    const kept = await keptNow();
    expect(kept?.sentAs).toEqual([sent.attempt]);
    const reopened = new DocSaves({ ...DOC, revision: 1, saveId: sent.attempt });
    expect(await reopened.keptCopy()).toBeNull();
  });
});

describe("signing out", () => {
  it("lets go of everything kept, and a save failing on the way out keeps nothing again", async () => {
    await keeper.keep(OLD, { revision: 0, content: snapshot("Earlier").toJSON(), at: 1 });
    await forgetEverything();
    expect(await keptNow()).toBeNull();
    fetchMock.mockResolvedValue(json(401, { error: "signed_out" }));
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed as they left"));
    await saves.flush();
    expect(await keptNow()).toBeNull();
  });
});

describe("text kept in the browser, offered back on opening", () => {
  it("is offered while its revision is still the document's", async () => {
    await keeper.keep(OLD, { revision: 3, content: snapshot("Kept").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, revision: 3 });
    expect(textOf(await saves.keptCopy())).toBe("Kept");
  });

  it("typed on a revision someone has since saved over: never let go, offered as a conflict to compare", async () => {
    await keeper.keep(OLD, { revision: 2, content: snapshot("Old").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, revision: 3 });
    const found = await saves.keptCopy();
    expect(found).toMatchObject({ kind: "conflict", key: OLD });
    expect(textOf(found)).toBe("Old");
    expect(await keptNow()).not.toBeNull();
    // Discard (or saved as a separate draft) is what lets it go.
    await saves.forgetKeptAt(OLD);
    expect(await saves.keptCopy()).toBeNull();
  });

  it("a conflict is offered over text this tab hasn't saved yet, where a restore isn't", async () => {
    await keeper.keep(OLD, { revision: 2, content: snapshot("Old").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, revision: 3 });
    saves.change(snapshot("Typed here"));
    expect(await saves.keptCopy()).toMatchObject({ kind: "conflict" });
  });

  it("its own lost save made the revision since: that text is saved, and let go", async () => {
    const attempt = "a11e0000-0000-4000-8000-000000000001";
    await keeper.keep(OLD, {
      revision: 2,
      content: snapshot("Sent").toJSON(),
      at: 1,
      attempts: [attempt],
      sentAs: [attempt],
    });
    const saves = new DocSaves({ ...DOC, revision: 3, saveId: attempt });
    expect(await saves.keptCopy()).toBeNull();
    expect(await keptNow()).toBeNull();
  });

  it("an earlier lost save of its own made the revision since, then more was typed: offered to restore, not as a conflict", async () => {
    const attempt = "a11e0000-0000-4000-8000-000000000002";
    await keeper.keep(OLD, {
      revision: 2,
      content: snapshot("Sent, then more").toJSON(),
      at: 1,
      attempts: [attempt],
      sentAs: [],
    });
    const saves = new DocSaves({ ...DOC, revision: 3, saveId: attempt });
    const found = await saves.keptCopy();
    expect(found).toMatchObject({ kind: "restore", text: { revision: 3 } });
    expect(textOf(found)).toBe("Sent, then more");
  });

  it("someone else's save made the revision since: a conflict, even with lost saves of its own", async () => {
    await keeper.keep(OLD, {
      revision: 2,
      content: snapshot("Mine").toJSON(),
      at: 1,
      attempts: ["a11e0000-0000-4000-8000-000000000003"],
      sentAs: ["a11e0000-0000-4000-8000-000000000003"],
    });
    const saves = new DocSaves({
      ...DOC,
      revision: 3,
      saveId: "5a700000-0000-4000-8000-000000000001",
    });
    expect(await saves.keptCopy()).toMatchObject({ kind: "conflict" });
  });

  it("kept by a newer build: neither restored nor saved apart here, and left for that build", async () => {
    await keeper.keep(OLD, {
      revision: 0,
      schema: DOC_SCHEMA + 1,
      content: snapshot("New").toJSON(),
      at: 1,
    });
    expect(await new DocSaves(DOC).keptCopy()).toBeNull();
    expect(await keptNow()).not.toBeNull();
  });

  it("bound to its firm and document: another firm's, or another document's, isn't offered", async () => {
    await keeper.keep(OLD, {
      revision: 0,
      content: snapshot("Elsewhere").toJSON(),
      at: 1,
      firm: "f1",
    });
    expect(await new DocSaves({ ...DOC, firm: "f2" }).keptCopy()).toBeNull();
    expect(await new DocSaves({ ...DOC, firm: "f1" }).keptCopy()).toMatchObject({
      kind: "restore",
    });
    await keeper.forget(OLD);
    await keeper.keep(OLD, {
      revision: 0,
      content: snapshot("Other doc").toJSON(),
      at: 1,
      doc: "another",
    });
    expect(await new DocSaves(DOC).keptCopy()).toBeNull();
  });

  it("restored here: the earlier tab's copy goes once this tab's text saves, not before", async () => {
    await keeper.keep(OLD, { revision: 0, content: snapshot("Kept").toJSON(), at: 1 });
    fetchMock.mockResolvedValue(json(500, { error: "unavailable" }));
    const saves = new DocSaves(DOC);
    saves.adoptKept(OLD);
    saves.change(snapshot("Kept"));
    await saves.flush();
    expect(await keeper.read(OLD)).not.toBeNull();
    fetchMock.mockResolvedValue(json(200, { revision: 1 }));
    await saves.flush();
    expect(await keeper.readAll(PREFIX)).toEqual([]);
  });

  it("isn't offered over text this tab hasn't saved yet, and Discard lets it go", async () => {
    await keeper.keep(OLD, { revision: 0, content: snapshot("Kept").toJSON(), at: 1 });
    const saves = new DocSaves(DOC);
    saves.change(snapshot("Typed here"));
    expect(await saves.keptCopy()).toBeNull();
    await saves.forgetKeptAt(OLD);
    expect(await keeper.read(OLD)).toBeNull();
  });

  it("is another person's own: Sam isn't offered Dana's", async () => {
    await keeper.keep(OLD, { revision: 0, content: snapshot("Dana's").toJSON(), at: 1 });
    const saves = new DocSaves({ ...DOC, person: "5eed0000-0000-4000-8000-000000005a77" });
    expect(await saves.keptCopy()).toBeNull();
    expect(await keptNow()).not.toBeNull();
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
    await keeper.keep(OLD, { revision: 0, content: snapshot("Kept before").toJSON(), at: 1 });
    saves.change(snapshot("In flight"));
    const flushed = saves.flush();
    await vi.advanceTimersByTimeAsync(0);
    saves.discard();
    await flushed;
    await waitOut();
    expect(signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // This tab leaves nothing; an earlier tab's copy isn't this tab's to drop.
    expect((await keeper.readAll(PREFIX)).map((e) => e.key)).toEqual([OLD]);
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
