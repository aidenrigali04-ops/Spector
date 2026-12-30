import {
  altTextOf,
  fitImage,
  heightFor,
  IMAGE,
  imageWidthOf,
  MIN_IMAGE_WIDTH,
} from "@spector/core/docs";
import { Extension, Node } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "@tiptap/pm/view";
import { IMAGE_MESSAGES, prepareImage, type ImageProblem, type PreparedImage } from "../image-upload";
import { asItIs } from "./suggestions";

/*
 * Images in a document's text (Task 19): an inline atom, `image`, that keeps the id of the firm's stored image,
 * its alt text and the size it's shown at. It's drawn from /api/docs/images/<id>, which checks the matter's wall,
 * in a box of its own size from the start, so the pages are laid out before it loads. Selected in text that can
 * be edited, it has a handle at each corner: dragged, the image keeps its shape and the change is one undo step.
 * Format > Image > Size does the same from the keyboard (image-dialogs.tsx).
 *
 * ImageUploads, each editor's own: files pasted, dropped or picked under Insert > Image go up through the page's
 * host, a placeholder standing where each will go; images pasted from another document are made this document's
 * own, or taken out when the person can't have them. (File > Make a copy copies the original's on the server.)
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Where the page reads an image from. */
export const imageSrc = (id: string) => `/api/docs/images/${id}`;

export interface ImageAttrs {
  imageId: string | null;
  alt: string;
  width: number | null;
  height: number | null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    image: {
      /** The selected image's alt text. */
      setImageAlt: (alt: string) => ReturnType;
      /** The selected image's shown width, its height following; "original" for its own size, within the text. */
      setImageWidth: (width: number | "original") => ReturnType;
      /** Uploads image files to `at` (the selection when unset), each standing in a placeholder meanwhile. */
      insertImageFiles: (files: readonly File[], at?: number) => ReturnType;
    };
  }
}

/** The image the selection is, if it is one. */
export function selectedImage(state: EditorState): { pos: number; node: ProseMirrorNode } | null {
  const { selection } = state;
  return selection instanceof NodeSelection && selection.node.type.name === IMAGE
    ? { pos: selection.from, node: selection.node }
    : null;
}

/** The image's own size, from its drawn element once it has loaded; null before. */
export function naturalSizeOf(view: EditorView, pos: number): { width: number; height: number } | null {
  const img = (view.nodeDOM(pos) as HTMLElement | null)?.querySelector?.("img");
  return img && img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null;
}

/** How wide a block at `pos` lets an image be: its own width (a table cell's, a list item's), else the text's. */
function roomAt(view: EditorView, pos: number): number {
  const dom = view.nodeDOM(pos) as HTMLElement | null;
  const block = dom?.parentElement?.closest<HTMLElement>("p, h1, h2, h3, li, td, th");
  return Math.max(MIN_IMAGE_WIDTH, block?.clientWidth || view.dom.clientWidth || 624);
}

/** How tall a page's text is, from the paged view's variable; a Letter page's when there's none. */
function pageTextHeight(view: EditorView): number {
  const value = parseFloat(getComputedStyle(view.dom).getPropertyValue("--page-text-h"));
  return Number.isFinite(value) && value > 0 ? value : 864;
}

/* ───────────────────────────── the node and its view ───────────────────────────── */

const CORNERS = ["nw", "ne", "sw", "se"] as const;
type Corner = (typeof CORNERS)[number];

const HANDLE =
  "absolute z-[1] size-2.5 rounded-[2px] border border-paper bg-cta shadow-sm touch-none data-[corner=ne]:cursor-nesw-resize data-[corner=nw]:cursor-nwse-resize data-[corner=se]:cursor-nwse-resize data-[corner=sw]:cursor-nesw-resize";
const HANDLE_AT: Record<Corner, string> = {
  nw: "-top-1.5 -left-1.5",
  ne: "-top-1.5 -right-1.5",
  sw: "-bottom-1.5 -left-1.5",
  se: "-bottom-1.5 -right-1.5",
};

class ImageView implements NodeView {
  dom: HTMLElement;
  private img: HTMLImageElement;
  private handles: HTMLElement[] = [];
  private drag: {
    corner: Corner;
    startX: number;
    startWidth: number;
    scale: number;
    room: number;
    width: number;
    pointer: number;
    handle: HTMLElement;
  } | null = null;

  constructor(
    private node: ProseMirrorNode,
    private view: EditorView,
    private getPos: () => number | undefined,
  ) {
    this.dom = document.createElement("span");
    this.dom.dataset.image = "";
    this.img = document.createElement("img");
    this.img.draggable = false;
    this.img.decoding = "async";
    this.img.addEventListener("error", this.onError);
    this.img.addEventListener("load", this.onLoad);
    const broken = document.createElement("span");
    broken.dataset.imageBroken = "";
    broken.textContent = "Image unavailable";
    this.dom.append(this.img, broken);
    this.render();
  }

  private render(): void {
    const { imageId, alt, width, height } = this.node.attrs as ImageAttrs;
    const src = imageId && UUID.test(imageId) ? imageSrc(imageId) : "";
    if (this.img.getAttribute("src") !== src) {
      delete this.dom.dataset.broken;
      if (src) this.img.src = src;
      else this.img.removeAttribute("src");
    }
    this.img.alt = alt;
    if (width) {
      this.dom.style.width = `${width}px`;
      this.dom.style.aspectRatio = height ? `${width} / ${height}` : "";
    } else {
      this.dom.style.width = "";
      this.dom.style.aspectRatio = "";
    }
  }

  private onError = () => {
    this.dom.dataset.broken = "true";
  };

  private onLoad = () => {
    delete this.dom.dataset.broken;
  };

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    if (!this.drag) this.render();
    return true;
  }

  selectNode(): void {
    this.dom.classList.add("ProseMirror-selectednode");
    if (!this.view.editable || this.handles.length) return;
    this.handles = CORNERS.map((corner) => {
      const handle = document.createElement("span");
      handle.className = `${HANDLE} ${HANDLE_AT[corner]}`;
      handle.dataset.corner = corner;
      handle.dataset.imageHandle = "";
      handle.setAttribute("aria-hidden", "true");
      handle.addEventListener("pointerdown", this.onHandleDown);
      this.dom.append(handle);
      return handle;
    });
  }

  deselectNode(): void {
    this.dom.classList.remove("ProseMirror-selectednode");
    this.cancel();
    for (const handle of this.handles) {
      handle.removeEventListener("pointerdown", this.onHandleDown);
      handle.remove();
    }
    this.handles = [];
  }

  private onHandleDown = (event: PointerEvent) => {
    if (event.button !== 0 || !this.view.editable) return;
    const pos = this.getPos();
    if (pos === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture?.(event.pointerId);
    const rect = this.dom.getBoundingClientRect();
    const width = this.dom.offsetWidth || rect.width;
    this.drag = {
      corner: handle.dataset.corner as Corner,
      startX: event.clientX,
      startWidth: width,
      // The page may be zoomed: the pointer moves in screen pixels, the width is the page's.
      scale: width > 0 ? rect.width / width : 1,
      room: roomAt(this.view, pos),
      width,
      pointer: event.pointerId,
      handle,
    };
    this.dom.dataset.resizing = "true";
    handle.addEventListener("pointermove", this.onHandleMove);
    handle.addEventListener("pointerup", this.onHandleUp);
    handle.addEventListener("pointercancel", this.onHandleCancel);
    window.addEventListener("keydown", this.onKey, true);
  };

  private onHandleMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    const dx = (event.clientX - drag.startX) / (drag.scale || 1);
    const grow = drag.corner === "ne" || drag.corner === "se" ? dx : -dx;
    drag.width = Math.round(
      Math.min(drag.room, Math.max(MIN_IMAGE_WIDTH, drag.startWidth + grow)),
    );
    this.dom.style.width = `${drag.width}px`;
  };

  private onHandleUp = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    this.end();
    const pos = this.getPos();
    if (pos === undefined || drag.width === Math.round(drag.startWidth)) {
      this.render();
      return;
    }
    resizeImage(this.view, pos, drag.width);
  };

  private onHandleCancel = () => this.cancel();

  private onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !this.drag) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
  };

  /** Ends a drag without changing the image. */
  private cancel(): void {
    if (!this.drag) return;
    this.end();
    this.render();
  }

  private end(): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    delete this.dom.dataset.resizing;
    drag.handle.releasePointerCapture?.(drag.pointer);
    drag.handle.removeEventListener("pointermove", this.onHandleMove);
    drag.handle.removeEventListener("pointerup", this.onHandleUp);
    drag.handle.removeEventListener("pointercancel", this.onHandleCancel);
    window.removeEventListener("keydown", this.onKey, true);
  }

  /** A handle's presses are its own; the rest select and drag the image as ProseMirror does. */
  stopEvent(event: Event): boolean {
    const target = event.target as Element | null;
    return Boolean(target?.closest?.("[data-image-handle]"));
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.end();
    this.img.removeEventListener("error", this.onError);
    this.img.removeEventListener("load", this.onLoad);
  }
}

/** Shows the image at `pos` at `width`, its height following its shape, as one undo step; it stays selected. */
function resizeImage(view: EditorView, pos: number, width: number): boolean {
  const node = view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== IMAGE) return false;
  const attrs = node.attrs as ImageAttrs;
  const shape =
    naturalSizeOf(view, pos) ??
    (attrs.width && attrs.height ? { width: attrs.width, height: attrs.height } : null);
  const height = shape ? heightFor(width, shape) : attrs.height;
  // Its own step, however soon after what came before it (the picture going in, or the last drag).
  const tr = closeHistory(view.state.tr).setNodeMarkup(pos, undefined, { ...attrs, width, height });
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(tr);
  return true;
}

export const Image = Node.create({
  name: IMAGE,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (el) => {
          const id = el.getAttribute("data-image-id");
          return id && UUID.test(id) ? id : null;
        },
        renderHTML: (attrs) =>
          attrs.imageId
            ? { "data-image-id": attrs.imageId, src: imageSrc(String(attrs.imageId)) }
            : {},
      },
      alt: {
        default: "",
        parseHTML: (el) => altTextOf(el.getAttribute("alt")),
        renderHTML: (attrs) => ({ alt: altTextOf(attrs.alt) }),
      },
      width: {
        default: null,
        parseHTML: (el) => imageWidthOf(el.getAttribute("width")),
        renderHTML: (attrs) => (attrs.width ? { width: String(attrs.width) } : {}),
      },
      height: {
        default: null,
        parseHTML: (el) => imageWidthOf(el.getAttribute("height")),
        renderHTML: (attrs) => (attrs.height ? { height: String(attrs.height) } : {}),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "img[data-image-id]",
        getAttrs: (el) => (UUID.test((el as HTMLElement).getAttribute("data-image-id") ?? "") ? null : false),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", HTMLAttributes];
  },

  renderText() {
    return "";
  },

  addNodeView() {
    return ({ node, view, getPos }) => new ImageView(node, view, getPos as () => number | undefined);
  },

  addCommands() {
    return {
      setImageAlt:
        (alt) =>
        ({ state, tr, dispatch }) => {
          const image = selectedImage(state);
          if (!image) return false;
          if (dispatch) {
            tr.setNodeMarkup(image.pos, undefined, { ...image.node.attrs, alt: altTextOf(alt) });
            tr.setSelection(NodeSelection.create(tr.doc, image.pos));
          }
          return true;
        },
      setImageWidth:
        (width) =>
        ({ state, view, tr, dispatch }) => {
          const image = selectedImage(state);
          if (!image) return false;
          const attrs = image.node.attrs as ImageAttrs;
          const room = roomAt(view, image.pos);
          const natural = naturalSizeOf(view, image.pos);
          const shape = natural ?? (attrs.width && attrs.height ? { width: attrs.width, height: attrs.height } : null);
          if (!shape) return false;
          const size =
            width === "original"
              ? fitImage(shape, { width: room, height: Number.POSITIVE_INFINITY })
              : (() => {
                  const w = Math.min(room, imageWidthOf(width) ?? MIN_IMAGE_WIDTH);
                  return { width: w, height: heightFor(w, shape) };
                })();
          if (dispatch) {
            closeHistory(tr).setNodeMarkup(image.pos, undefined, { ...attrs, ...size });
            tr.setSelection(NodeSelection.create(tr.doc, image.pos));
          }
          return true;
        },
    };
  },
});

/* ───────────────────────────── uploads and copies ───────────────────────────── */

export interface ImageHost {
  /** Puts a checked image into this document: its id, or why not. */
  upload: (image: PreparedImage) => Promise<{ id: string } | { problem: ImageProblem }>;
  /**
   * Images pasted in that may be another document's (at most MAX_RESOLVE at a time): for each id, this document's
   * own id for it, "missing" when the person can't have it, or "failed" to leave it be. Null when the call failed.
   */
  resolve: (ids: string[]) => Promise<Record<string, string> | null>;
  /** Says what went wrong, in the page's toast. */
  notify: (message: string) => void;
}

export const imageUploadsKey = new PluginKey<DecorationSet>("imageUploads");

/**
 * A placeholder put in, or taken out; when an image took its place, the placeholders of files picked after it at
 * that place move after the image, so several files keep the order they were picked in.
 */
type UploadMeta =
  | { add: { id: number; pos: number } }
  | { remove: number; after?: { ids: number[]; pos: number } };

/** The most ids one resolve call asks about. */
const MAX_RESOLVE = 200;

let nextUpload = 1;

const placeholderAt = (pos: number, uploadId: number) =>
  Decoration.widget(pos, placeholder, { uploadId, side: -1 });

function placeholder(): HTMLElement {
  const el = document.createElement("span");
  el.dataset.imageUploading = "";
  el.setAttribute("role", "status");
  el.textContent = "Uploading image…";
  return el;
}

const findUpload = (state: EditorState, id: number): number | null => {
  const found = imageUploadsKey.getState(state)?.find(undefined, undefined, (spec) => spec.uploadId === id);
  return found?.length ? found[0]!.from : null;
};

/** The position nearest `pos` an inline image may go, or null when there's none in reach. */
function placeFor(state: EditorState, pos: number): number | null {
  const type = state.schema.nodes[IMAGE];
  if (!type) return null;
  const $pos = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)));
  const at = $pos.parent.inlineContent ? $pos : TextSelection.near($pos).$from;
  if (!at.parent.inlineContent) return null;
  const index = at.index();
  return at.parent.canReplaceWith(index, index, type) ? at.pos : null;
}

/** Whether an image may go at the selection (not in code). */
export const canInsertImage = (state: EditorState): boolean => placeFor(state, state.selection.from) !== null;

function startUploads(view: EditorView, files: readonly File[], at: number, host: ImageHost): boolean {
  const pos = placeFor(view.state, at);
  if (pos === null) {
    host.notify(IMAGE_MESSAGES.place);
    return false;
  }
  for (const file of files) {
    const id = nextUpload++;
    view.dispatch(
      view.state.tr.setMeta(imageUploadsKey, { add: { id, pos } } satisfies UploadMeta).setMeta("addToHistory", false),
    );
    void upload(view, file, id, host);
  }
  return true;
}

async function upload(view: EditorView, file: File, id: number, host: ImageHost): Promise<void> {
  /** Whether it went in: false when the text it was going into was deleted while it went up. */
  const done = (insert?: (tr: Transaction, pos: number) => number | null): boolean => {
    if (view.isDestroyed) return true;
    const pos = findUpload(view.state, id);
    const tr = view.state.tr;
    const placed = pos !== null && insert ? insert(tr, pos) : null;
    if (placed === null) {
      tr.setMeta("addToHistory", false);
      tr.setMeta(imageUploadsKey, { remove: id } satisfies UploadMeta);
    } else {
      // Files picked after this one, waiting at the same place, go after its image.
      const later = (imageUploadsKey.getState(view.state)?.find(pos!, pos!) ?? [])
        .map((d) => (d.spec as { uploadId: number }).uploadId)
        .filter((other) => other > id);
      tr.setMeta(imageUploadsKey, { remove: id, after: { ids: later, pos: placed + 1 } } satisfies UploadMeta);
    }
    view.dispatch(tr);
    return placed !== null;
  };
  const prepared = await prepareImage(file);
  if ("problem" in prepared) {
    done();
    host.notify(IMAGE_MESSAGES[prepared.problem]);
    return;
  }
  const sent = await host.upload(prepared);
  if ("problem" in sent) {
    done();
    host.notify(IMAGE_MESSAGES[sent.problem]);
    return;
  }
  const went = done((tr, pos) => {
    const type = tr.doc.type.schema.nodes[IMAGE];
    const place = placeFor(view.state, pos);
    if (!type || place === null) return null;
    const box = { width: roomAt(view, place), height: pageTextHeight(view) * 0.9 };
    const size = fitImage(prepared, box);
    const caretHere = tr.selection.empty && tr.selection.from === place;
    closeHistory(tr).insert(place, type.create({ imageId: sent.id, alt: "", ...size }));
    if (caretHere) tr.setSelection(TextSelection.create(tr.doc, place + 1));
    return place;
  });
  if (!went) host.notify(IMAGE_MESSAGES.gone);
}

const imageFiles = (list: FileList | null | undefined): File[] =>
  Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || f.type === "");

/**
 * Whether a paste's HTML is only a picture (a picture copied from a web page), so the file beside it is what was
 * meant. Not when it holds text or a table (Excel and Word put a picture of a range beside its HTML), or one of our
 * own images, which comes in through the HTML.
 */
export function onlyPicture(html: string): boolean {
  if (!html.trim()) return true;
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (doc.querySelector("img[data-image-id], table")) return false;
  return (doc.body.textContent ?? "").trim() === "";
}

/** Image ids in what a transaction put in (a paste, a drop, an undo). */
function idsPutIn(tr: Transaction): string[] {
  const ids = new Set<string>();
  tr.mapping.maps.forEach((map, i) => {
    const rest = tr.mapping.slice(i + 1);
    map.forEach((_os, _oe, start, end) => {
      const from = rest.map(start, -1);
      const to = rest.map(end, 1);
      if (to <= from) return;
      tr.doc.nodesBetween(from, to, (node) => {
        if (node.type.name === IMAGE && typeof node.attrs.imageId === "string") ids.add(node.attrs.imageId);
      });
    });
  });
  return [...ids];
}

/**
 * Puts this document's own ids in place of others', and, for a paste (`leaveOut`), takes out the ones the person
 * can't have. Not an undo step.
 */
function applyResolved(
  view: EditorView,
  ids: Record<string, string>,
  host: ImageHost,
  leaveOut: boolean,
): void {
  if (view.isDestroyed) return;
  const { tr } = view.state;
  let removed = 0;
  // Last first, so the earlier positions hold as images are taken out.
  const found: { pos: number; node: ProseMirrorNode }[] = [];
  tr.doc.descendants((node, pos) => {
    if (node.type.name === IMAGE) found.push({ pos, node });
  });
  for (const { pos, node } of found.reverse()) {
    const to = ids[String(node.attrs.imageId)];
    if (!to || to === "failed" || to === node.attrs.imageId) continue;
    if (to === "missing") {
      if (!leaveOut) continue;
      tr.delete(pos, pos + node.nodeSize);
      removed++;
    } else if (UUID.test(to)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, imageId: to });
  }
  if (!tr.docChanged) return;
  // Pointing copied images at this document's own is no one's edit: never a suggestion.
  view.dispatch(asItIs(tr).setMeta("addToHistory", false));
  if (removed)
    host.notify(
      removed === 1
        ? "An image was left out: it's in a document you can't open."
        : "Some images were left out: they're in documents you can't open.",
    );
}

export const ImageUploads = Extension.create<{ host: ImageHost | null }>({
  name: "imageUploads",

  addOptions() {
    return { host: null };
  },

  addCommands() {
    return {
      insertImageFiles:
        (files, at) =>
        ({ editor }) => {
          const host = this.options.host;
          if (!host || !editor.isEditable || files.length === 0) return false;
          return startUploads(editor.view, files, at ?? editor.state.selection.from, host);
        },
    };
  },

  addProseMirrorPlugins() {
    const host = this.options.host;
    if (!host) return [];
    // Ids being made this document's own, so one paste's image is asked about once.
    const asking = new Set<string>();
    let view: EditorView | null = null;

    const ask = (ids: string[], leaveOut: boolean) => {
      const fresh = ids.filter((id) => UUID.test(id) && !asking.has(id));
      if (!fresh.length || !view) return;
      const on = view;
      for (let i = 0; i < fresh.length; i += MAX_RESOLVE) {
        const batch = fresh.slice(i, i + MAX_RESOLVE);
        for (const id of batch) asking.add(id);
        void host
          .resolve(batch)
          .then((resolved) => {
            if (resolved) applyResolved(on, resolved, host, leaveOut);
          })
          .catch(() => undefined)
          .finally(() => {
            for (const id of batch) asking.delete(id);
          });
      }
    };

    return [
      new Plugin<DecorationSet>({
        key: imageUploadsKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            let next = set.map(tr.mapping, tr.doc);
            const meta = tr.getMeta(imageUploadsKey) as UploadMeta | undefined;
            if (meta && "add" in meta) {
              next = next.add(tr.doc, [placeholderAt(meta.add.pos, meta.add.id)]);
            } else if (meta && "remove" in meta) {
              const moving = new Set(meta.after?.ids ?? []);
              next = next.remove(
                next.find(undefined, undefined, (spec) => spec.uploadId === meta.remove || moving.has(spec.uploadId)),
              );
              if (meta.after && moving.size)
                next = next.add(
                  tr.doc,
                  [...moving].sort((a, b) => a - b).map((id) => placeholderAt(meta.after!.pos, id)),
                );
            }
            return next;
          },
        },
        props: {
          decorations: (state) => imageUploadsKey.getState(state),
          handlePaste(view, event) {
            const files = imageFiles(event.clipboardData?.files);
            if (!files.length || !view.editable) return false;
            // A picture copied from a web page comes with its HTML as well: the file is the picture. Anything more in
            // the HTML (a table from Excel or Word, with a picture of it beside) pastes as its HTML.
            if (!onlyPicture(event.clipboardData?.getData("text/html") ?? "")) return false;
            event.preventDefault();
            return startUploads(view, files, view.state.selection.from, host);
          },
          handleDrop(view, event, _slice, moved) {
            const files = imageFiles((event as DragEvent).dataTransfer?.files);
            if (moved || !files.length || !view.editable) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
            startUploads(view, files, at, host);
            return true;
          },
        },
        appendTransaction(trs) {
          // Pasted or dropped in: images that may be another document's; one the person can't have is left out.
          const pasted = trs
            .filter((tr) => tr.docChanged && ["paste", "drop"].includes(String(tr.getMeta("uiEvent"))))
            .flatMap(idsPutIn);
          // Brought back by undo or redo: a pasted image's first id, from before it was made this document's.
          // Made this document's again when it can be; never taken out.
          const undone = trs.filter((tr) => tr.docChanged && tr.getMeta("history$")).flatMap(idsPutIn);
          if (pasted.length) queueMicrotask(() => ask(pasted, true));
          if (undone.length) queueMicrotask(() => ask(undone, false));
          return null;
        },
        view(editorView) {
          view = editorView;
          return {
            destroy: () => {
              view = null;
            },
          };
        },
      }),
    ];
  },
});
