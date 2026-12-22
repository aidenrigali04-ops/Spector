// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DownloadCitations } from "./download-citations";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function show(csv: string | null) {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  act(() => root!.render(<DownloadCitations csv={csv} />));
  return el;
}

describe("Download citations", () => {
  it("isn't offered when the report cites no record", () => {
    expect(show(null).querySelector("button")).toBeNull();
  });

  it("saves the citations as a CSV file", async () => {
    const made: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (made.push(b), "blob:x"));
    URL.revokeObjectURL = vi.fn();
    let name = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    const el = show('"Record"\r\n"Renée.pdf"\r\n');
    act(() => el.querySelector("button")!.click());
    expect(name).toBe("spector-citations.csv");
    expect(made[0]!.type).toBe("text/csv;charset=utf-8");
    expect(await made[0]!.text()).toContain("Renée.pdf");
    // The file starts with a byte-order mark, so a spreadsheet reads the accented name as it is.
    expect([...new Uint8Array(await made[0]!.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    await new Promise((r) => setTimeout(r, 5));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
  });
});
