"use client";

import { cn } from "@/lib/cn";
import { flatText, type Sentence, type SmartChip } from "@/lib/smart/chips";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Caret, ChipSpot, Drawn, EditorHooks, SmartEditor } from "./editor";
import "./smart.css";

/*
 * The box's text. It opens as a plain field, so it can be typed in before anything has loaded, and becomes the editor
 * (editor.ts) as soon as that has: the words, the focus and the caret carry over, and both are drawn alike, so nobody
 * sees it change. Where the box has no names to read with, it stays the plain field.
 */

export interface FieldHandle {
  focus: () => void;
  /** Reads what is there as finished, and gives it back. */
  finish: () => Sentence;
  replace: (from: number, to: number, content: readonly (string | SmartChip)[]) => void;
  /** Writes words at the end letter by letter, as if typed; at once where nothing should move. */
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

const caretOf = (el: HTMLTextAreaElement): Caret => ({ from: el.selectionStart, to: el.selectionEnd, chip: null });
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export function SmartField(props: SmartFieldProps) {
  const { ref, id, value, rich, drawn, tail, placeholder, describedBy, list, className } = props;
  const area = useRef<HTMLTextAreaElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<SmartEditor | null>(null);
  const [spots, setSpots] = useState<readonly ChipSpot[]>([]);
  /** The sentences that came from the text itself: only others are put into it. */
  const [ours] = useState(() => new WeakSet<Sentence>());
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const composing = useRef(false);
  const writing = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  // Typed while the page was still on its way: the field has the words, and nobody was told.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el || el.value === flatText(latest.current.value)) return;
    const early: Sentence = { scan: el.value, chips: [] };
    ours.add(early);
    latest.current.onChange(early, caretOf(el));
    if (document.activeElement === el) latest.current.onFocus(true);
  }, [ours]);

  useEffect(() => {
    if (!rich) return;
    let gone = false;
    let made: SmartEditor | null = null;
    let wait: ReturnType<typeof setTimeout> | undefined;
    void import("./editor").then(({ SmartEditor: Editor }) => {
      const begin = () => {
        if (gone || !mount.current) return;
        // A letter being composed (an accent, a character) would be lost in the move.
        if (composing.current) {
          wait = setTimeout(begin, 200);
          return;
        }
        const el = area.current;
        const focused = el !== null && document.activeElement === el;
        const now = latest.current;
        made = new Editor(
          mount.current,
          {
            read: (s, r) => latest.current.read(s, r),
            onChange: (s, caret) => {
              ours.add(s);
              latest.current.onChange(s, caret);
            },
            onPause: () => latest.current.onPause(),
            onKey: (e, caret) => {
              stopWriting();
              return latest.current.onKey(e, caret);
            },
            onPaste: (text, files) => latest.current.onPaste(text, files),
            onSpots: setSpots,
            onOpen: (at, by) => latest.current.onOpen(at, by),
            onFocus: (on) => latest.current.onFocus(on),
            colleague: (person) => latest.current.colleague(person),
          },
          now.value,
          el ? caretOf(el) : undefined,
        );
        const dom = made.view.dom;
        for (const [name, said] of Object.entries({
          id: now.id,
          role: "combobox",
          "aria-label": LABEL,
          "aria-autocomplete": "list",
          "aria-haspopup": "listbox",
          "data-composer-input": "",
          enterkeyhint: "send",
          spellcheck: "true",
        })) dom.setAttribute(name, said);
        // All in this one step: a key pressed halfway would go to the field that's leaving, and what is still hidden
        // can't take the focus.
        flushSync(() => setEditor(made));
        if (focused) made.focus();
        // What was typed, or handed over, before there was anything to read it with.
        if (now.value.scan) made.reread();
      };
      begin();
    });
    const stopWriting = () => clearInterval(writing.current);
    return () => {
      gone = true;
      clearTimeout(wait);
      stopWriting();
      made?.destroy();
      setEditor(null);
      setSpots([]);
    };
  }, [rich, ours]);

  // A sentence from outside: the box was sent, or the last one brought back.
  useLayoutEffect(() => {
    if (!editor || ours.has(value)) return;
    clearInterval(writing.current);
    ours.add(value);
    editor.reset(value);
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
    return {
      focus: () => (editor ? editor.focus() : area.current?.focus({ preventScroll: true })),
      finish: () => {
        clearInterval(writing.current);
        return editor ? editor.finish() : latest.current.value.chips.length > 0 ? latest.current.value : plain();
      },
      replace: (from, to, content) => {
        clearInterval(writing.current);
        if (editor) return editor.replace(from, to, content);
        const text = content.map((c) => (typeof c === "string" ? c : c.label)).join("");
        const now = area.current?.value ?? "";
        const next: Sentence = { scan: now.slice(0, from) + text + now.slice(to), chips: [] };
        latest.current.onChange(next, { from: from + text.length, to: from + text.length, chip: null });
      },
      write: (text) => {
        clearInterval(writing.current);
        const end = () => editor!.sentence.scan.length;
        if (!editor || still()) {
          if (editor) {
            editor.type(text);
            editor.finish();
          } else latest.current.onChange({ scan: (area.current?.value ?? "") + text, chips: [] }, { from: text.length, to: text.length, chip: null });
          return;
        }
        let next = 0;
        editor.select(end());
        writing.current = setInterval(() => {
          editor.type(text[next++]!);
          if (next < text.length) return;
          clearInterval(writing.current);
          editor.finish();
        }, LETTER_MS);
      },
      reread: () => editor?.reread(),
      dismiss: (words) => editor?.dismiss(words),
      caret: () => editor?.caret ?? (area.current ? caretOf(area.current) : { from: 0, to: 0, chip: null }),
      rectAt: (offset) => editor?.rectAt(offset) ?? area.current?.getBoundingClientRect() ?? null,
      chipAt: (offset) => editor?.chipAt(offset) ?? null,
    };
  }, [editor]);

  return (
    <div data-smart-scroll="" className={cn("smart-text relative max-h-[40dvh] overflow-y-auto overscroll-contain", className)}>
      <div ref={mount} hidden={!editor} className="min-h-[inherit]" />
      {editor ? null : (
        <textarea
          ref={area}
          id={id}
          data-composer-input=""
          rows={1}
          value={text}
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
