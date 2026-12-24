"use client";

import { useHydrated } from "@/components/shell/use-layout";
import { cn } from "@/lib/cn";
import { chipped, flatText, sameMarks, sameSentence, type Sentence, type SmartChip } from "@/lib/smart/chips";
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Caret, ChipSpot, Drawn, EditorHooks, Left, SmartEditor } from "./editor";
import "./smart.css";

/*
 * The box's text. It opens as a plain field, so it can be typed in before anything has loaded, and becomes the editor
 * (editor.ts) as soon as that has: the words, the focus and the caret carry over, and both are drawn alike, so nobody
 * sees it change. Where the box has no names to read with, it stays the plain field.
 *
 * The page keeps a route that is left and shows it again: its editor goes with the route, and the next one starts from
 * what that one left behind, before anything is painted.
 */

/** The editor, once it has loaded: from then on a box has it from the start. */
let loaded: typeof SmartEditor | null = null;

export interface FieldHandle {
  focus: () => void;
  /** Reads what is there as finished, and gives it back. */
  finish: () => Sentence;
  replace: (from: number, to: number, content: readonly (string | SmartChip)[]) => void;
  /** Empties the text. Undo brings it back. */
  clear: () => void;
  /**
   * Writes words in place of all that is there, letter by letter as if typed; at once where nothing should move. A key,
   * or anything else done to the text, has the rest written first: half a sentence is never read, sent or added to.
   */
  write: (text: string) => void;
  /** Reads what is there again: the names, or the books, have come. */
  reread: () => void;
  dismiss: (words: string) => void;
  caret: () => Caret;
  /** Where a place in the sentence is on the screen; null while it can't be said. */
  rectAt: (offset: number) => DOMRect | null;
  chipAt: (offset: number) => HTMLElement | null;
}

export interface SmartFieldProps {
  ref: Ref<FieldHandle>;
  id: string;
  /** What the box holds. One made anywhere but here (a sent message, one brought back) replaces the text. */
  value: Sentence;
  /** Becomes the editor, with chips. */
  rich: boolean;
  read: EditorHooks["read"];
  onChange: (s: Sentence, caret: Caret) => void;
  onPause: EditorHooks["onPause"];
  onKey: EditorHooks["onKey"];
  onPaste: EditorHooks["onPaste"];
  onOpen: EditorHooks["onOpen"];
  onFocus: (focused: boolean) => void;
  colleague: EditorHooks["colleague"];
  face: (chip: SmartChip) => ReactNode;
  drawn: Drawn;
  /** After the last word: an empty chip, or the rest of a name. Only the editor draws it. */
  tail: ReactNode;
  placeholder: string;
  describedBy: string;
  /** The list the field moves through while it's open: its id, and the option in front. */
  list: { id: string; active: string | undefined } | null;
  className?: string;
}

const LABEL = "Message Spector";
/** One letter of a sentence being written out. */
const LETTER_MS = 26;

const NO_WORDS: ReadonlySet<string> = new Set();
const caretOf = (el: HTMLTextAreaElement): Caret => ({ from: el.selectionStart, to: el.selectionEnd, chip: null });
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export function SmartField(props: SmartFieldProps) {
  const { ref, id, value, rich, drawn, tail, placeholder, describedBy, list, className } = props;
  const area = useRef<HTMLTextAreaElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  /** The plain field had the keyboard when it went: the editor takes it on. */
  const hadFocus = useRef(false);
  /** What the last editor left, while the page was away. */
  const left = useRef<{ kept: Left; sentence: Sentence } | null>(null);
  const [editor, setEditor] = useState<SmartEditor | null>(null);
  const [spots, setSpots] = useState<readonly ChipSpot[]>([]);
  const live = useHydrated();
  /** The sentences that came from the text itself: only others are put into it. */
  const [ours] = useState(() => new WeakSet<Sentence>());
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const composing = useRef(false);
  /** The letters of a sentence still to be written out, and what writes them. */
  const writing = useRef<{ rest: string; timer: ReturnType<typeof setInterval>; into: SmartEditor } | null>(null);
  /** Writes what is left of it at once. */
  const [writeRest] = useState(() => () => {
    const now = writing.current;
    if (!now) return;
    clearInterval(now.timer);
    writing.current = null;
    now.into.append(now.rest);
  });

  // Typed while the page was still on its way: the field has the words, and nobody was told.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el || el.value === flatText(latest.current.value)) return;
    const early: Sentence = { scan: el.value, chips: [] };
    ours.add(early);
    latest.current.onChange(early, caretOf(el));
    if (document.activeElement === el) latest.current.onFocus(true);
  }, [ours]);

  useLayoutEffect(() => {
    if (!rich) return;
    let gone = false;
    let made: SmartEditor | null = null;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const make = (Editor: typeof SmartEditor, on: HTMLElement): SmartEditor => {
      const el = area.current;
      const now = latest.current;
      // What is in the field is what was typed, whether or not the box has heard of it yet.
      const start: Sentence = el && el.value !== flatText(now.value) ? { scan: el.value, chips: [] } : now.value;
      // The same words as when it went: as it was, caret, Undo and all.
      const back = left.current && sameSentence(left.current.sentence, start) ? left.current.kept : undefined;
      left.current = null;
      const next: SmartEditor = new Editor(
        on,
        {
          read: (s, r) => latest.current.read(s, r),
          onChange: (s, caret) => {
            ours.add(s);
            latest.current.onChange(s, caret);
          },
          onPause: () => latest.current.onPause(),
          onKey: (e) => {
            // The box reads the key against the whole sentence, not the half it had drawn.
            if (writing.current) flushSync(writeRest);
            return latest.current.onKey(e, next.caret);
          },
          onPaste: (text, files) => {
            writeRest();
            return latest.current.onPaste(text, files);
          },
          onSpots: setSpots,
          onOpen: (at, by) => latest.current.onOpen(at, by),
          onFocus: (on) => latest.current.onFocus(on),
          colleague: (person) => latest.current.colleague(person),
        },
        start,
        // A field nobody is in says nothing of where they were: the end is where they go on from.
        { caret: el && document.activeElement === el ? caretOf(el) : undefined, left: back },
      );
      for (const [name, said] of Object.entries({
        id: now.id,
        role: "combobox",
        "aria-label": LABEL,
        "aria-autocomplete": "list",
        "aria-haspopup": "listbox",
        "data-composer-input": "",
        enterkeyhint: "send",
        spellcheck: "true",
      })) next.view.dom.setAttribute(name, said);
      return next;
    };
    // What was typed, or handed over, before there was anything to read it with.
    const readAgain = () => made?.sentence.scan && made.reread();
    if (loaded && mount.current) {
      made = make(loaded, mount.current);
      setEditor(made);
      readAgain();
    } else {
      void import("./editor").then(({ SmartEditor: Editor }) => {
        loaded = Editor;
        const begin = () => {
          if (gone || !mount.current) return;
          // A letter being composed (an accent, a character) would be lost in the move.
          if (composing.current) {
            wait = setTimeout(begin, 200);
            return;
          }
          made = make(Editor, mount.current);
          // All in this one step: a key pressed halfway would go to the field that's leaving.
          flushSync(() => setEditor(made));
          readAgain();
        };
        begin();
      });
    }
    return () => {
      gone = true;
      clearTimeout(wait);
      if (made) {
        writeRest();
        left.current = { kept: made.leave(), sentence: made.sentence };
        made.destroy();
      }
      setEditor(null);
      setSpots([]);
    };
  }, [rich, ours, writeRest]);

  // What is still hidden can't take the focus: only now it can.
  useLayoutEffect(() => {
    if (editor && hadFocus.current) editor.focus();
    hadFocus.current = false;
  }, [editor]);

  // A sentence from outside: the box was sent, or the last one brought back. Just after the page has loaded React may
  // work out the box's state again on every draw, so the same sentence can come here many times as a new object.
  useLayoutEffect(() => {
    if (!editor || ours.has(value)) return;
    if (writing.current) clearInterval(writing.current.timer);
    writing.current = null;
    ours.add(value);
    if (!sameSentence(value, editor.sentence) || !sameMarks(value, editor.sentence)) editor.reset(value);
  }, [editor, value, ours]);

  useLayoutEffect(() => {
    editor?.draw(drawn);
  }, [editor, drawn, value]);

  const text = flatText(value);
  const empty = text === "";
  const expanded = list !== null;
  const controls = list?.id;
  const active = list?.active;
  useLayoutEffect(() => {
    const dom = editor?.view.dom;
    if (!dom) return;
    const set = (name: string, said: string | undefined) => (said === undefined ? dom.removeAttribute(name) : dom.setAttribute(name, said));
    set("aria-expanded", String(expanded));
    set("aria-controls", controls);
    set("aria-activedescendant", active);
    set("aria-describedby", empty ? `${id}-placeholder ${describedBy}` : describedBy);
  }, [editor, expanded, controls, active, describedBy, id, empty]);

  useImperativeHandle(ref, (): FieldHandle => {
    const plain = (): Sentence => ({ scan: area.current?.value ?? "", chips: [] });
    const put = (scan: string, caret = scan.length) => latest.current.onChange({ scan, chips: [] }, { from: caret, to: caret, chip: null });
    const empty = (from: SmartEditor) => {
      const { scan } = from.sentence;
      if (scan) from.replace(0, scan.length, []);
    };
    return {
      focus: () => (editor ? editor.focus() : area.current?.focus({ preventScroll: true })),
      finish: () => {
        writeRest();
        if (!editor) {
          const { value: now, rich, read } = latest.current;
          if (now.chips.length > 0 || !rich) return now.chips.length > 0 ? now : plain();
          // Sent before the editor has come: the names in it are read all the same.
          const s = plain();
          return chipped(s.scan, read(s, { caret: -1, settled: true, dismissed: NO_WORDS }).found.filter((f) => !s.scan.slice(f.from, f.to).includes("\n")));
        }
        const all = editor.finish();
        ours.add(all);
        return all;
      },
      replace: (from, to, content) => {
        writeRest();
        if (editor) return editor.replace(from, to, content);
        const text = content.map((c) => (typeof c === "string" ? c : c.label)).join("");
        const now = area.current?.value ?? "";
        put(now.slice(0, from) + text + now.slice(to), from + text.length);
      },
      clear: () => {
        writeRest();
        if (editor) empty(editor);
        else put("");
      },
      write: (text) => {
        writeRest();
        if (!editor) return put(text);
        empty(editor);
        if (still() || !text) {
          editor.append(text);
          editor.finish();
          return;
        }
        const now = {
          rest: text,
          into: editor,
          timer: setInterval(() => {
            const letter = now.rest[0]!;
            now.rest = now.rest.slice(1);
            // Before it's put in: what it is read as may put in the rest.
            if (!now.rest) {
              clearInterval(now.timer);
              writing.current = null;
            }
            editor.append(letter);
            if (!now.rest) editor.finish();
          }, LETTER_MS),
        };
        writing.current = now;
      },
      reread: () => editor?.reread(),
      dismiss: (words) => editor?.dismiss(words),
      caret: () => editor?.caret ?? (area.current ? caretOf(area.current) : { from: 0, to: 0, chip: null }),
      rectAt: (offset) => editor?.rectAt(offset) ?? area.current?.getBoundingClientRect() ?? null,
      chipAt: (offset) => editor?.chipAt(offset) ?? null,
    };
  }, [editor, ours, writeRest]);

  return (
    <div data-smart-scroll="" className={cn("smart-text relative max-h-[40dvh] overflow-y-auto", className)}>
      <div ref={mount} hidden={!editor} className="min-h-[inherit]" />
      {editor ? null : (
        <textarea
          ref={(el) => {
            area.current = el;
            return () => {
              hadFocus.current = el !== null && document.activeElement === el;
              area.current = null;
            };
          }}
          id={id}
          data-composer-input=""
          rows={1}
          value={text}
          // Words the page came with: React puts them back as it takes the field over, so nothing typed before that would stay.
          readOnly={!live && !empty}
          onChange={(e) => {
            const next: Sentence = { scan: e.target.value, chips: [] };
            ours.add(next);
            props.onChange(next, caretOf(e.target));
          }}
          onSelect={(e) => props.onChange(value, caretOf(e.currentTarget))}
          onFocus={() => props.onFocus(true)}
          onBlur={() => props.onFocus(false)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData?.getData("text") ?? "";
            if (props.onPaste(pasted, pasted ? [] : Array.from(e.clipboardData?.files ?? []))) e.preventDefault();
          }}
          onKeyDown={(e) => {
            // One a list or a card already took is done with, as it is in the editor.
            if (e.defaultPrevented || e.nativeEvent.isComposing) return;
            if (props.onKey(e.nativeEvent, caretOf(e.currentTarget))) e.preventDefault();
          }}
          placeholder={placeholder}
          role="combobox"
          aria-label={LABEL}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={expanded}
          aria-controls={controls}
          aria-activedescendant={active}
          aria-describedby={describedBy}
          enterKeyHint="send"
          className="block min-h-[inherit] w-full resize-none border-0 bg-transparent p-0 outline-none [field-sizing:content] [font:inherit] placeholder:text-muted"
        />
      )}
      {editor && empty ? (
        <p id={`${id}-placeholder`} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 truncate text-muted">
          {placeholder}
        </p>
      ) : null}
      {editor ? spots.map((spot) => createPortal(props.face(spot.chip), spot.icon, String(spot.key))) : null}
      {editor && tail ? createPortal(tail, editor.tail) : null}
    </div>
  );
}
