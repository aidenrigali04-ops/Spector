"use client";

import { MESSAGE_LIMIT, MESSAGE_TOO_LONG, prefixLines, scheduleChoices, searchEmoji, withTone, wrapSelection, type Mark, type MentionPick, type MessageFile } from "@spector/core/messages";
import { zonedTime } from "@spector/core";
import { Bold, ChevronDown, Code, Italic, List, ListOrdered, Paperclip, Smile, SquareCode, Strikethrough, TextQuote, X } from "lucide-react";
import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Button, Dialog, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { saveDraft, setTyping } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { ComposerData, Draft } from "@/server/messages/panels";
import { EmojiPicker } from "./emoji-picker";
import { usedEmoji, useEmojiPrefs } from "./emoji-prefs";
import { fileSize } from "./message-files";
import { useAttachments } from "./uploads";

export interface Outgoing {
  text: string;
  mentions: MentionPick[];
  files: MessageFile[];
}

/** What's typed in each conversation, for this page's life; the server keeps it past that (message_drafts). */
const drafts = new Map<string, Draft>();
/** Drops a draft deleted from Drafts & sent, so the composer doesn't bring it back. */
export const forgetDraft = (channelId: string) => void drafts.set(channelId, { text: "", mentions: [] });
const SAVE_AFTER_MS = 800;
/** @here and @channel ask first when they'd reach more people than this. */
const ASK_ABOVE = 10;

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
  insert: string;
  pick?: MentionPick;
  emoji?: string;
}

/** The word being completed at the caret: @ a person, # a channel, : an emoji (after two letters). */
export function completing(text: string, caret: number): { sign: "@" | "#" | ":"; query: string; from: number } | null {
  const m = /(?:^|[\s([])([@#:])([\p{L}\p{N}_+'’-]*)$/u.exec(text.slice(0, caret));
  if (!m || (m[1] === ":" && m[2]!.length < 2)) return null;
  return { sign: m[1] as "@" | "#" | ":", query: m[2]!, from: caret - m[2]!.length - 1 };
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

/** The composer: markdown as you type or from the toolbar, @ # : completion, files, a kept draft, and Send or schedule. */
export function Composer({
  ref,
  channel,
  data,
  timeZone,
  onSend,
  onSchedule,
  onEditLast,
}: {
  ref: Ref<{ focus: () => void }>;
  channel: ChannelView;
  data: ComposerData;
  timeZone: string;
  onSend: (m: Outgoing) => void;
  onSchedule: (m: Outgoing, at: string) => Promise<string | null>;
  onEditLast: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus() }), []);
  const [text, setText] = useState(() => (drafts.get(channel.id) ?? data.draft)?.text ?? "");
  const [picks, setPicks] = useState<MentionPick[]>(() => (drafts.get(channel.id) ?? data.draft)?.mentions ?? []);
  const [caret, setCaret] = useState(0);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const { tone } = useEmojiPrefs();
  const up = useAttachments(channel.id);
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
      void setTyping(id, false).catch(() => undefined);
      if (!saving.current) return;
      clearTimeout(saving.current);
      saving.current = undefined;
      const d = drafts.get(id);
      void saveDraft(id, d?.text ?? "", d?.mentions ?? []).catch(() => undefined);
    };
  }, [channel.id]);

  // After the text changes under the caret (a completion, a toolbar mark), put the selection where it belongs.
  useEffect(() => {
    if (!select.current || !field.current) return;
    field.current.setSelectionRange(...select.current);
    select.current = null;
  }, [text]);

  const update = (next: string, mentions = picks) => {
    setText(next);
    setPicks(mentions);
    setShut(false);
    setAt(0);
    setNotice(null);
    announceTyping(channel.id, Boolean(next));
    drafts.set(channel.id, { text: next, mentions });
    clearTimeout(saving.current);
    saving.current = setTimeout(
      () => {
        saving.current = undefined;
        void saveDraft(channel.id, next, mentions).catch(() => undefined);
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
  const suggestions: Suggestion[] = !word ? [] : suggest(word.sign, word.query, data, direct, tone);
  const active = suggestions[Math.min(at, suggestions.length - 1)];
  const choose = (s: Suggestion) => {
    if (!word) return;
    const next = `${text.slice(0, word.from)}${s.insert} ${text.slice(caret).replace(/^ /, "")}`;
    if (s.emoji) usedEmoji(s.emoji);
    const end = word.from + s.insert.length + 1;
    put(next, end, end, s.pick && !picks.some((p) => p.id === s.pick!.id) ? [...picks, s.pick] : picks);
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
  const insert = (s: string) => {
    const el = field.current;
    const start = el?.selectionStart ?? text.length;
    put(text.slice(0, start) + s + text.slice(el?.selectionEnd ?? start), start + s.length);
  };

  const outgoing = (): Outgoing => ({ text, mentions: picks, files: up.files.map(({ id, name, mime, size, width, height }) => ({ id, name, mime, size, width, height })) });
  const done = () => {
    up.clear();
    update("", []);
  };
  const submit = (confirmed = false) => {
    if (!ready) return;
    const wide = /(?:^|[\s([])@(here|channel)\b/.exec(text)?.[1];
    if (wide && !direct && !confirmed && channel.memberCount > ASK_ABOVE) return setAsking(wide);
    setAsking(null);
    onSend(outgoing());
    done();
  };
  const schedule = async (when: string) => {
    if (!text.trim() || tooLong) return;
    if (up.files.length) return setNotice("A message with files can't be scheduled yet. Send it now, or take the files off.");
    const error = await onSchedule(outgoing(), when);
    if (error) return setNotice(error);
    done();
    setCustom(false);
    setNotice("Scheduled. Find it in Drafts & sent.");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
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
      const code = e.code;
      const act =
        !e.shiftKey && code === "KeyB" ? () => mark("bold")
        : !e.shiftKey && code === "KeyI" ? () => mark("italic")
        : !e.shiftKey && code === "KeyU" ? () => picker.current?.click()
        : e.shiftKey && code === "KeyX" ? () => mark("strike")
        : e.shiftKey && code === "KeyC" ? () => (e.altKey ? lines("codeBlock") : mark("code"))
        : e.shiftKey && code === "Digit7" ? () => lines("number")
        : e.shiftKey && code === "Digit8" ? () => lines("bullet")
        : e.shiftKey && code === "Digit9" ? () => lines("quote")
        : null;
      if (act) {
        e.preventDefault();
        act();
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === "ArrowUp" && !text && !e.altKey && !mod) {
      e.preventDefault();
      onEditLast();
    }
  };

  const placeholder = `Message ${channel.title}`;
  const note = tooLong ? MESSAGE_TOO_LONG : (up.problem ?? notice);
  return (
    <div
      className="relative shrink-0 px-4 pb-4"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as globalThis.Node | null) && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void up.add([...e.dataTransfer.files]);
      }}
    >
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
            </li>
          ))}
        </ul>
      ) : null}
      <div className={cn("rounded-md border bg-card shadow-button focus-within:border-cta-line", tooLong ? "border-danger" : dragging ? "border-cta" : "border-line-strong")}>
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 px-1.5 pt-1">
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
          autoFocus
          aria-label={placeholder}
          aria-describedby={note ? noteId : undefined}
          aria-autocomplete="list"
          aria-controls={suggestions.length ? listId : undefined}
          aria-activedescendant={active ? `${listId}-${suggestions.indexOf(active)}` : undefined}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setCaret(e.target.selectionStart);
            update(e.target.value);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            if (!e.clipboardData.files.length) return;
            e.preventDefault();
            void up.add([...e.clipboardData.files]);
          }}
          rows={Math.min(10, Math.max(1, text.split("\n").length))}
          className="block max-h-60 w-full resize-none bg-transparent px-3 py-1.5 text-[15px] text-ink outline-none placeholder:text-faint"
        />
        {up.files.length ? (
          <ul aria-label="Attached files" className="flex flex-wrap gap-2 px-3 py-1">
            {up.files.map((f) => (
              <li key={f.key} className="flex max-w-60 items-center gap-1.5 rounded-md border border-line bg-surface py-1 pr-1 pl-2 text-sm">
                <span className="truncate text-ink">{f.name}</span>
                <span className="shrink-0 text-xs text-muted" role={f.progress < 1 ? "status" : undefined}>
                  {f.progress < 1 ? `${Math.round(f.progress * 100)}%` : fileSize(f.size)}
                </span>
                <IconButton label={`Remove ${f.name}`} size="sm" onClick={() => up.remove(f.key)}>
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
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
            onPick={insert}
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
          <Button variant="primary" size="sm" className="rounded-r-none" onClick={() => submit()} disabled={!ready}>
            Send
          </Button>
          <Menu>
            <MenuTrigger asChild>
              <Button variant="primary" size="sm" className="rounded-l-none border-l border-white/25 px-1.5" aria-label="Schedule for later" disabled={!text.trim() || tooLong}>
                <ChevronDown aria-hidden />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" side="top">
              {scheduleChoices(new Date(), timeZone).map((c) => (
                <MenuItem key={c.label} onSelect={() => void schedule(c.at)}>
                  {c.label}
                </MenuItem>
              ))}
              <MenuItem onSelect={() => setCustom(true)}>Custom time</MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>
      <Dialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={`Notify ${channel.memberCount} people?`}
        description={`@${asking ?? "channel"} notifies ${asking === "here" ? "everyone active" : "everyone"} in ${channel.title}.`}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => submit(true)}>
              Send
            </Button>
          </>
        }
      />
      <CustomTime open={custom} onOpenChange={setCustom} timeZone={timeZone} onPick={schedule} />
    </div>
  );
}

function CustomTime({ open, onOpenChange, timeZone, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; timeZone: string; onPick: (at: string) => Promise<void> }) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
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
              void onPick(zonedTime(date, time, timeZone));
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

function suggest(sign: "@" | "#" | ":", query: string, data: ComposerData, direct: boolean, tone: number): Suggestion[] {
  const q = query.toLowerCase();
  if (sign === ":")
    return searchEmoji(q, 8).map((e) => {
      const char = withTone(e.char, tone);
      return { key: e.code, label: `${char} :${e.code}:`, insert: char, emoji: char };
    });
  if (sign === "#") return data.channels.filter((c) => c.name.includes(q)).slice(0, 8).map((c) => ({ key: c.id, label: `#${c.name}`, insert: `#${c.name}` }));
  const people = data.people
    .filter((p) => p.label.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)))
    .slice(0, 8)
    .map((p): Suggestion => ({ key: p.id, label: p.label, insert: `@${p.label}`, pick: p }));
  const wide: Suggestion[] = direct
    ? []
    : [
        { key: "here", label: "@here", hint: "Notify everyone active in this channel", insert: "@here" },
        { key: "channel", label: "@channel", hint: "Notify everyone in this channel", insert: "@channel" },
      ].filter((w) => w.key.startsWith(q));
  return [...people, ...wide];
}
