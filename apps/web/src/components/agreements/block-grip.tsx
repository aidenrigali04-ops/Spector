"use client";

import { dropSpots, FIELD_KINDS, grabAt, nextSpot, openSpots, unnumbered, type FieldKind, type PMDoc, type VariableValues } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { keydownHandler } from "@tiptap/pm/keymap";
import { Plugin, PluginKey, Selection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, BookmarkPlus, GripVertical, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { useShell } from "../shell/shell-context";
import { Kbd, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../ui";
import { SaveClauseDialog, withFreshFieldIds } from "./clause-tools";
import { dragGhost } from "./drag-ghost";
import { FIELD_DRAG_TYPE } from "./parties";
import { BLOCK_DRAG_TYPE, caretBlock, CLAUSE_DRAG_TYPE, docOf, moveTo, nameOf, nudge, PLACED, putIn, takeOut, undoTo, type Done, type Placed } from "./rearrange";

/*
 * Rearranging an agreement by hand, as PandaDoc's blocks and Google Docs' section handles: one grip beside the block
 * the pointer is on (or the caret's), dragged to move it or pressed for a menu. A heading's grip takes its whole
 * section, shown before it's picked up, and a blue line says where it will land. The same page takes a clause dragged
 * from the library, between blocks, and a field, at a place in the text, even when it's let go in the margin.
 */

/** Where a drop would land, measured from the top of the text: a line between blocks, or a place in the text for a field let go in the margin. */
type Landing = { kind: "line"; spot: number; top: number } | { kind: "text"; pos: number; left: number; top: number; height: number };

interface Range {
  from: number;
  to: number;
}

/** A block's element on the page. */
const blocksOf = (editor: Editor): HTMLElement[] => {
  const all = [...editor.view.dom.children] as HTMLElement[];
  // The gap cursor draws itself among the blocks.
  return all.length === editor.state.doc.childCount ? all : all.filter((el) => !el.classList.contains("ProseMirror-gapcursor"));
};

/** The block at a height on the screen: the one it's on, or just under. */
function blockAt(editor: Editor, y: number): number | null {
  const blocks = blocksOf(editor);
  if (blocks.length === 0) return null;
  let i = blocks.findIndex((el) => el.getBoundingClientRect().bottom >= y);
  if (i < 0) i = blocks.length - 1;
  return i;
}

/** The height on the screen of the line between blocks at `spot`. */
function spotY(blocks: HTMLElement[], spot: number): number {
  const above = blocks[spot - 1]?.getBoundingClientRect();
  const below = blocks[spot]?.getBoundingClientRect();
  if (above && below) return (above.bottom + below.top) / 2;
  return above ? above.bottom + 6 : below ? below.top - 6 : 0;
}

/** What the text says of a number that changed, for the writer to check: up to three, then how many more. */
function mentionsText(mentions: string[]): string {
  const shown = mentions.slice(0, 3).map((m) => `“${m}”`);
  const more = mentions.length - shown.length;
  const all = more > 0 ? [...shown, `${more} more`] : shown;
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/** What to check after a move or a deletion, or null: what points at a number that changed, and numbers left as they were. */
function checkText({ mentions, uncounted }: Pick<Done, "mentions" | "uncounted">): string | null {
  if (mentions.length === 0) return uncounted ? "Check the numbers: some couldn't be updated." : null;
  return `Check ${mentionsText(mentions)} in the text${uncounted ? ", and the numbers: some couldn't be updated." : `: ${mentions.length === 1 ? "it" : "they"} may mean another section now.`}`;
}

export function BlockGrip({
  editor,
  root,
  values,
  onDropField,
}: {
  editor: Editor;
  /** The box the grip is placed in; the page around it (its `data-page`) takes the drops. */
  root: RefObject<HTMLDivElement | null>;
  /** What its variables stand for, so a block is called what it reads as. */
  values: VariableValues;
  onDropField: (kind: FieldKind, role: string, pos: number) => void;
}) {
  const { notify } = useShell();
  const { doc, caret } = useEditorState({ editor, selector: ({ editor: e }) => ({ doc: e.state.doc, caret: e.isFocused ? caretBlock(e.state) : null }) });
  const [hover, setHover] = useState<number | null>(null);
  /** The caret's block while the grip itself has the focus, reached from the text with ⇧Tab: wherever the pointer rests, it's for that one. */
  const [tabbed, setTabbed] = useState<number | null>(null);
  /** Held on the block its menu is for, whatever the pointer does meanwhile. */
  const [menu, setMenu] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [landing, setLanding] = useState<Landing | null>(null);
  const [flash, setFlash] = useState<Range | null>(null);
  const [said, setSaid] = useState("");
  const [saving, setSaving] = useState<{ doc: PMDoc; title: string } | null>(null);
  const [size, setSize] = useState(0);
  const grip = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pressing = useRef(false);

  const json = docOfNode(doc);
  const picks = (at: number | null) => (at === null ? null : grabAt(json, Math.min(at, doc.childCount - 1)));
  // Over the title, which has none, it stays with the caret: ⇧Tab still finds it.
  const grab = picks(dragging ?? menu ?? tabbed ?? hover) ?? picks(caret);
  const name = grab ? nameOf(json, grab, values) : null;
  const what = grab?.section ? "section" : "block";
  const shaded: Range | null = grab && (over || menu !== null || dragging !== null) ? grab : flash;

  // Placed by hand rather than by state: it follows the pointer, and the text as it's typed.
  useLayoutEffect(() => {
    const box = root.current?.getBoundingClientRect();
    if (!box || editor.isDestroyed) return;
    const blocks = blocksOf(editor);
    const first = grab ? blocks[grab.from] : undefined;
    if (grip.current && first) {
      const line = parseFloat(getComputedStyle(first).lineHeight) || 22;
      grip.current.style.top = `${first.getBoundingClientRect().top - box.top + (line - 24) / 2}px`;
    }
    const from = shaded && blocks[shaded.from];
    const last = shaded && blocks[shaded.to - 1];
    if (shade.current && from && last) {
      const top = from.getBoundingClientRect().top - box.top - 6;
      shade.current.style.top = `${top}px`;
      shade.current.style.height = `${last.getBoundingClientRect().bottom - box.top + 6 - top}px`;
    }
  }, [editor, root, grab, shaded, size, doc]);

  useEffect(() => {
    const seen = new ResizeObserver(() => setSize((n) => n + 1));
    seen.observe(editor.view.dom);
    return () => seen.disconnect();
  }, [editor]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [flash]);

  // Leaving the text for the grip keeps it where it is: hidden with the caret gone, it couldn't take the focus.
  useEffect(() => {
    const blur = ({ event }: { event: FocusEvent }) => {
      // Pressed with the pointer, it's for the block the pointer is on.
      if (!pressing.current && grip.current?.contains(event.relatedTarget as Node | null)) setTabbed(caretBlock(editor.state));
    };
    editor.on("blur", blur);
    return () => {
      editor.off("blur", blur);
    };
  }, [editor]);

  /** Brings a block into view in the page's own scroller, clear of the toolbar over its top. */
  const reveal = useCallback(
    (index: number) => {
      const el = blocksOf(editor)[index];
      const scroller = el?.closest("main")?.getBoundingClientRect();
      scrollWithin(el, { block: el && scroller && el.getBoundingClientRect().top < scroller.top + 64 ? "center" : "nearest" });
    },
    [editor],
  );

  // A clause put in, dropped or picked from the list: shown where it went, with the caret after it.
  useEffect(() => {
    const placed = ({ transaction }: { transaction: { getMeta: (key: string) => unknown } }) => {
      const at = transaction.getMeta(PLACED) as Placed | undefined;
      if (!at) return;
      setFlash(at);
      setSaid(`Added “${at.title}”.`);
      setHover(null);
      editor.commands.focus(null, { scrollIntoView: false });
      reveal(at.from);
    };
    editor.on("transaction", placed);
    return () => {
      editor.off("transaction", placed);
    };
  }, [editor, reveal]);

  /** After a move: shown where it went, said aloud, with anything that points at a number that changed. */
  const moved = useCallback(
    (done: Done, how: "drag" | "menu" | "keys") => {
      const now = docOf(editor);
      const end = done.at + (done.grab.to - done.grab.from);
      const called = (index: number) => {
        const there = grabAt(now, index);
        const words = there && nameOf(now, there, values);
        return words ? `“${words}”` : null;
      };
      setFlash({ from: done.at, to: end });
      setSaid(`Moved ${called(done.at) ?? "it"}, now ${called(end) ? `before ${called(end)}` : "further on"}.`);
      // The grip stays with what it moved, so the next step up is one more press.
      setHover(how === "menu" ? done.at : null);
      setTabbed((was) => (was === null ? null : done.at));
      if (how !== "drag") reveal(done.at);
      // Back in the text, where ⌘Z takes the move back.
      else editor.commands.focus(null, { scrollIntoView: false });
      const check = checkText(done);
      if (check) notify(done.mentions.length > 0 ? `Renumbered. ${check}` : check, { tone: "info" });
    },
    [editor, notify, reveal, values],
  );

  const step = useCallback(
    (index: number, way: "up" | "down", how: "menu" | "keys") => {
      const done = nudge(editor, index, way);
      if (done) moved(done, how);
    },
    [editor, moved],
  );
  // ⌥⇧↑ and ⌥⇧↓ move the caret's block, or its section from the heading, as Google Docs moves a paragraph.
  useEffect(() => {
    const move = (way: "up" | "down") => () => {
      step(caretBlock(editor.state), way, "keys");
      // Taken even when there's nowhere to go: they'd otherwise select text.
      return true;
    };
    const key = new PluginKey("movesBlocks");
    editor.registerPlugin(new Plugin({ key, props: { handleKeyDown: keydownHandler({ "Alt-Shift-ArrowUp": move("up"), "Alt-Shift-ArrowDown": move("down") }) } }));
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key);
    };
  }, [editor, step]);

  // The page around the text: the pointer anywhere on it finds its block, and it takes what's dropped, margins too.
  const held = useRef<number | null>(null);
  useEffect(() => {
    const page = root.current?.closest<HTMLElement>("[data-page]") ?? root.current;
    if (!page) return;
    const track = (e: PointerEvent) => {
      if (e.pointerType === "touch" || grip.current?.contains(e.target as Node)) return;
      setHover(blockAt(editor, e.clientY));
      // Moved, not just where the page scrolled under it.
      if (e.movementX || e.movementY) setTabbed(null);
    };
    const leave = () => setHover(null);

    /** Where what's being dragged would go, or null when it isn't ours or can't go anywhere. */
    const land = (e: DragEvent): Landing | "nowhere" | null => {
      const types = e.dataTransfer?.types ?? [];
      const text = editor.view.dom;
      const box = root.current!.getBoundingClientRect();
      if (types.includes(FIELD_DRAG_TYPE)) {
        // Over the text itself the editor takes it, with its own cursor.
        if (text.contains(e.target as Node)) return null;
        const r = text.getBoundingClientRect();
        const hit = editor.view.posAtCoords({
          left: Math.min(Math.max(e.clientX, r.left + 2), r.right - 2),
          top: Math.min(Math.max(e.clientY, r.top + 2), r.bottom - 2),
        });
        if (!hit) return "nowhere";
        // Beside a paragraph it goes at that end of it, never into the sentence where a line happens to wrap.
        const { $from } = Selection.near(editor.state.doc.resolve(hit.pos));
        if (!$from.parent.isTextblock) return "nowhere";
        const first = e.clientX < r.left;
        const pos = first ? $from.start() : $from.end();
        const c = editor.view.coordsAtPos(pos, first ? 1 : -1);
        return { kind: "text", pos, left: c.left - box.left, top: c.top - box.top, height: c.bottom - c.top };
      }
      const block = types.includes(BLOCK_DRAG_TYPE) && held.current !== null;
      if (!block && !types.includes(CLAUSE_DRAG_TYPE)) return null;
      const now = docOf(editor);
      const blocks = blocksOf(editor);
      const lifted = block ? grabAt(now, held.current!) : null;
      const spots = block ? (lifted ? dropSpots(now, lifted) : []) : openSpots(now);
      // Let go over where it was, it stays there.
      if (lifted && e.clientY >= spotY(blocks, lifted.from) && e.clientY <= spotY(blocks, lifted.to)) return "nowhere";
      let best: Landing | null = null;
      let near = Infinity;
      for (const spot of spots) {
        const top = spotY(blocks, spot);
        if (Math.abs(top - e.clientY) >= near) continue;
        near = Math.abs(top - e.clientY);
        best = { kind: "line", spot, top: top - box.top };
      }
      return best ?? "nowhere";
    };
    const same = (a: Landing | null, b: Landing | null) => a === b || (a !== null && b !== null && a.kind === b.kind && a.top === b.top && (a.kind === "line" || a.left === (b as typeof a).left));

    const dragOver = (e: DragEvent) => {
      const spot = land(e);
      if (spot === null) {
        setLanding(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = spot === "nowhere" ? "none" : held.current !== null ? "move" : "copy";
      const next = spot === "nowhere" ? null : spot;
      setLanding((was) => (same(was, next) ? was : next));
    };
    const drop = (e: DragEvent) => {
      const spot = land(e);
      setLanding(null);
      if (spot === null) return;
      e.preventDefault();
      e.stopPropagation();
      if (spot === "nowhere") return;
      if (spot.kind === "text") {
        const field = readJson<{ kind?: string; role?: string }>(e.dataTransfer?.getData(FIELD_DRAG_TYPE));
        if (field?.role && FIELD_KINDS.includes(field.kind as FieldKind)) onDropField(field.kind as FieldKind, field.role, spot.pos);
        return;
      }
      if (held.current !== null) {
        const done = moveTo(editor, held.current, spot.spot);
        held.current = null;
        if (done) moved(done, "drag");
        return;
      }
      const clause = readJson<{ title: string; content: PMDoc }>(e.dataTransfer?.getData(CLAUSE_DRAG_TYPE));
      if (!clause?.content) return;
      putIn(editor, withFreshFieldIds(clause.content), spot.spot, clause.title);
    };
    const dragLeave = (e: DragEvent) => {
      if (!page.contains(e.relatedTarget as Node | null)) setLanding(null);
    };
    const end = () => setLanding(null);

    page.addEventListener("pointermove", track);
    page.addEventListener("pointerleave", leave);
    // Before the editor sees them: a block or a clause goes between blocks, never into a sentence.
    page.addEventListener("dragenter", dragOver, true);
    page.addEventListener("dragover", dragOver, true);
    page.addEventListener("drop", drop, true);
    page.addEventListener("dragleave", dragLeave);
    window.addEventListener("dragend", end);
    return () => {
      page.removeEventListener("pointermove", track);
      page.removeEventListener("pointerleave", leave);
      page.removeEventListener("dragenter", dragOver, true);
      page.removeEventListener("dragover", dragOver, true);
      page.removeEventListener("drop", drop, true);
      page.removeEventListener("dragleave", dragLeave);
      window.removeEventListener("dragend", end);
    };
  }, [editor, root, moved, onDropField]);

  const remove = (index: number) => {
    const before = editor.state.doc;
    const done = takeOut(editor, index);
    if (!done) return;
    const left = editor.state.doc;
    const check = checkText(done);
    notify(`Deleted ${name ? `“${name}”` : `the ${what}`}.${check ? ` ${check}` : ""}`, {
      undo: {
        // Typed over since, ⌘Z would take back the typing first: leave that to them.
        run: async () => (editor.isDestroyed || !editor.state.doc.eq(left) ? "The text has changed since. Press ⌘Z in it to go back." : undoTo(editor, before)),
        done: "Put back",
      },
    });
  };

  return (
    <>
      <div
        ref={shade}
        aria-hidden
        hidden={!shaded}
        className={clsx(
          "pointer-events-none absolute -inset-x-3 rounded-md bg-cta-soft/60 transition-opacity duration-[var(--dur-fast)]",
          dragging !== null && "border border-dashed border-cta-line",
        )}
      />
      {landing ? (
        landing.kind === "line" ? (
          <div aria-hidden data-landing={landing.spot} className="pointer-events-none absolute -inset-x-3 z-10 h-0.5 rounded-full bg-cta" style={{ top: landing.top - 1 }}>
            <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-cta" />
          </div>
        ) : (
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 w-0.5 rounded-full bg-cta"
            style={{ left: landing.left - 1, top: landing.top, height: landing.height }}
          />
        )
      ) : null}
      <div ref={grip} hidden={!grab} className="absolute -left-[22px] z-10 @min-[480px]/desk:-left-8">
        <button
          ref={button}
          type="button"
          draggable
          aria-label={`Move ${what}${name ? `: ${name}` : ""}`}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          title="Drag to move it. Click for more."
          onPointerEnter={() => setOver(true)}
          onPointerLeave={() => {
            setOver(false);
            pressing.current = false;
          }}
          onPointerDown={() => {
            pressing.current = true;
          }}
          onPointerUp={() => {
            pressing.current = false;
          }}
          onClick={() => grab && setMenu(grab.from)}
          onBlur={() => setTabbed(null)}
          onKeyDown={(e) => {
            const undoes = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z";
            const moves = e.altKey && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown");
            if (!grab || (!undoes && !moves)) return;
            e.preventDefault();
            if (moves) step(grab.from, e.key === "ArrowUp" ? "up" : "down", "menu");
            else if (e.shiftKey) editor.commands.redo();
            else editor.commands.undo();
          }}
          onDragStart={(e) => {
            if (!grab) return;
            held.current = grab.from;
            e.dataTransfer.setData(BLOCK_DRAG_TYPE, "block");
            e.dataTransfer.effectAllowed = "move";
            dragGhost(e, name ?? (grab.section ? "Section" : "Empty line"));
            setDragging(grab.from);
          }}
          onDragEnd={() => {
            held.current = null;
            pressing.current = false;
            setDragging(null);
            setOver(false);
          }}
          className="inline-flex h-6 w-5 cursor-grab touch-manipulation items-center justify-center rounded-sm text-icon hover:bg-surface hover:text-ink active:cursor-grabbing aria-expanded:bg-surface aria-expanded:text-ink"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
        {/* Opened by a click, not as the button goes down: that begins a drag. */}
        <Menu
          open={menu !== null}
          onOpenChange={(open) => {
            if (open) return;
            // The grip stays where the menu was until the pointer says otherwise: the focus goes back to it.
            setHover((was) => was ?? menu);
            setMenu(null);
          }}
        >
          <MenuTrigger asChild>
            <span aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0" />
          </MenuTrigger>
          <MenuContent
            align="start"
            aria-labelledby={undefined}
            aria-label={`Move ${what}`}
            className="w-64"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (!saving) button.current?.focus({ preventScroll: true });
            }}
          >
            {grab ? (
              <>
                <MenuLabel className="truncate">{grab.section ? (name ?? "Section") : (name ?? "Empty line")}</MenuLabel>
                <MenuItem disabled={nextSpot(json, grab, "up") === null} onSelect={() => step(grab.from, "up", "menu")}>
                  <ArrowUp aria-hidden />
                  <span className="flex-1">Move up</span>
                  <span className="pointer-coarse:hidden">
                    <Kbd>⌥⇧↑</Kbd>
                  </span>
                </MenuItem>
                <MenuItem disabled={nextSpot(json, grab, "down") === null} onSelect={() => step(grab.from, "down", "menu")}>
                  <ArrowDown aria-hidden />
                  <span className="flex-1">Move down</span>
                  <span className="pointer-coarse:hidden">
                    <Kbd>⌥⇧↓</Kbd>
                  </span>
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  disabled={!name}
                  onSelect={() =>
                    setSaving({
                      doc: { type: "doc", content: json.content.slice(grab.from, grab.to) },
                      title: grab.section ? unnumbered(grab.section.title) : "",
                    })
                  }
                >
                  <BookmarkPlus aria-hidden />
                  Save as clause
                </MenuItem>
                <MenuItem destructive onSelect={() => remove(grab.from)}>
                  <Trash2 aria-hidden />
                  Delete {what}
                </MenuItem>
              </>
            ) : null}
          </MenuContent>
        </Menu>
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
      {saving ? <SaveClauseDialog doc={saving.doc} title={saving.title} onClose={() => setSaving(null)} /> : null}
    </>
  );
}

/** The document as core reads it, worked out once for each version of the text. */
const read = new WeakMap<object, PMDoc>();
function docOfNode(doc: Editor["state"]["doc"]): PMDoc {
  const known = read.get(doc);
  if (known) return known;
  const json = doc.toJSON() as PMDoc;
  read.set(doc, json);
  return json;
}

function readJson<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
