// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOC_EXTENSIONS } from "./doc-body";
import { ImageUploads, onlyPicture, selectedImage, type ImageHost } from "./extensions/image";
import { IMAGE_MESSAGES, prepareImage, uploadImage, type PreparedImage } from "./image-upload";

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

describe("undoing a resize", () => {
  /** A document whose picture has only just been put in, as when an upload finishes, and is selected. */
  const justPutIn = () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    const e = make("<p>Exhibit A.</p>");
    e.view.dispatch(
      e.state.tr.insert(11, e.state.schema.nodes.image!.create({ imageId: ID, alt: "", width: 320, height: 160 })),
    );
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 11)));
    return e;
  };
  afterEach(() => vi.restoreAllMocks());

  it("puts the size back and leaves the picture, however soon after it came: from the Size box", () => {
    const e = justPutIn();
    expect(e.commands.setImageWidth(96)).toBe(true);
    expect(imagesIn(e)).toMatchObject([{ width: 96, height: 48 }]);
    expect(e.commands.undo()).toBe(true);
    expect(imagesIn(e)).toMatchObject([{ width: 320, height: 160 }]);
  });

  it("does the same for a corner drag", () => {
    const e = justPutIn();
    const corner = e.view.dom.querySelector<HTMLElement>("[data-image-handle][data-corner=se]")!;
    const pointer = (type: string, clientX: number) =>
      corner.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
    pointer("pointerdown", 600);
    pointer("pointermove", 300);
    pointer("pointerup", 300);
    expect(imagesIn(e)).toMatchObject([{ width: 300, height: 150 }]);
    e.commands.undo();
    expect(imagesIn(e)).toMatchObject([{ width: 320, height: 160 }]);
  });
});

describe("a picture whose place was deleted while it went up", () => {
  it("is said to have been left out", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 200, height: 100, close: () => undefined }));
    let finish: ((sent: { id: string }) => void) | null = null;
    const host = {
      notify: vi.fn(),
      resolve: async () => null,
      upload: () => new Promise<{ id: string }>((resolve) => (finish = resolve)),
    } satisfies ImageHost;
    editor = new Editor({
      extensions: [...DOC_EXTENSIONS, ImageUploads.configure({ host })],
      content: "<p>Exhibit A.</p><p>Signed.</p>",
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    editor.commands.insertImageFiles([new File([png], "seal.png", { type: "image/png" })], 5);
    await vi.waitFor(() => expect(finish).not.toBeNull());
    editor.view.dispatch(editor.state.tr.delete(0, 12));
    finish!({ id: ID });
    await vi.waitFor(() => expect(host.notify).toHaveBeenCalledWith(IMAGE_MESSAGES.gone));
    expect(imagesIn(editor)).toEqual([]);
    vi.unstubAllGlobals();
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
