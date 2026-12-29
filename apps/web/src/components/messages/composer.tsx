"use client";

import { zonedTime } from "@spector/core";
import {
  ASK_MAX,
  askedOf,
  commandsFor,
  composeMessage,
  MESSAGE_LIMIT,
  MESSAGE_TOO_LONG,
  readCommand,
  scheduleChoices,
  threadIn,
  wideMention,
  type Ask,
  type MessageFile,
  type Typed,
} from "@spector/core/messages";
import { AtSign, CaseSensitive, ChevronDown, Paperclip, Smile, X } from "lucide-react";
import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Button, Checkbox, Dialog, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { usePersistentState } from "@/lib/use-persistent-state";
import { saveDraft, setTyping } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { ComposerData } from "@/server/messages/panels";
import { draftArrived, draftWaits, heldDraft, holdDraft, typedAfter, useDraft } from "./drafts";
import { EmojiPicker } from "./emoji-picker";
import { fileSize } from "./message-files";
import { useTouch, useWriting } from "./phone";
import { Formatting, Suggestions, useTyping } from "./typing";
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

const NOTHING: Typed = { text: "", mentions: [] };
const SAVE_AFTER_MS = 800;
/** @here and @channel ask first when they'd reach more people than this. */
const ASK_ABOVE = 10;
export const ONLY_YOU = "Only you will see the answer.";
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

/** The files a paste is for. Office copies a picture of a selection beside its text; Finder, a file's name beside the file. */
function pastedFiles(data: DataTransfer): File[] {
  const files = [...data.files];
  const text = data.getData("text/plain").normalize().trim();
  return !text || files.every((f) => text.includes(f.name.normalize())) ? files : [];
}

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
  onAsk,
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
  /** Asks Spector, for a message that begins with its name: nothing is posted. Without it, that's a message like any other. */
  onAsk?: (question: string, namesRecord: boolean) => void;
  onEditLast: () => void;
  /** Someone is typing here now, of the composers on the screen. */
  onFocus?: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const touch = useTouch();
  const { writing, keys } = useWriting();
  const key = thread ?? channel.id;
  const { draft: saved } = data;
  const typed = useDraft(key, saved ?? null);
  const { text } = typed;
  const direct = channel.kind === "dm" || channel.kind === "group_dm";
  /** Whom the message reaches, asked about before it goes now, or at a time. */
  const [asking, setAsking] = useState<{ wide: "here" | "channel"; at: string | null } | null>(null);
  const [custom, setCustom] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [also, setAlso] = useState(false);
  const [formatting, setFormatting] = usePersistentState("spector:messages-formatting", "shown");
  const up = useAttachments(channel.id, key);
  const noteId = useId();
  const saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const update = (typed: Typed) => {
    holdDraft(key, typed, saved !== undefined);
    setNotice(null);
    // What's asked of Spector is for no one else, that it's being typed included.
    if (!thread) announceTyping(channel.id, Boolean(typed.text) && !(onAsk && askedOf(typed) !== null));
    clearTimeout(saving.current);
    if (draftWaits(key)) return;
    saving.current = setTimeout(
      () => {
        saving.current = undefined;
        keepDraft(channel.id, thread, typed);
      },
      typed.text ? SAVE_AFTER_MS : 0,
    );
  };
  const typing = useTyping({ typed, onTyped: update, data, wide: !direct && !thread, commands: onCommand && ((name) => commandsFor(name, direct)), spector: Boolean(onAsk) });
  const { field, shift } = typing;
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus(), attach: (files) => void up.add(files) }));

  const question = onAsk ? askedOf(typed) : null;
  const tooLong = text.length > MESSAGE_LIMIT;
  const ready = (Boolean(text.trim()) || up.files.length > 0) && !tooLong && !up.uploading;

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

  // A thread's draft arrives after its field: what's been typed by then goes after it, the caret where it was.
  useEffect(() => {
    if (saved === undefined) return;
    const typed = heldDraft(key).text.length;
    const both = draftArrived(key, saved);
    if (!both) return;
    shift(both.text.length - typed);
    keepDraft(channel.id, thread, both);
  }, [saved, key, channel.id, thread, shift]);

  /** What opened from the composer closes, and typing goes on. */
  const back = (e: Event) => {
    e.preventDefault();
    field.current?.focus();
  };
  /** Back in the field, ahead of anything typed since, with what went wrong. */
  const putBack = (typed: Typed, error: string) => {
    update(typedAfter(typed, heldDraft(key)));
    setNotice(error);
  };

  /** Does what a command asks for. It leaves the field at once too, unless it has to be put another way. */
  const command = async (asked: Ask, typed: Typed) => {
    if (asked.does === "explain") return setNotice(asked.why);
    update(NOTHING);
    const error = await onCommand!(asked);
    if (error) putBack(typed, error);
  };

  /** Sends what's typed, now or at a time. It leaves the field at once, so it can't go twice. */
  const submit = async (when: string | null = null, confirmed = false) => {
    if (when === null && up.uploading) return setNotice(STILL_UPLOADING);
    if (when === null ? !ready : !text.trim() || tooLong) return;
    if (onAsk && question !== null) {
      if (up.files.length) return setNotice("Spector can't read files here. Take them off first.");
      if (when !== null) return setNotice("A question for Spector can't be scheduled.");
      if (!question) return setNotice("What would you like to ask?");
      if (question.length > ASK_MAX) return setNotice(`A question can be up to ${ASK_MAX.toLocaleString("en-US")} characters.`);
      update(NOTHING);
      return onAsk(question, typed.mentions.some((m) => m.kind && question.includes(`@${m.label}`)));
    }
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
    update(NOTHING);
    if (!scheduled) return;
    setNotice("Scheduling…");
    const error = await scheduled;
    if (error) putBack(typed, error);
    else setNotice("Scheduled. Find it in Drafts & sent.");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (typing.onKeyDown(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    // A phone's keyboard has no Shift+Enter: there Enter starts a line, and Send sends.
    if (e.key === "Enter" && !e.shiftKey && (!touch || mod)) {
      e.preventDefault();
      void submit();
    } else if (e.key === "ArrowUp" && !text && !e.altKey && !mod) {
      e.preventDefault();
      onEditLast();
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      picker.current?.click();
    }
  };

  const placeholder = thread ? "Reply…" : `Message ${channel.title}`;
  const note = tooLong ? MESSAGE_TOO_LONG : (up.problem ?? (notice === STILL_UPLOADING && !up.uploading ? null : notice) ?? (question === null ? null : ONLY_YOU));
  return (
    <div className="relative shrink-0 px-4 pb-4" onFocus={onFocus}>
      <Suggestions typing={typing} className="right-4 left-4" />
      <div {...keys} className={cn("group rounded-md border bg-card shadow-button focus-within:border-cta-line", tooLong ? "border-danger" : "border-line-strong")}>
        {/* On a phone it comes and goes with the keyboard: without it the messages have its room. */}
        {formatting === "shown" ? <Formatting typing={typing} className={cn("px-1.5 pt-1", !writing && "max-md:not-group-focus-within:hidden")} /> : null}
        <textarea
          {...typing.props}
          autoFocus={autoFocus}
          aria-label={thread ? `Reply to the t${threadIn(channel.title).slice(1)}` : placeholder}
          aria-describedby={note ? noteId : undefined}
          placeholder={placeholder}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const files = pastedFiles(e.clipboardData);
            if (!files.length) return typing.props.onPaste(e);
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
          <IconButton label={formatting === "shown" ? "Hide formatting" : "Show formatting"} side="top" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => setFormatting(formatting === "shown" ? "hidden" : "shown")}>
            <CaseSensitive />
          </IconButton>
          <EmojiPicker
            align="start"
            onPick={typing.insert}
            onCloseAutoFocus={back}
            trigger={
              <button type="button" aria-label="Emoji" className="inline-flex size-7 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
                <Smile aria-hidden className="size-4" />
              </button>
            }
          />
          <IconButton label="Name a person or a record" shortcut="@" side="top" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={typing.name}>
            <AtSign />
          </IconButton>
          <span className="min-w-0 flex-1" />
          <span id={noteId} role={note ? "status" : undefined} className={cn("px-2 text-xs", tooLong || up.problem ? "text-danger" : "text-muted")}>
            {note ?? (text.length >= 39_000 ? `${text.length.toLocaleString("en-US")} / 40,000` : null)}
          </span>
          {/* The field keeps the keyboard, for the next one. */}
          <Button variant="primary" size="sm" className={onSchedule && question === null ? "rounded-r-none" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => void submit()} disabled={!ready}>
            {question === null ? "Send" : "Ask"}
          </Button>
          {onSchedule && question === null ? (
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
      {typing.dialog}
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
