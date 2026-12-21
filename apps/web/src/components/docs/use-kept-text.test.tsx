// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { keptKey, memoryKeeper, setTextKeeper, type TextKeeper } from "./doc-keep";
import { DocSaves } from "./doc-saves";
import { useKeptText } from "./use-kept-text";

/*
 * Kept text offered back on opening, and never put on a revision it didn't see: newer text arriving after the
 * offer (a lease handed over with it, a page kept for Back while someone saved) turns it into a conflict, and
 * Restore reads it again. Nothing is let go but by settle (Discard, or saved as a separate draft).
 */

const PERSON = "5eed0000-0000-4000-8000-00000000da7a";
const DOC = {
  id: "d0c00000-0000-4000-8000-000000000001",
  revision: 5,
  title: "Brief",
  person: PERSON,
};
const KEY = keptKey(PERSON, DOC.id, "earlier-tab");
const typed = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

let keeper: TextKeeper;
let root: Root | undefined;
let shown: ReturnType<typeof useKeptText>;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  keeper = memoryKeeper();
  setTextKeeper(keeper);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  setTextKeeper(null);
});

function Probe({
  saves,
  ready,
  report,
}: {
  saves: DocSaves;
  ready: boolean;
  report: (value: ReturnType<typeof useKeptText>) => void;
}) {
  // Loaded throughout; `ready` says whether it can edit.
  const value = useKeptText(saves, true, ready);
  useEffect(() => report(value));
  return null;
}

async function render(saves: DocSaves, ready: boolean) {
  root ??= createRoot(document.createElement("div"));
  await act(async () =>
    root!.render(
      <Probe
        saves={saves}
        ready={ready}
        report={(value) => {
          shown = value;
        }}
      />,
    ),
  );
}

describe("kept text, offered back", () => {
  it("is offered once the editor can edit, while it was typed on the document's revision; Restore gives it", async () => {
    await keeper.keep(KEY, { revision: 5, content: typed("Kept at 5."), at: 1 });
    const saves = new DocSaves(DOC);
    await render(saves, false);
    expect(shown.offer).toBeNull();
    await render(saves, true);
    expect(shown.offer).toMatchObject({ text: { revision: 5 } });
    let restored: unknown;
    await act(async () => {
      restored = await shown.restore();
    });
    expect(restored).toMatchObject({
      key: KEY,
      text: { revision: 5, content: typed("Kept at 5.") },
    });
    expect(shown.offer).toBeNull();
  });

  it("newer text after the offer (a hand-over, Back): no offer, Restore gives nothing, and it's a conflict, still kept", async () => {
    await keeper.keep(KEY, { revision: 5, content: typed("Kept at 5."), at: 1 });
    const saves = new DocSaves(DOC);
    await render(saves, true);
    expect(shown.offer).not.toBeNull();

    // Sam saved 6 and 7, and the editor takes the lease with revision 7: the editor shows it.
    expect(saves.adopt(7)).toBe(true);
    await render(saves, true);
    expect(shown.offer).toBeNull();

    // A Restore that slipped through finds nothing to put back: the copy is offered to compare instead.
    let restored: unknown = "not yet";
    await act(async () => {
      restored = await shown.restore();
    });
    expect(restored).toBeNull();
    expect(shown.conflict).toMatchObject({ key: KEY });
    expect(await keeper.read(KEY)).not.toBeNull();
  });

  it("withdrawn when newer text arrives, even before the page draws again: a conflict then", async () => {
    await keeper.keep(KEY, { revision: 5, content: typed("Kept at 5."), at: 1 });
    const saves = new DocSaves(DOC);
    await render(saves, true);
    expect(shown.offer).not.toBeNull();
    expect(saves.adopt(6)).toBe(true);
    await act(async () => shown.withdraw());
    expect(shown.offer).toBeNull();
    await vi.waitFor(() => expect(shown.conflict).toMatchObject({ key: KEY }));
    expect(await keeper.read(KEY)).not.toBeNull();
  });

  it("isn't offered to a reader, nor once something is typed here", async () => {
    await keeper.keep(KEY, { revision: 5, content: typed("Kept at 5."), at: 1 });
    const saves = new DocSaves(DOC);
    await render(saves, false);
    expect(shown.offer).toBeNull();
    await render(saves, true);
    expect(shown.offer).not.toBeNull();
    saves.change({ toJSON: () => typed("Typed instead.") });
    await render(saves, true);
    expect(shown.offer).toBeNull();
    saves.discard();
  });

  it("kept at an older revision than the document's: never offered to restore, but to compare, and kept", async () => {
    await keeper.keep(KEY, { revision: 4, content: typed("Kept at 4."), at: 1 });
    const saves = new DocSaves(DOC);
    await render(saves, false);
    // Comparing needs no lease: a reader of the moment (someone else editing) is offered it too.
    expect(shown.conflict).toMatchObject({ key: KEY });
    await render(saves, true);
    expect(shown.offer).toBeNull();
    expect(await keeper.read(KEY)).not.toBeNull();
  });

  it("settled (Discard, or saved apart): let go, and the next kept copy is offered", async () => {
    const OTHER = keptKey(PERSON, DOC.id, "another-tab");
    await keeper.keep(KEY, { revision: 4, content: typed("Kept at 4."), at: 2 });
    await keeper.keep(OTHER, { revision: 3, content: typed("Kept at 3."), at: 1 });
    const saves = new DocSaves(DOC);
    await render(saves, true);
    expect(shown.conflict).toMatchObject({ key: KEY });
    await act(async () => shown.settle(KEY));
    expect(await keeper.read(KEY)).toBeNull();
    expect(shown.conflict).toMatchObject({ key: OTHER });
  });
});
