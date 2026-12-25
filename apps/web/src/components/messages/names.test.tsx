// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchNames } from "@/server/messages/search";
import { NamesProvider, useNames } from "./names";

const firm = (...channels: string[]): SearchNames => ({ channels: channels.map((name) => ({ id: name, name, archived: false })), people: [{ id: "sam", name: "Sam Reyes" }] });
const answers = vi.fn<() => Promise<Response>>();
const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

let root: Root;
let names: ReturnType<typeof useNames>;
function Reader() {
  // eslint-disable-next-line react-hooks/globals -- a test's own handle
  names = useNames();
  return null;
}
const show = async () => {
  await act(async () => root.render(<NamesProvider><Reader /></NamesProvider>));
  await settled();
};
const called = () => names.names?.channels.map((c) => c.name);
const again = async () => {
  act(() => names.refresh());
  await settled();
};

let now = 0;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("fetch", answers);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  answers.mockReset();
});

describe("the firm's names", () => {
  it("are read once for all of Messages, and again when they're asked for a while later", async () => {
    answers.mockResolvedValueOnce(Response.json(firm("firm-general")));
    await show();
    expect(answers).toHaveBeenCalledExactlyOnceWith("/api/messages/names");
    expect(called()).toEqual(["firm-general"]);

    now += 5_000;
    await again();
    expect(answers).toHaveBeenCalledOnce();

    now += 5_000;
    answers.mockResolvedValueOnce(Response.json(firm("firm-general", "vendor-nda")));
    act(() => names.refresh());
    // Those it had stay until the new ones are here.
    expect(called()).toEqual(["firm-general"]);
    await settled();
    expect(called()).toEqual(["firm-general", "vendor-nda"]);
  });

  it("are none when they can't be read, and are asked for again the next time", async () => {
    answers.mockRejectedValueOnce(new TypeError("offline"));
    await show();
    expect(names.names).toEqual({ channels: [], people: [] });

    answers.mockResolvedValueOnce(Response.json(firm("firm-general")));
    await again();
    expect(called()).toEqual(["firm-general"]);
    now += 60_000;
    answers.mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 500 }));
    await again();
    expect(called()).toEqual(["firm-general"]);
  });
});
