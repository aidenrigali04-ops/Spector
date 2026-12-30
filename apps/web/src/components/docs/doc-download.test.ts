// @vitest-environment jsdom
import { LEFT_OUT_HEADER, leftOutHeader } from "@spector/core/docs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadDocument } from "./doc-download";

/* A download says what the file couldn't hold, once it's there. */

const notify = vi.fn();
const get = (headers: Record<string, string> = {}) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response("file", { status: 200, headers })));
const download = (format: "docx" | "pdf") =>
  downloadDocument("d1", format, { flush: async () => undefined, saved: () => true, notify });

beforeEach(() => {
  notify.mockReset();
  URL.createObjectURL = () => "blob:file";
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what a download couldn't hold", () => {
  it("is said after a PDF whose fonts don't have a letter", async () => {
    get({ [LEFT_OUT_HEADER]: leftOutHeader({ characters: ["ř"], pictures: 0 })! });
    await download("pdf");
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('has "?" in their place: ř.'), { tone: "danger" });
  });

  it("isn't mentioned when the file has everything", async () => {
    get();
    await download("docx");
    expect(notify).not.toHaveBeenCalled();
  });
});
