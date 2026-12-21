// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { onlyPicture, selectedImage } from "./extensions/image";
import { prepareImage, uploadImage, type PreparedImage } from "./image-upload";

/*
 * Images (Task 19), as the editor and the upload helper see them: only our own images come in through pasted HTML,
 * alt text is set on the selected one, and an upload is started, sent and finished in that order.
 */

const ID = "11111111-2222-4333-8444-555555555555";
let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const make = (html: string) => {
  editor = new Editor({ extensions: DOC_EXTENSIONS, content: html });
  return editor;
};
const imagesIn = (e: Editor) => {
  const found: Record<string, unknown>[] = [];
  e.state.doc.descendants((node) => {
    if (node.type.name === "image") found.push(node.attrs);
  });
  return found;
};

describe("the image node", () => {
  it("takes only our own images from HTML, with their alt text and size", () => {
    const e = make(
      `<p>Seal <img data-image-id="${ID}" src="/api/docs/images/${ID}" alt=" The  seal " width="320" height="160"> and <img src="https://example.com/x.png"> and <img data-image-id="../../x"></p>`,
    );
    expect(imagesIn(e)).toEqual([{ imageId: ID, alt: "The seal", width: 320, height: 160 }]);
  });

  it("writes its id, alt text and size back out, its src built from the id alone", () => {
    const e = make(`<p><img data-image-id="${ID}" alt="Seal" width="320" height="160"></p>`);
    const html = e.getHTML();
    expect(html).toContain(`data-image-id="${ID}"`);
    expect(html).toContain(`src="/api/docs/images/${ID}"`);
    expect(html).toContain('alt="Seal"');
    expect(e.getText()).toBe("");
  });

  it("sets the selected image's alt text, kept to one line", () => {
    const e = make(`<p>A <img data-image-id="${ID}" width="320" height="160"> B</p>`);
    expect(e.commands.setImageAlt("x")).toBe(false);
    let pos = -1;
    e.state.doc.descendants((node, p) => {
      if (node.type.name === "image") pos = p;
    });
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, pos)));
    expect(selectedImage(e.state)?.pos).toBe(pos);
    expect(e.commands.setImageAlt("  Corporate\nseal ")).toBe(true);
    expect(imagesIn(e)[0]).toMatchObject({ alt: "Corporate seal" });
    expect(selectedImage(e.state)?.pos).toBe(pos);
  });
});

describe("a pasted picture", () => {
  it("is the file beside the HTML only when the HTML is just a picture", () => {
    expect(onlyPicture("")).toBe(true);
    expect(onlyPicture('<meta charset="utf-8"><img src="https://example.com/seal.png">')).toBe(true);
    // Excel and Word put a picture of the range beside its HTML: the HTML is what was copied.
    expect(onlyPicture("<table><tr><td></td></tr></table>")).toBe(false);
    expect(onlyPicture("<p>Exhibit A</p><img src=x>")).toBe(false);
    // One of our own images comes in through the HTML, and is made this document's.
    expect(onlyPicture(`<img data-image-id="${ID}">`)).toBe(false);
  });
});

describe("uploading", () => {
  const image: PreparedImage = {
    file: new Blob([new Uint8Array([1])]),
    contentType: "image/png",
    bytes: 1,
    sha256: "a".repeat(64),
    width: 10,
    height: 5,
  };

  it("starts, sends the bytes where the server says, then finishes", async () => {
    const order: string[] = [];
    const calls = {
      start: vi.fn(async (meta: Omit<PreparedImage, "file">) => {
        order.push("start");
        expect(meta).not.toHaveProperty("file");
        return { id: ID, uploadUrl: "/upload/here" };
      }),
      finish: vi.fn(async (id: string) => {
        order.push(`finish ${id}`);
        return { ok: true as const };
      }),
    };
    const put = vi.fn(async (url: string, init?: RequestInit) => {
      order.push(`put ${url} ${(init?.headers as Record<string, string>)["content-type"]}`);
      return new Response(null, { status: 200 });
    });
    expect(await uploadImage(image, calls, put as unknown as typeof fetch)).toEqual({ id: ID });
    expect(order).toEqual(["start", "put /upload/here image/png", `finish ${ID}`]);
  });

  it("says why it didn't: the document's gone, the bytes didn't go, or the check failed", async () => {
    const ok = async () => new Response(null, { status: 200 });
    const start = async () => ({ id: ID, uploadUrl: "/u" });
    expect(
      await uploadImage(image, { start: async () => ({ error: "missing" as const }), finish: vi.fn() }, ok as never),
    ).toEqual({ problem: "missing" });
    expect(
      await uploadImage(image, { start, finish: vi.fn() }, (async () => new Response(null, { status: 500 })) as never),
    ).toEqual({ problem: "failed" });
    expect(
      await uploadImage(image, { start, finish: async () => ({ error: "invalid" as const }) }, ok as never),
    ).toEqual({ problem: "failed" });
  });

  it("refuses a file that isn't one of the four kinds, or is too big, before sending anything", async () => {
    expect(await prepareImage(new Blob(["<svg/>"], { type: "image/svg+xml" }))).toEqual({ problem: "kind" });
    expect(await prepareImage(new Blob([]))).toEqual({ problem: "unreadable" });
    const big = { size: 11 * 1024 * 1024 } as Blob;
    expect(await prepareImage(big)).toEqual({ problem: "size" });
  });
});
