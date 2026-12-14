// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ChipMenu,
  ChipMenuStore,
  ChipSearchFailed,
  fetchChipRecords,
  SEARCH_FAILED,
} from "./chip-menu";
import { DocChips, type ChipPick } from "./extensions/mention";

/*
 * The @ menu when its search doesn't answer (Task 12): a failure is never "nothing found". The menu says the
 * search failed, or that the session ended, in place of the records, and Today, Tomorrow and Date… still follow.
 */

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let editor: Editor | null = null;
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** A real editor with the chips and their menu, searching with `search`. */
function open(search: (args: { query: string; signal: AbortSignal }) => Promise<ChipPick[]>) {
  const store = new ChipMenuStore(search);
  const host = document.createElement("div");
  document.body.append(host);
  editor = new Editor({
    element: host,
    extensions: [
      StarterKit,
      DocChips({ onOpen: () => undefined, items: store.items, render: store.render }),
    ],
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  const menuHost = document.createElement("div");
  document.body.append(menuHost);
  root = createRoot(menuHost);
  act(() => root!.render(<ChipMenu store={store} editor={editor} />));
  return editor;
}

/** Types into the text and lets the debounced search answer. */
async function type(e: Editor, text: string) {
  await act(async () => {
    e.chain().focus().insertContent(text).run();
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

const status = () => document.querySelector('[role="status"]')?.textContent ?? null;
const options = () =>
  [...document.querySelectorAll('[role="option"]')].map(
    (o) => o.querySelector("span")?.textContent ?? "",
  );

describe("the @ menu when the search doesn't answer", () => {
  it("says the session ended, and still offers the dates", async () => {
    const e = open(async () => {
      throw new ChipSearchFailed("signed-out");
    });
    await type(e, "@to");
    expect(status()).toBe("Your session ended. Sign in again.");
    expect(options()).toEqual(["Today", "Tomorrow"]);
    expect(document.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe("Dates");
  });

  it("says the search failed for anything else, even with no date to offer", async () => {
    const e = open(async () => {
      throw new TypeError("Failed to fetch");
    });
    await type(e, "@acme");
    expect(status()).toBe("Couldn't search. Try again.");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("shows nothing for a search that found nothing, and clears the notice once the search answers", async () => {
    let fail = true;
    const e = open(async () => {
      if (fail) throw new ChipSearchFailed("failed");
      return [];
    });
    await type(e, "@acme");
    expect(status()).toBe(SEARCH_FAILED.failed);
    fail = false;
    await type(e, "x");
    expect(status()).toBeNull();
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });
});

describe("fetchChipRecords", () => {
  const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));
  const signal = new AbortController().signal;
  const reason = (error: unknown) => (error instanceof ChipSearchFailed ? error.reason : error);

  it("reads the records in the menu's order", async () => {
    vi.stubGlobal(
      "fetch",
      answer(
        JSON.stringify({
          results: {
            person: [],
            client: [{ id: "c1", label: "Acme", detail: null }],
            matter: [{ id: "m1", label: "Acme v. Roe", detail: "2026-014 · Acme" }],
            document: [],
          },
        }),
      ),
    );
    expect(await fetchChipRecords({ query: "acme", signal })).toEqual([
      { key: "client:c1", kind: "client", id: "c1", label: "Acme", detail: null, date: null },
      {
        key: "matter:m1",
        kind: "matter",
        id: "m1",
        label: "Acme v. Roe",
        detail: "2026-014 · Acme",
        date: null,
      },
    ]);
  });

  it("fails as signed out on a 401 or the search's 404, and as failed otherwise", async () => {
    for (const [status, expected] of [
      [401, "signed-out"],
      [404, "signed-out"],
      [500, "failed"],
      [400, "failed"],
    ] as const) {
      vi.stubGlobal("fetch", answer(JSON.stringify({ error: "x" }), status));
      expect(await fetchChipRecords({ query: "a", signal }).catch(reason)).toBe(expected);
    }
  });

  it("fails on a body that won't read as an answer", async () => {
    for (const body of ["<html>Sign in</html>", JSON.stringify({ nope: true })]) {
      vi.stubGlobal("fetch", answer(body));
      expect(await fetchChipRecords({ query: "a", signal }).catch(reason)).toBe("failed");
    }
  });
});
