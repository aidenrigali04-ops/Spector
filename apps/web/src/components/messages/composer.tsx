"use client";

import { fold, zonedTime } from "@spector/core";
import {
  commandsFor,
  composeMessage,
  emojiByCode,
  MESSAGE_LIMIT,
  MESSAGE_TOO_LONG,
  prefixLines,
  readCommand,
  scheduleChoices,
  searchEmoji,
  threadIn,
  wideMention,
  withTone,
  wrapSelection,
  type Ask,
  type Command,
  type Mark,
  type MentionPick,
  type MessageFile,
  type Typed,
} from "@spector/core/messages";
import { Bold, ChevronDown, Code, Italic, List, ListOrdered, Paperclip, Smile, SquareCode, Strikethrough, TextQuote, X } from "lucide-react";
import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Button, Checkbox, Dialog, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { saveDraft, setTyping } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { ComposerData } from "@/server/messages/panels";
import { draftArrived, draftWaits, heldDraft, holdDraft, typedAfter, useDraft } from "./drafts";
import { EmojiPicker } from "./emoji-picker";
import { usedEmoji, useEmojiPrefs } from "./emoji-prefs";
import { fileSize } from "./message-files";
import { useTouch, useWriting } from "./phone";
import { useAttachments } from "./uploads";

export interface Outgoing {
  typed: Typed;
  files: MessageFile[];
  /** A reply that goes to the conversation too. */
  alsoInChannel?: boolean;
}

/** What a screen can do with a composer: type in it, or put files on its message. */
export interface ComposerHandle {
  focus: () => void;
  attach: (files: File[]) => void;
}

const SAVE_AFTER_MS = 800;
/** @here and @channel ask first when they'd reach more people than this. */
const ASK_ABOVE = 10;
const STILL_UPLOADING = "Your files are still uploading.";

const keepDraft = (channelId: string, thread: string | null, typed: Typed) => void (thread ? saveDraft(channelId, typed, thread) : saveDraft(channelId, typed)).catch(() => undefined);

const typedAt = new Map<string, number>();

/** Typing goes out at most every three seconds while someone types. */
function announceTyping(channelId: string, typing: boolean) {
  if (!typing) return void typedAt.delete(channelId);
  if (Date.now() - (typedAt.get(channelId) ?? 0) <= 3000) return;
  typedAt.set(channelId, Date.now());
  void setTyping(channelId, true).catch(() => undefined);
}

interface Suggestion {
  key: string;
  label: string;
  hint?: string;
  /** What it does, at the end of its line. */
  about?: string;
  insert: string;
  pick?: MentionPick;
  emoji?: string;
}

type Sign = "@" | "#" | ":" | "/";

/** The word the caret is in, to complete by what comes before the caret: @ a person, # a channel, : an emoji (after two letters), and / a command where the message begins. */
export function completing(text: string, caret: number): { sign: Sign; query: string; from: number; to: number } | null {
  const before = text.slice(0, caret);
  const command = /^\s*\/([a-z]*)$/i.exec(before);
  const m = /(?:^|[\s([])([@#:])([\p{L}\p{M}\p{N}_+'’-]*)$/u.exec(before);
  if (command) {
    // "/s/ Jane Doe" is a signature.
    const rest = /^[a-z]*(?=\s|$)/i.exec(text.slice(caret));
    return rest && { sign: "/", query: command[1]!, from: caret - command[1]!.length - 1, to: caret + rest[0].length };
  }
  if (!m || (m[1] === ":" && m[2]!.length < 2)) return null;
  const rest = /^[\p{L}\p{M}\p{N}_+'’-]*/u.exec(text.slice(caret))![0];
  return { sign: m[1] as Sign, query: m[2]!, from: caret - m[2]!.length - 1, to: caret + rest.length };
}

/** The files a paste is for. Office copies a picture of a selection beside its text; Finder, a file's name beside the file. */
function pastedFiles(data: DataTransfer): File[] {
  const files = [...data.files];
  const text = data.getData("text/plain").normalize().trim();
  return !text || files.every((f) => text.includes(f.name.normalize())) ? files : [];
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

/**
 * The composer: markdown as you type or from the toolbar, @ # : / completion, files, a kept draft, and Send or schedule.
 * For a thread (`thread`, its first message's id) it writes a reply, which can go to the conversation too: no times to
 * choose, no commands, no @here or @channel (they notify no one from a thread), and no word that you're typing.
 */
export function Composer({
  ref,
  channel,
  thread = null,
  data,
  timeZone,
  autoFocus = true,
  onSend,
  onSchedule,
  onCommand,
  onEditLast,
  onFocus,
}: {
  ref: Ref<ComposerHandle>;
  channel: Pick<ChannelView, "id" | "kind" | "title" | "memberCount">;
  thread?: string | null;
  /** Its draft is the thread's own, for a thread, and undefined until it's known. */
  data: Omit<ComposerData, "draft"> & { draft: Typed | null | undefined };
  timeZone: string;
  autoFocus?: boolean;
  onSend: (m: Outgoing) => void;
  /** Resolves to why it was refused, or null. A message goes at once where this is left out. */
  onSchedule?: (m: Outgoing, at: string) => Promise<string | null>;
  /** Does what a command asks for. Resolves to why it couldn't, or null. Without it, a command is a message like any other. */
  onCommand?: (asked: Ask) => Promise<string | null>;
  onEditLast: () => void;
  /** Someone is typing here now, of the composers on the screen. */
  onFocus?: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const touch = useTouch();
  const { writing, keys } = useWriting();
  const key = thread ?? channel.id;
  const { draft: saved } = data;
  const { text, mentions: picks } = useDraft(key, saved ?? null);
  const [caret, setCaret] = useState(0);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  /** Whom the message reaches, asked about before it goes now, or at a time. */
  const [asking, setAsking] = useState<{ wide: "here" | "channel"; at: string | null } | null>(null);
  const [custom, setCustom] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { tone } = useEmojiPrefs();
  const [also, setAlso] = useState(false);
  const up = useAttachments(channel.id, key);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus(), attach: (files) => void up.add(files) }));
  const listId = useId();
  const noteId = useId();
  const saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const select = useRef<[number, number] | null>(null);

  const tooLong = text.length > MESSAGE_LIMIT;
  const ready = (Boolean(text.trim()) || up.files.length > 0) && !tooLong && !up.uploading;
  const direct = channel.kind === "dm" || channel.kind === "group_dm";

  // A draft waiting to be saved goes when the conversation closes.
  useEffect(() => {
    const id = channel.id;
    return () => {
      if (!thread) void setTyping(id, false).catch(() => undefined);
      if (!saving.current) return;
      clearTimeout(saving.current);
      saving.current = undefined;
      keepDraft(id, thread, heldDraft(thread ?? id));
    };
  }, [channel.id, thread]);

  // After the text changes under the caret (a completion, a toolbar mark), put the selection where it belongs.
  useEffect(() => {
    if (!select.current || !field.current) return;
    field.current.setSelectionRange(...select.current);
    select.current = null;
  }, [text]);

  // A thread's draft arrives after its field: what's been typed by then goes after it, the caret where it was.
  useEffect(() => {
    if (saved === undefined) return;
    const typed = heldDraft(key).text.length;
    const both = draftArrived(key, saved);
    if (!both) return;
    const from = both.text.length - typed;
    if (from && field.current) select.current = [field.current.selectionStart + from, field.current.selectionEnd + from];
    keepDraft(channel.id, thread, both);
  }, [saved, key, channel.id, thread]);

  const update = (next: string, mentions = picks) => {
    const typed = { text: next, mentions };
    holdDraft(key, typed, saved !== undefined);
    setShut(false);
    setAt(0);
    setNotice(null);
    if (!thread) announceTyping(channel.id, Boolean(next));
    clearTimeout(saving.current);
    if (draftWaits(key)) return;
    saving.current = setTimeout(
      () => {
        saving.current = undefined;
        keepDraft(channel.id, thread, typed);
      },
      next ? SAVE_AFTER_MS : 0,
    );
  };
  const put = (next: string, start: number, end = start, mentions = picks) => {
    select.current = [start, end];
    setCaret(end);
    update(next, mentions);
    field.current?.focus();
  };

  const word = shut ? null : completing(text, caret);
  const suggestions: Suggestion[] = !word ? [] : word.sign === "/" ? (onCommand ? commandsFor(word.query, direct).map(suggestCommand) : []) : suggest(word.sign, word.query, data, direct || Boolean(thread), tone);
  const active = suggestions[Math.min(at, suggestions.length - 1)];
  const choose = (s: Suggestion) => {
    if (!word) return;
    const next = `${text.slice(0, word.from)}${s.insert} ${text.slice(word.to).replace(/^ /, "")}`;
    if (s.emoji) usedEmoji(s.emoji);
    const end = word.from + s.insert.length + 1;
    const { pick } = s;
    // Last, because of two people by one name the last one picked is the one meant.
    put(next, end, end, pick ? [...picks.filter((p) => p.id !== pick.id), pick] : picks);
  };

  const mark = (m: Mark) => {
    const el = field.current;
    if (!el) return;
    const r = wrapSelection(text, el.selectionStart, el.selectionEnd, m);
    put(r.text, r.start, r.end);
  };
  const lines = (kind: (typeof LINE_TOOLS)[number]["kind"]) => {
    const el = field.current;
    if (!el) return;
    const r = prefixLines(text, el.selectionStart, el.selectionEnd, kind);
    put(r.text, kind === "codeBlock" ? r.start : r.end, r.end);
  };
  /** What opened from the composer closes, and typing goes on. */
  const back = (e: Event) => {
    e.preventDefault();
    field.current?.focus();
  };
  const insert = (s: string) => {
    const el = field.current;
    const start = el?.selectionStart ?? text.length;
    put(text.slice(0, start) + s + text.slice(el?.selectionEnd ?? start), start + s.length);
  };

  /** Back in the field, ahead of anything typed since, with what went wrong. */
  const putBack = (typed: Typed, error: string) => {
    const both = typedAfter(typed, heldDraft(key));
    update(both.text, both.mentions);
    setNotice(error);
  };

  /** Does what a command asks for. It leaves the field at once too, unless it has to be put another way. */
  const command = async (asked: Ask, typed: Typed) => {
    if (asked.does === "explain") return setNotice(asked.why);
    update("", []);
    const error = await onCommand!(asked);
    if (error) putBack(typed, error);
  };

  /** Sends what's typed, now or at a time. It leaves the field at once, so it can't go twice. */
  const submit = async (when: string | null = null, confirmed = false) => {
    if (when === null && up.uploading) return setNotice(STILL_UPLOADING);
    if (when === null ? !ready : !text.trim() || tooLong) return;
    const typed: Typed = { text, mentions: picks };
    const asked = onCommand || thread ? readCommand(typed, direct, new Date(), timeZone) : null;
    if (asked) {
      if (thread) return setNotice("Commands go in the conversation, not in a thread.");
      if (up.files.length) return setNotice("A command can’t have files. Take them off first.");
      if (when !== null) return setNotice("A command can’t be scheduled.");
      return command(asked, typed);
    }
    if (when !== null && up.files.length) return setNotice("A message with files can't be scheduled yet. Send it now, or take the files off.");
    const wide = confirmed || direct || (thread && !also) || channel.memberCount <= ASK_ABOVE ? null : wideMention(composeMessage(typed).body);
    if (wide) return setAsking({ wide, at: when });
    setAsking(null);
    const m: Outgoing = { typed, files: up.files.map(({ id, name, mime, size, width, height }) => ({ id, name, mime, size, width, height })) };
    if (thread) m.alsoInChannel = also;
    const scheduled = when === null || !onSchedule ? onSend(m) : onSchedule(m, when);
    up.clear();
    setAlso(false);
    update("", []);
    if (!scheduled) return;
    setNotice("Scheduling…");
    const error = await scheduled;
    if (error) putBack(typed, error);
    else setNotice("Scheduled. Find it in Drafts & sent.");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Still composing, or the Enter that ends it: Safari reports that one after the composition, as key 229.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (active) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setAt((n) => (Math.min(n, suggestions.length - 1) + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(active);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setShut(true);
        return;
      }
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod) {
      // By the letter typed, wherever the layout has it. Shift changes what a digit types, and Alt what a C does.
      const key = e.key.toLowerCase();
      const act =
        e.altKey ? (e.shiftKey && (key === "c" || e.code === "KeyC") ? () => lines("codeBlock") : null)
        : !e.shiftKey ?
          key === "b" ? () => mark("bold")
          : key === "i" ? () => mark("italic")
          : key === "u" ? () => picker.current?.click()
          : null
        : key === "x" ? () => mark("strike")
        : key === "c" ? () => mark("code")
        : e.code === "Digit7" ? () => lines("number")
        : e.code === "Digit8" ? () => lines("bullet")
        : e.code === "Digit9" ? () => lines("quote")
        : null;
      if (act) {
        e.preventDefault();
        act();
        return;
      }
    }
    // A phone's keyboard has no Shift+Enter: there Enter starts a line, and Send sends.
    if (e.key === "Enter" && !e.shiftKey && (!touch || mod)) {
      e.preventDefault();
      void submit();
    } else if (e.key === "ArrowUp" && !text && !e.altKey && !mod) {
      e.preventDefault();
      onEditLast();
    }
  };

  const placeholder = thread ? "Reply…" : `Message ${channel.title}`;
  const note = tooLong ? MESSAGE_TOO_LONG : (up.problem ?? (notice === STILL_UPLOADING && !up.uploading ? null : notice));
  return (
    <div className="relative shrink-0 px-4 pb-4" onFocus={onFocus}>
      {suggestions.length ? (
        <ul id={listId} role="listbox" aria-label="Suggestions" className="surface-menu absolute right-4 bottom-full left-4 z-20 mb-1 max-h-72 overflow-y-auto p-1.5">
          {suggestions.map((s, i) => (
            <li
              key={s.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={s === active}
              // Pressed, not clicked: the field keeps the keyboard.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-ink", s === active && "bg-surface")}
            >
              <span className="truncate font-medium">{s.label}</span>
              {s.hint ? <span className="truncate text-muted">{s.hint}</span> : null}
              {s.about ? <span className="ml-auto shrink-0 pl-3 text-muted max-md:hidden">{s.about}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div {...keys} className={cn("group rounded-md border bg-card shadow-button focus-within:border-cta-line", tooLong ? "border-danger" : "border-line-strong")}>
        {/* On a phone it comes and goes with the keyboard: without it the messages have its room. */}
        <div role="toolbar" aria-label="Formatting" className={cn("flex flex-wrap items-center gap-0.5 px-1.5 pt-1", !writing && "max-md:not-group-focus-within:hidden")}>
          {MARK_TOOLS.map(({ label, shortcut, mark: m, Icon }) => (
            <IconButton key={label} label={label} shortcut={shortcut} side="top" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => mark(m)}>
              <Icon />
            </IconButton>
          ))}
          {LINE_TOOLS.map(({ label, shortcut, kind, Icon }) => (
            <IconButton key={label} label={label} shortcut={shortcut} side="top" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => lines(kind)}>
              <Icon />
            </IconButton>
          ))}
        </div>
        <textarea
          ref={field}
          autoFocus={autoFocus}
          aria-label={thread ? `Reply to the t${threadIn(channel.title).slice(1)}` : placeholder}
          aria-describedby={note ? noteId : undefined}
          aria-autocomplete="list"
          aria-controls={suggestions.length ? listId : undefined}
          aria-activedescendant={active ? `${listId}-${suggestions.indexOf(active)}` : undefined}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            const { value, selectionStart: end } = e.target;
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
            update(value);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const files = pastedFiles(e.clipboardData);
            if (!files.length) return;
            e.preventDefault();
            void up.add(files);
          }}
          rows={Math.min(10, Math.max(1, text.split("\n").length))}
          className="block max-h-60 w-full resize-none bg-transparent px-3 py-1.5 text-[15px] text-ink outline-none placeholder:text-faint max-md:max-h-40 max-md:text-[16px]"
        />
        {up.files.length ? (
          <ul aria-label="Attached files" className="flex flex-wrap gap-2 px-3 py-1">
            {up.files.map((f) => (
              <li key={f.key} className="flex max-w-60 items-center gap-1.5 rounded-md border border-line bg-surface py-1 pr-1 pl-2 text-sm">
                <span className="truncate text-ink">{f.name}</span>
                <span className="shrink-0 text-xs text-muted" role={f.progress < 1 ? "status" : undefined}>
                  {f.progress < 1 ? `${Math.round(f.progress * 100)}%` : fileSize(f.size)}
                </span>
                <IconButton label={`Remove ${f.name}`} size="sm" onClick={() => up.remove(f)}>
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : null}
        {thread ? (
          <label className="flex w-fit cursor-pointer items-center gap-2 px-3 py-1 text-sm text-ink-2">
            <Checkbox checked={also} onCheckedChange={(to) => setAlso(to === true)} />
            Also send to {direct ? "the conversation" : channel.title}
          </label>
        ) : null}
        <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
          <IconButton label="Attach files" shortcut="⌘U" side="top" size="sm" onClick={() => picker.current?.click()}>
            <Paperclip />
          </IconButton>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            aria-label="Files to attach"
            onChange={(e) => {
              void up.add([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <EmojiPicker
            align="start"
            onPick={insert}
            onCloseAutoFocus={back}
            trigger={
              <button type="button" aria-label="Emoji" className="inline-flex size-7 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
                <Smile aria-hidden className="size-4" />
              </button>
            }
          />
          <span className="min-w-0 flex-1" />
          <span id={noteId} role={note ? "status" : undefined} className={cn("px-2 text-xs", tooLong || up.problem ? "text-danger" : "text-muted")}>
            {note ?? (text.length >= 39_000 ? `${text.length.toLocaleString("en-US")} / 40,000` : null)}
          </span>
          {/* The field keeps the keyboard, for the next one. */}
          <Button variant="primary" size="sm" className={onSchedule && "rounded-r-none"} onMouseDown={(e) => e.preventDefault()} onClick={() => void submit()} disabled={!ready}>
            Send
          </Button>
          {onSchedule ? (
            <Menu>
              <MenuTrigger asChild>
                <Button variant="primary" size="sm" className="rounded-l-none border-l border-white/25 px-1.5" aria-label="Schedule for later" disabled={!text.trim() || tooLong}>
                  <ChevronDown aria-hidden />
                </Button>
              </MenuTrigger>
              <MenuContent align="end" side="top" onCloseAutoFocus={back}>
                {scheduleChoices(new Date(), timeZone).map((c) => (
                  <MenuItem key={c.label} onSelect={() => void submit(c.at)}>
                    {c.label}
                  </MenuItem>
                ))}
                <MenuItem onSelect={() => setCustom(true)}>Custom time</MenuItem>
              </MenuContent>
            </Menu>
          ) : null}
        </div>
      </div>
      <Dialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        onCloseAutoFocus={back}
        title={`Notify ${channel.memberCount} people?`}
        description={`@${asking?.wide ?? "channel"} notifies ${asking?.wide === "here" ? "everyone active" : "everyone"} in ${channel.title}.`}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void submit(asking?.at, true)}>
              {asking?.at ? "Schedule" : "Send"}
            </Button>
          </>
        }
      />
      <CustomTime open={custom} onOpenChange={setCustom} onCloseAutoFocus={back} timeZone={timeZone} onPick={(at) => void submit(at)} />
    </div>
  );
}

function CustomTime({
  open,
  onOpenChange,
  onCloseAutoFocus,
  timeZone,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCloseAutoFocus: (e: Event) => void;
  timeZone: string;
  onPick: (at: string) => void;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Schedule message"
      description={`Times are in ${timeZone.replaceAll("_", " ")}.`}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!date || !time}
            onClick={() => {
              onOpenChange(false);
              onPick(zonedTime(date, time, timeZone));
            }}
          >
            Schedule
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <Field label="Date">{({ id }) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        <Field label="Time">{({ id }) => <Input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

const suggestCommand = ({ name, after, about }: Command): Suggestion => ({ key: name, label: `/${name}`, hint: after || undefined, about, insert: `/${name}` });

function suggest(sign: Exclude<Sign, "/">, query: string, data: Pick<ComposerData, "people" | "channels">, direct: boolean, tone: number): Suggestion[] {
  const q = fold(query);
  if (sign === ":")
    return searchEmoji(q, 8).map((e) => {
      const char = withTone(e.char, tone);
      return { key: e.code, label: `${char} :${e.code}:`, insert: char, emoji: char };
    });
  if (sign === "#") return data.channels.filter((c) => c.name.includes(q)).slice(0, 8).map((c) => ({ key: c.id, label: `#${c.name}`, insert: `#${c.name}` }));
  const people = data.people
    .filter((p) => fold(p.label).split(/\s+/).some((w) => w.startsWith(q)))
    .slice(0, 8)
    .map((p): Suggestion => {
      // Two people by one name are typed with their emails, and shown by their names.
      const label = p.hint ? `${p.label} (${p.hint})` : p.label;
      return { key: p.id, label: p.label, hint: p.hint ?? undefined, insert: `@${label}`, pick: { id: p.id, label, name: p.label } };
    });
  const wide: Suggestion[] = direct
    ? []
    : [
        { key: "here", label: "@here", hint: "Notify everyone active in this channel", insert: "@here" },
        { key: "channel", label: "@channel", hint: "Notify everyone in this channel", insert: "@channel" },
      ].filter((w) => w.key.startsWith(q));
  return [...people, ...wide];
}
