"use client";

import { fold } from "@spector/core";
import {
  askedOf,
  emojiByCode,
  isAddress,
  linkAt,
  linkLength,
  linkMarkup,
  namesNoRecords,
  pickedAt,
  pickLabel,
  prefixLines,
  searchEmoji,
  SPECTOR_NAME,
  withTone,
  wrapSelection,
  type Command,
  type Mark,
  type MentionPick,
  type Typed,
} from "@spector/core/messages";
import { Bold, Code, Italic, Link2, List, ListOrdered, SquareCode, Strikethrough, TextQuote } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { RecordIcon } from "@/components/brand/record-icon";
import { Avatar, Button, Dialog, Field, IconButton, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { FoundRecord } from "@/server/messages/chips";
import type { ComposerData } from "@/server/messages/panels";
import type { SearchNames } from "@/server/messages/search";
import { usedEmoji, useEmojiPrefs } from "./emoji-prefs";
import { useNames } from "./names";
import { RECORD_NAME } from "./record-previews";

/*
 * Typing a message, a new one or one that's edited: markup as it's typed, from the toolbar or by its shortcuts; @ a
 * person or a record, # a channel, : an emoji and / a command, completed from a list; and words that lead to an address.
 */

interface Suggestion {
  key: string;
  label: string;
  hint?: string;
  /** What it is or does, at the end of its line. */
  about?: string;
  art?: React.ReactNode;
  insert: string;
  pick?: MentionPick;
  emoji?: string;
}

type Sign = "@" | "#" | ":" | "/";

/** A name after an @, as far as the caret: a few words, for "Hale v. Ortiz". */
const NAME = /(?:^|[\s([])@((?:[\p{L}\p{N}][^\n@]{0,60})?)$/u;

/**
 * What the caret is in, to complete by what comes before it: @ a person or a record, # a channel, : an emoji (after two
 * letters), and / a command where the message begins. Null in, or after, a name that was picked (`picks`).
 */
export function completing(text: string, caret: number, picks: readonly MentionPick[] = []): { sign: Sign; query: string; from: number; to: number } | null {
  const before = text.slice(0, caret);
  const command = /^\s*\/([a-z]*)$/i.exec(before);
  if (command) {
    // "/s/ Jane Doe" is a signature.
    const rest = /^[a-z]*(?=\s|$)/i.exec(text.slice(caret));
    return rest && { sign: "/", query: command[1]!, from: caret - command[1]!.length - 1, to: caret + rest[0].length };
  }
  const word = /(?:^|[\s([])([#:])([\p{L}\p{M}\p{N}_+'’-]*)$/u.exec(before);
  const name = word ? null : NAME.exec(before);
  if (!word && !name) return null;
  const sign = (word?.[1] ?? "@") as Sign;
  const query = word?.[2] ?? name![1]!;
  const from = caret - query.length - 1;
  if (sign === ":" && query.length < 2) return null;
  // Typed whole, it can still be another that begins the same way.
  const whole = name && pickedAt(text.slice(from + 1), picks);
  if (whole && whole.label.length !== query.length) return null;
  const rest = whole ? "" : /^[\p{L}\p{M}\p{N}_+'’-]*/u.exec(text.slice(caret))![0];
  return { sign, query, from, to: caret + rest.length };
}

/** Makes the field hold `next` as if it were typed, so ⌘Z takes it back. False where the browser can't. */
function typeInto(el: HTMLTextAreaElement, next: string): boolean {
  const was = el.value;
  let from = 0;
  while (from < was.length && was[from] === next[from]) from++;
  // Not between the halves of an emoji.
  if (/[\ud800-\udbff]/.test(was[from - 1] ?? "")) from--;
  let [a, b] = [was.length, next.length];
  while (a > from && b > from && was[a - 1] === next[b - 1]) [a, b] = [a - 1, b - 1];
  if (/[\udc00-\udfff]/.test(was[a] ?? "")) [a, b] = [a + 1, b + 1];
  el.focus();
  el.setSelectionRange(from, a);
  return document.execCommand?.(b > from ? "insertText" : "delete", false, next.slice(from, b)) ?? false;
}

/** A selection without the spaces and lines at its ends: they stay where they are. */
function wordsIn(text: string, from: number, to: number): [number, number] {
  const words = text.slice(from, to);
  return words.trim() ? [to - words.trimStart().length, from + words.trimEnd().length] : [from, to];
}

const SUGGEST_SPECTOR: Suggestion = { key: "spector", label: SPECTOR_NAME, about: "Answers only you", art: <SpectorMark size={20} />, insert: `@${SPECTOR_NAME}` };

const PAUSE_MS = 150;
/** @ looks for records from this many letters. */
const LETTERS = 2;

async function askRecords(q: string): Promise<FoundRecord[] | null> {
  const res = await fetch("/api/messages/records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q }) }).catch(() => null);
  const said = res?.ok ? ((await res.json().catch(() => null)) as { found?: FoundRecord[] } | null) : null;
  return Array.isArray(said?.found) ? said.found : null;
}

const plain = (s: string) => fold(s).replace(/\s+/g, " ");

/** The records whose names have what's typed after an @, asked for as typing pauses. */
function useRecords(typed: string): FoundRecord[] {
  const words = plain(typed).trim();
  const [asked, setAsked] = useState<{ words: string; found: FoundRecord[] } | null>(null);
  // A longer name finds less, so nothing for "hale" is nothing for "hale can you look".
  const settled = words.length < LETTERS || (asked !== null && (asked.words === words || (!asked.found.length && words.startsWith(asked.words))));
  useEffect(() => {
    if (settled) return;
    let wanted = true;
    const timer = setTimeout(() => void askRecords(words).then((found) => wanted && found && setAsked({ words, found })), PAUSE_MS);
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
  }, [words, settled]);
  return useMemo(() => {
    if (words.length < LETTERS || !asked || !words.startsWith(asked.words)) return [];
    // Until the answer comes, what was found for less and still fits.
    return asked.words === words ? asked.found : asked.found.filter((r) => plain(`${r.title} ${r.detail ?? ""}`).includes(words));
  }, [words, asked]);
}

const MARK_TOOLS = [
  { label: "Bold", shortcut: "⌘B", mark: "bold", Icon: Bold },
  { label: "Italic", shortcut: "⌘I", mark: "italic", Icon: Italic },
  { label: "Strikethrough", shortcut: "⌘⇧X", mark: "strike", Icon: Strikethrough },
  { label: "Code", shortcut: "⌘⇧C", mark: "code", Icon: Code },
] as const;
const LINE_TOOLS = [
  { label: "Numbered list", shortcut: "⌘⇧7", kind: "number", Icon: ListOrdered },
  { label: "Bulleted list", shortcut: "⌘⇧8", kind: "bullet", Icon: List },
  { label: "Quote", shortcut: "⌘⇧9", kind: "quote", Icon: TextQuote },
  { label: "Code block", shortcut: "⌘⌥⇧C", kind: "codeBlock", Icon: SquareCode },
] as const;
type Lines = (typeof LINE_TOOLS)[number]["kind"];

export interface TypingOptions {
  typed: Typed;
  onTyped: (typed: Typed) => void;
  /** Whom @ offers. */
  data: Pick<ComposerData, "people">;
  /** @here and @channel are offered: not in a thread or a direct message, where they reach no one more. */
  wide: boolean;
  /** The commands for what's typed after a / that begins the message, where there are any. */
  commands?: (typed: string) => Command[];
  /** Spector can be asked: @ offers it first, where the message begins. */
  spector?: boolean;
}

/** One field that a message is typed in. The caller draws it, and what's around it. */
export function useTyping({ typed: { text, mentions: picks }, onTyped, data, wide, commands, spector = false }: TypingOptions) {
  const field = useRef<HTMLTextAreaElement>(null);
  const select = useRef<[number, number] | null>(null);
  /** The picks that go with what's being put in the field. */
  const putting = useRef<MentionPick[] | null>(null);
  const [caret, setCaret] = useState(0);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const [linking, setLinking] = useState<Linking | null>(null);
  const { tone } = useEmojiPrefs();
  const listId = useId();

  // The field holds its own text, and is given what comes from elsewhere. With a `value`, React would rewrite its default
  // text after every key, and ⌘Z would then take back a letter at a time and not what was typed in one go.
  const early = useRef(true);
  const fill = useEffectEvent((el: HTMLTextAreaElement) => {
    // Typed before the page was ready, or the draft as the browser kept it when the page was loaded again. The server doesn't
    // draw a draft, so what was typed without seeing it goes after it, on a line of its own.
    if (early.current && el.value) onTyped({ text: el.value.startsWith(text) ? el.value : `${text}\n${el.value}`, mentions: picks });
    else el.value = text;
  });
  useLayoutEffect(() => {
    if (field.current && field.current.value !== text) fill(field.current);
    early.current = false;
  }, [text]);

  // Where the browser can't be typed into: once the text has changed under the caret, the selection goes where it belongs.
  useEffect(() => {
    if (!select.current || !field.current) return;
    field.current.setSelectionRange(...select.current);
    select.current = null;
  }, [text]);

  /** Text came in ahead of what's typed: the caret stays where it was in that. */
  const shift = useCallback((by: number) => {
    if (by && field.current) select.current = [field.current.selectionStart + by, field.current.selectionEnd + by];
  }, []);

  const change = (next: string, mentions = picks) => {
    setShut(false);
    setAt(0);
    onTyped({ text: next, mentions });
  };
  const put = (next: string, start: number, end = start, mentions = picks) => {
    const el = field.current;
    setCaret(end);
    if (el?.value === next) {
      // A link saved as it was: with no text to wait for, the selection goes there now, and not after the next key.
      change(next, mentions);
      el.focus();
      return el.setSelectionRange(start, end);
    }
    putting.current = mentions;
    const done = el !== null && typeInto(el, next);
    putting.current = null;
    if (done) return el.setSelectionRange(start, end);
    select.current = [start, end];
    change(next, mentions);
    el?.focus();
  };

  const word = shut ? null : completing(text, caret, picks);
  /** The pick that stands whole before the caret, while another name could go on from it. */
  const kept = word?.sign === "@" ? pickedAt(text.slice(word.from + 1), picks) : null;
  const first = spector && word?.sign === "@" && !text.slice(0, word.from).trim();
  const records = !(commands && namesNoRecords(text)) && !(first && askedOf({ text, mentions: picks }));
  const found = useRecords(word?.sign === "@" && records ? word.query : "");
  const { names, refresh } = useNames();
  const naming = word?.sign === "#";
  useEffect(() => {
    if (naming) refresh();
  }, [naming, refresh]);
  const others: Suggestion[] =
    !word ? []
    : word.sign === "/" ? (commands?.(word.query) ?? []).map(suggestCommand)
    : word.sign === ":" ? suggestEmoji(word.query, tone)
    : word.sign === "#" ? suggestChannels(word.query, names?.channels ?? [])
    : [...(first && fold(SPECTOR_NAME).startsWith(plain(word.query)) ? [SUGGEST_SPECTOR] : []), ...suggestPeople(word.query, data.people, picks), ...(wide ? suggestWide(word.query) : []), ...suggestRecords(found, picks)];
  // What's picked already comes first: going on from here keeps it, and another takes choosing.
  const rest = kept ? others.filter((s) => s.key !== kept.id) : others;
  const suggestions = kept && rest.length ? [suggestKept(kept), ...rest] : rest;
  const active = suggestions[Math.min(at, suggestions.length - 1)];
  const activeId = active ? `${listId}-${suggestions.indexOf(active)}` : undefined;
  useEffect(() => {
    if (activeId) scrollWithin(document.getElementById(activeId), { block: "nearest" });
  }, [activeId]);
  const choose = ({ label, hint, insert, emoji, pick }: Suggestion) => {
    if (!word) return;
    if (emoji) usedEmoji(emoji);
    // What's after the caret goes too when it's the rest of this name, and stays when it's the next word.
    const typed = word.from + 1 + word.query.length;
    const whole = word.query && plain(`${label} ${hint ?? ""}`).includes(plain(text.slice(word.from + 1, word.to)));
    const next = `${text.slice(0, word.from)}${insert} ${text.slice(whole ? word.to : typed).replace(/^ /, "")}`;
    const end = word.from + insert.length + 1;
    // Last, because of two people by one name the last one picked is the one meant.
    put(next, end, end, pick ? [...picks.filter((p) => p.id !== pick.id), pick] : picks);
  };

  const mark = (m: Mark) => {
    const el = field.current;
    if (!el) return;
    const r = wrapSelection(text, el.selectionStart, el.selectionEnd, m);
    put(r.text, r.start, r.end);
  };
  const lines = (kind: Lines) => {
    const el = field.current;
    if (!el) return;
    const r = prefixLines(text, el.selectionStart, el.selectionEnd, kind);
    put(r.text, kind === "codeBlock" ? r.start : r.end, r.end);
  };
  const insert = (s: string) => {
    const el = field.current;
    const start = el?.selectionStart ?? text.length;
    put(text.slice(0, start) + s + text.slice(el?.selectionEnd ?? start), start + s.length);
  };
  /** Asks where the selected words lead, or where the link that's there does. */
  const link = () => {
    const el = field.current;
    if (!el) return;
    const [from, to] = wordsIn(text, el.selectionStart, el.selectionEnd);
    const there = linkAt(text, from, to);
    setLinking(there ? { ...there, set: true } : { from, to, words: text.slice(from, to), href: "", set: false });
  };
  const linked = (made: string | null) => {
    if (!linking || made === null) return field.current?.focus();
    const [before, after] = [text.slice(0, linking.from), text.slice(linking.to)];
    // An address by itself would take in a word right after it.
    const space = linkLength(before + made + after, linking.from) > made.length ? " " : "";
    put(before + made + space + after, linking.from + made.length);
  };

  /** Completes a name or formats what's typed. True when the key was for that. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    // Still composing, or the Enter that ends it: Safari reports that one after the composition, as key 229.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return true;
    // Enter on the name that's there already isn't for the list: it sends, or saves.
    const act = (active && !(e.key === "Enter" && active.pick === kept && kept) && onList(e.key, active)) || (e.metaKey || e.ctrlKey ? shortcut(e) : null);
    if (!act) return false;
    e.preventDefault();
    act();
    return true;
  };
  const onList = (key: string, chosen: Suggestion): (() => void) | null => {
    const step = (by: number) => () => setAt((n) => (Math.min(n, suggestions.length - 1) + by + suggestions.length) % suggestions.length);
    return (
      key === "ArrowDown" ? step(1)
      : key === "ArrowUp" ? step(-1)
      : key === "Enter" || key === "Tab" ? () => choose(chosen)
      : key === "Escape" ? () => setShut(true)
      : null
    );
  };
  const shortcut = (e: KeyboardEvent): (() => void) | null => {
    // By the letter typed, wherever the layout has it. Shift changes what a digit types, and Alt what a C does.
    const key = e.key.toLowerCase();
    if (e.altKey) return e.shiftKey && (key === "c" || e.code === "KeyC") ? () => lines("codeBlock") : null;
    if (!e.shiftKey) return key === "b" ? () => mark("bold") : key === "i" ? () => mark("italic") : null;
    return (
      key === "x" ? () => mark("strike")
      : key === "c" ? () => mark("code")
      : key === "u" ? link
      : e.code === "Digit7" ? () => lines("number")
      : e.code === "Digit8" ? () => lines("bullet")
      : e.code === "Digit9" ? () => lines("quote")
      : null
    );
  };

  return {
    field,
    insert,
    onKeyDown,
    shift,
    /** An @ at the caret, whose list opens. */
    name: () => insert(/[^\s([]$/.test(text.slice(0, field.current?.selectionStart)) ? " @" : "@"),
    /** What the field is given, besides its name and its keys. */
    props: {
      ref: field,
      "aria-autocomplete": "list",
      "aria-controls": suggestions.length ? listId : undefined,
      "aria-activedescendant": activeId,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const { value, selectionStart: end } = e.target;
        if (putting.current) return change(value, putting.current);
        // ":tada:", typed whole, is the emoji.
        const whole = /(?:^|[\s([]):([a-z0-9_+-]+):$/.exec(value.slice(0, end));
        const emoji = whole && emojiByCode(whole[1]!);
        if (emoji) {
          const from = end - whole[1]!.length - 2;
          const char = withTone(emoji.char, tone);
          usedEmoji(char);
          return put(value.slice(0, from) + char + value.slice(end), from + char.length);
        }
        setCaret(end);
        change(value);
      },
      onSelect: (e: React.SyntheticEvent<HTMLTextAreaElement>) => setCaret(e.currentTarget.selectionStart),
      onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => {
        // An address pasted over words is where they lead.
        const [from, to] = wordsIn(text, e.currentTarget.selectionStart, e.currentTarget.selectionEnd);
        const address = e.clipboardData.getData("text/plain").trim();
        const made = from < to && isAddress(address) ? linkMarkup(text.slice(from, to), address) : null;
        if (!made || made === address) return;
        e.preventDefault();
        put(text.slice(0, from) + made + text.slice(to), from + made.length);
      },
    } as const,
    list: { id: listId, suggestions, active, choose, more: word?.sign === "@" && records && plain(word.query).trim().length < LETTERS },
    formatting: { mark, lines, link },
    dialog: linking ? <LinkDialog link={linking} onClose={() => setLinking(null)} onDone={linked} /> : null,
  };
}

export type Typing = ReturnType<typeof useTyping>;

/** Puts the list over the field, or under it where there's more room: a message that's edited can be at the top. */
function place(list: HTMLElement | null) {
  if (!list) return;
  let box = list.parentElement!.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  const view = box?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
  const field = list.parentElement!.getBoundingClientRect();
  const over = field.top - view.top;
  list.dataset.side = over < list.offsetHeight && view.bottom - field.bottom > over ? "under" : "over";
}

/** What completes the name at the caret, over the field it's typed in. */
export function Suggestions({ typing: { list }, className }: { typing: Pick<Typing, "list">; className?: string }) {
  const { id, suggestions, active, choose, more } = list;
  if (!suggestions.length) return null;
  return (
    <div ref={place} className={cn("surface-menu absolute inset-x-0 z-20 flex max-h-72 flex-col data-[side=over]:bottom-full data-[side=over]:mb-1 data-[side=under]:top-full data-[side=under]:mt-1", className)}>
      <ul id={id} role="listbox" aria-label="Suggestions" className="min-h-0 overflow-y-auto p-1.5">
        {suggestions.map((s, i) => (
          <li
            key={s.key}
            id={`${id}-${i}`}
            role="option"
            aria-selected={s === active}
            // Pressed, not clicked: the field keeps the keyboard.
            onMouseDown={(e) => {
              e.preventDefault();
              choose(s);
            }}
            className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-ink", s === active && "bg-surface")}
          >
            {s.art}
            {/* The name has the room it needs first. */}
            <span className={cn("truncate font-medium", s.hint && "max-w-[75%] shrink-0")}>{s.label}</span>
            {s.hint ? <span className="min-w-0 truncate text-muted">{s.hint}</span> : null}
            {s.about ? <span className="ml-auto shrink-0 pl-3 text-muted max-md:hidden">{s.about}</span> : null}
          </li>
        ))}
      </ul>
      {more ? <p className="shrink-0 border-t border-line px-4 py-2 text-xs text-muted">Keep typing to find a client, matter, document or event.</p> : null}
    </div>
  );
}

/** The formatting buttons: one stop for the Tab key, then the arrow keys. */
export function Formatting({ typing: { formatting }, className }: { typing: Pick<Typing, "formatting">; className?: string }) {
  const [stop, setStop] = useState(0);
  const tools = [
    ...MARK_TOOLS.slice(0, 3).map(({ mark, ...t }) => ({ ...t, run: () => formatting.mark(mark) })),
    { label: "Link", shortcut: "⌘⇧U", Icon: Link2, run: formatting.link },
    ...MARK_TOOLS.slice(3).map(({ mark, ...t }) => ({ ...t, run: () => formatting.mark(mark) })),
    ...LINE_TOOLS.map(({ kind, ...t }) => ({ ...t, run: () => formatting.lines(kind) })),
  ];
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className={cn("flex flex-wrap items-center gap-0.5", className)}
      onKeyDown={(e) => {
        const all = [...e.currentTarget.querySelectorAll("button")];
        const here = all.indexOf(e.target as HTMLButtonElement);
        const to = { ArrowRight: here + 1, ArrowLeft: here - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to === undefined || here < 0) return;
        e.preventDefault();
        all.at(to % all.length)?.focus();
      }}
    >
      {tools.map(({ label, shortcut, Icon, run }, i) => (
        // Pressed, not focused: the field keeps the keyboard.
        <IconButton key={label} label={label} shortcut={shortcut} side="top" size="sm" tabIndex={i === stop ? 0 : -1} onFocus={() => setStop(i)} onMouseDown={(e) => e.preventDefault()} onClick={run}>
          <Icon />
        </IconButton>
      ))}
    </div>
  );
}

interface Linking {
  from: number;
  to: number;
  words: string;
  href: string;
  /** It's a link already. */
  set: boolean;
}

/** Asks for a link's words and its address. `onDone` gets what to type for it, or null to leave the text as it is. */
function LinkDialog({ link, onClose, onDone }: { link: Linking; onClose: () => void; onDone: (made: string | null) => void }) {
  const [words, setWords] = useState(link.words);
  const [href, setHref] = useState(link.href);
  const [problem, setProblem] = useState<{ of: "words" | "href"; text: string } | null>(null);
  const made = useRef<string | null>(null);
  const finish = (text: string | null) => {
    made.current = text;
    onClose();
  };
  const save = () => {
    const text = linkMarkup(words, href);
    if (text !== null) return finish(text);
    setProblem(
      linkMarkup("", href) === null
        ? { of: "href", text: "That isn’t a web address. One looks like example.com/page." }
        : { of: "words", text: "These words can’t be a link: they have another address in them, or half a pair of brackets." },
    );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (href.trim()) save();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && finish(null)}
      // The text changes once the keyboard may go back to it.
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        onDone(made.current);
      }}
      title={link.set ? "Edit link" : "Add link"}
      footer={
        <>
          {link.set && link.words ? (
            <Button className="mr-auto" onClick={() => finish(link.words)}>
              Remove link
            </Button>
          ) : null}
          <Button onClick={() => finish(null)}>Cancel</Button>
          <Button variant="primary" disabled={!href.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Text" error={problem?.of === "words" ? problem.text : null}>
          {(f) => <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} value={words} maxLength={500} autoComplete="off" autoFocus={!link.words} onChange={(e) => setWords(e.target.value)} onKeyDown={onKeyDown} />}
        </Field>
        <Field label="Link" error={problem?.of === "href" ? problem.text : null}>
          {(f) => (
            <Input
              id={f.id}
              aria-describedby={f.describedBy}
              invalid={f.invalid}
              type="url"
              inputMode="url"
              placeholder="example.com/page"
              value={href}
              maxLength={2_000}
              autoComplete="off"
              autoFocus={Boolean(link.words)}
              onChange={(e) => setHref(e.target.value)}
              onKeyDown={onKeyDown}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

const suggestCommand = ({ name, after, about }: Command): Suggestion => ({ key: name, label: `/${name}`, hint: after || undefined, about, insert: `/${name}` });

const suggestEmoji = (typed: string, tone: number): Suggestion[] =>
  searchEmoji(fold(typed), 8).map((e) => {
    const char = withTone(e.char, tone);
    return { key: e.code, label: `${char} :${e.code}:`, insert: char, emoji: char };
  });

const suggestChannels = (typed: string, channels: SearchNames["channels"]): Suggestion[] => {
  const words = fold(typed);
  const has = channels.filter((c) => !c.archived && c.name.includes(words));
  // Those that begin with it first: a firm has a channel for each client and matter.
  return [...has.filter((c) => c.name.startsWith(words)), ...has.filter((c) => !c.name.startsWith(words))].slice(0, 8).map((c) => ({ key: c.id, label: `#${c.name}`, insert: `#${c.name}` }));
};

const suggestPeople = (typed: string, people: ComposerData["people"], picks: readonly MentionPick[]): Suggestion[] =>
  people
    .filter((p) => ` ${plain(p.label)} `.includes(` ${plain(typed)}`))
    .slice(0, 8)
    .map((p) => {
      // Two people by one name are typed with their emails, and shown by their names.
      const label = pickLabel(picks, p.id, p.hint ? `${p.label} (${p.hint})` : p.label);
      return { key: p.id, label: p.label, hint: p.hint ?? undefined, art: <Avatar name={p.label} size="xs" />, insert: `@${label}`, pick: { id: p.id, label, name: p.label } };
    });

/** A name that's picked and in the text, as it is there. */
const suggestKept = (pick: MentionPick): Suggestion => {
  const { id, kind, label, name = label } = pick;
  return { key: id, label: name, about: kind && RECORD_NAME[kind], art: kind ? <RecordIcon kind={kind} /> : <Avatar name={name} size="xs" />, insert: `@${label}`, pick };
};

const WIDE: Suggestion[] = [
  { key: "here", label: "@here", hint: "Notify everyone active in this channel", insert: "@here" },
  { key: "channel", label: "@channel", hint: "Notify everyone in this channel", insert: "@channel" },
];
const suggestWide = (typed: string) => WIDE.filter((w) => w.key.startsWith(typed.toLowerCase()));

const suggestRecords = (found: readonly FoundRecord[], picks: readonly MentionPick[]): Suggestion[] =>
  found.map(({ kind, id, title, detail }) => {
    const label = pickLabel(picks, id, title);
    return { key: id, label: title, hint: detail ?? undefined, about: RECORD_NAME[kind], art: <RecordIcon kind={kind} />, insert: `@${label}`, pick: { id, kind, label, name: title } };
  });
