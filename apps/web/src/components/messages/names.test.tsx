// @vitest-environment jsdom
import { act, Suspense, use } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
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

  it("leave what the server drew where it is, when they come before the page has taken it over", async () => {
    answers.mockResolvedValueOnce(Response.json(firm("firm-general")));
    let ready = (): void => {};
    const code = new Promise<void>((r) => (ready = r));
    const Page = ({ here }: { here: boolean }) => {
      if (!here) use(code);
      return <p>{useNames().names?.channels[0]?.name ?? "no names yet"}</p>;
    };
    const app = (here: boolean) => (
      <NamesProvider>
        <Suspense fallback="loading">
          <Page here={here} />
        </Suspense>
      </NamesProvider>
    );
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(app(true));
    const drawn = host.querySelector("p")!;
    expect(drawn.textContent).toBe("no names yet");
    const page = await act(async () => hydrateRoot(host, app(false)));
    await settled();
    expect(host.querySelector("p")).toBe(drawn);
    ready();
    await settled();
    expect(host.querySelector("p")).toBe(drawn);
    expect(drawn.textContent).toBe("firm-general");
    act(() => page.unmount());
  });
});
