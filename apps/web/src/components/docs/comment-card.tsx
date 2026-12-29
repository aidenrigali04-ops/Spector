"use client";

import { findMentions } from "@spector/core";
import { COMMENT_REACTIONS, keptTime, MAX_COMMENT_LENGTH } from "@spector/core/docs";
import { clsx } from "clsx";
import { Check, MoreVertical, RotateCcw, SmilePlus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { MentionField } from "../crm/mention-field";
import {
  Avatar,
  Button,
  Checkbox,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Popover,
} from "../ui";
import { holdFocusOnButtons } from "./card-press";
import { ReplyWithSpector, type CommentSpector, type UnsentReply } from "./comment-spector";
import type { CommentMember, CommentView, DocComments, ThreadView } from "./comments-data";

/*
 * A comment thread's card, as Google Docs draws one beside the text: who wrote it and when, what they wrote,
 * the reactions, and its replies. Folded, it shows the first comment and how many replies; active (clicked, or
 * the cursor in its text), all of it and a box to reply. Resolve hides the thread; the comment list reopens it.
 * Only a comment's author edits or deletes it; deleting the first comment deletes the thread. With `canComment`
 * false (a document in the trash) it's for reading. An @ in a comment lists the firm's members (Task 21); a thread
 * assigned to someone says so, and its assignee marks it done.
 */

export interface CommentCardProps {
  thread: ThreadView;
  active: boolean;
  viewerId: string;
  timeZone: string;
  canComment: boolean;
  send: DocComments["send"];
  /** Whom a comment can @mention, and whose names in its text are mentions. */
  members: readonly CommentMember[];
  onActivate: () => void;
  /** The quote it's on, shown in the comment list; `gone` when that text was deleted. */
  quote?: { text: string; gone: boolean };
  /** Goes to the text it's on (in the comment list, the quote is a button). */
  onJump?: () => void;
  /** Back to the text, the keyboard with it. */
  onReturn?: () => void;
  /** Spector drafts a reply here, and opens the change a thread asks for; null where that's off ("docs-comments"). */
  spector?: CommentSpector | null;
  /** The reply typed here and not posted, kept while the card is folded or away. */
  unsent?: UnsentReply;
  onUnsent: (next: UnsentReply) => void;
  className?: string;
}

const NOTHING: UnsentReply = { text: "", drafted: null };

/** A thread's card. */
export function CommentCard({
  thread,
  active,
  viewerId,
  timeZone,
  canComment,
  send,
  members,
  onActivate,
  quote,
  onJump,
  onReturn,
  spector = null,
  unsent = NOTHING,
  onUnsent,
  className,
}: CommentCardProps) {
  const resolved = thread.resolvedAt !== null;
  const replies = active ? thread.replies : [];
  const label = `Comment by ${thread.authorName}`;
  return (
    <article
      aria-label={label}
      data-thread={thread.id}
      data-active={active || undefined}
      onClick={onActivate}
      onFocus={onActivate}
      onMouseDown={holdFocusOnButtons}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onReturn && !event.defaultPrevented) {
          event.preventDefault();
          onReturn();
        }
      }}
      className={clsx(
        "rounded-lg border bg-card p-3 text-sm text-ink transition-shadow",
        active
          ? "border-line-strong shadow-modal"
          : "cursor-pointer border-line shadow-button hover:shadow-modal",
        className,
      )}
    >
      {quote ? (
        <p
          className={clsx(
            "mb-2 border-l-2 pl-2 text-xs",
            quote.gone ? "border-line text-ink-2" : "border-[#f4c430] text-ink-2",
          )}
        >
          {quote.gone ? (
            <>
              <span className="italic">The text this was on was deleted: </span>
              <span className="line-clamp-2">{quote.text}</span>
            </>
          ) : onJump ? (
            <button
              type="button"
              aria-label={`Go to “${quote.text.slice(0, 80)}” in the document`}
              onClick={(event) => {
                event.stopPropagation();
                onJump();
              }}
              className="line-clamp-2 text-left hover:underline"
            >
              {quote.text}
            </button>
          ) : (
            <span className="line-clamp-2">{quote.text}</span>
          )}
        </p>
      ) : null}
      <OneComment
        comment={thread}
        first
        viewerId={viewerId}
        timeZone={timeZone}
        canComment={canComment}
        send={send}
        members={members}
        actions={
          canComment ? (
            resolved ? (
              <IconButton
                label="Reopen"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  void send({ op: "resolve", comment: thread.id, resolved: false });
                }}
              >
                <RotateCcw className="size-4" />
              </IconButton>
            ) : (
              <IconButton
                label={thread.assigneeId === viewerId ? "Mark as done" : "Resolve"}
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  void send({ op: "resolve", comment: thread.id, resolved: true }).then(() =>
                    onReturn?.(),
                  );
                }}
              >
                <Check className="size-4" />
              </IconButton>
            )
          ) : null
        }
      />
      {thread.assigneeName ? (
        <p className="mt-2 text-xs text-ink-2">
          {thread.assigneeId === viewerId ? "Assigned to you" : `Assigned to ${thread.assigneeName}`}
        </p>
      ) : null}
      {resolved ? (
        <p className="mt-2 text-xs text-ink-2">
          {thread.assigneeName ? "Marked as done by " : "Resolved by "}
          {thread.resolvedByName}
        </p>
      ) : null}
      {replies.map((reply) => (
        <div key={reply.id} className="mt-3 border-t border-line pt-3">
          <OneComment
            comment={reply}
            first={false}
            viewerId={viewerId}
            timeZone={timeZone}
            canComment={canComment}
            send={send}
            members={members}
          />
        </div>
      ))}
      {!active && thread.replies.length ? (
        // A button, so the replies open from the keyboard even where nothing else on the card takes focus.
        <button type="button" className="mt-2 block text-xs font-medium text-cta">
          {thread.replies.length === 1 ? "1 reply" : `${thread.replies.length} replies`}
        </button>
      ) : null}
      {!active && canComment && unsent.text.trim() ? (
        <button type="button" className="mt-2 block text-xs font-medium text-ink-2">
          Your reply isn&apos;t posted yet
        </button>
      ) : null}
      {active && canComment ? (
        <div className="mt-3" onClick={(event) => event.stopPropagation()}>
          <Composer
            label={`Reply to ${thread.authorName}`}
            placeholder="Reply"
            submit="Reply"
            folded
            members={members}
            onSubmit={(body) => send({ op: "reply", comment: thread.id, body })}
            onCancel={onReturn}
            kept={{ unsent, set: onUnsent }}
            spector={spector && { spector, thread }}
          />
        </div>
      ) : null}
    </article>
  );
}

/** One comment in a thread: its author, when, what it says, its reactions, and its author's Edit and Delete. */
function OneComment({
  comment,
  first,
  viewerId,
  timeZone,
  canComment,
  send,
  members,
  actions,
}: {
  comment: CommentView;
  first: boolean;
  viewerId: string;
  timeZone: string;
  canComment: boolean;
  send: DocComments["send"];
  members: readonly CommentMember[];
  actions?: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const mine = comment.authorId === viewerId && canComment;
  return (
    <div>
      <div className="flex items-start gap-2">
        <Avatar name={comment.authorName} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-ink">{comment.authorName}</p>
          <p className="text-xs text-ink-2">
            <time dateTime={comment.createdAt}>
              {keptTime(new Date(comment.createdAt), timeZone)}
            </time>
            {comment.editedAt ? " (edited)" : null}
          </p>
        </div>
        <div className="-mt-1 -mr-1 flex shrink-0 items-center">
          {actions}
          {mine ? (
            <Menu>
              <MenuTrigger asChild>
                <IconButton
                  label={first ? "More options for this thread" : "More options for this reply"}
                  size="sm"
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreVertical className="size-4" />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <MenuItem onSelect={() => setEditing(true)}>Edit</MenuItem>
                <MenuItem destructive onSelect={() => setDeleting(true)}>
                  Delete
                </MenuItem>
              </MenuContent>
            </Menu>
          ) : null}
        </div>
      </div>
      {editing ? (
        <div className="mt-2" onClick={(event) => event.stopPropagation()}>
          <Composer
            label="Edit comment"
            initial={comment.body}
            submit="Save"
            autoFocus
            members={members}
            onSubmit={async (body) => {
              const done = await send({ op: "edit", comment: comment.id, body });
              if (done) setEditing(false);
              return done;
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <p className="mt-1.5 break-words whitespace-pre-wrap text-ink">
          <CommentText text={comment.body} members={members} />
        </p>
      )}
      {deleting ? (
        <div
          role="alertdialog"
          aria-label={first ? "Delete this thread?" : "Delete this reply?"}
          className="mt-2 rounded-md border border-line bg-surface p-2"
          onClick={(event) => event.stopPropagation()}
        >
          <p className="text-sm text-ink">{first ? "Delete this thread?" : "Delete this reply?"}</p>
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" onClick={() => setDeleting(false)} autoFocus>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() =>
                void send({ op: "delete", comment: comment.id }).then(() => setDeleting(false))
              }
            >
              Delete
            </Button>
          </div>
        </div>
      ) : null}
      <Reactions comment={comment} canComment={canComment} send={send} />
    </div>
  );
}

/** The reactions under a comment, each with how many and whether this person's among them; and Add reaction. */
function Reactions({
  comment,
  canComment,
  send,
}: {
  comment: CommentView;
  canComment: boolean;
  send: DocComments["send"];
}) {
  const [open, setOpen] = useState(false);
  const react = (emoji: (typeof COMMENT_REACTIONS)[number], reacted: boolean) =>
    void send({ op: "react", comment: comment.id, emoji, reacted });
  if (!comment.reactions.length && !canComment) return null;
  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-1"
      onClick={(event) => event.stopPropagation()}
    >
      {comment.reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          aria-pressed={r.mine}
          disabled={!canComment}
          title={r.names.join(", ")}
          aria-label={`${r.emoji} ${r.count}: ${r.names.join(", ")}`}
          onClick={() => react(r.emoji, !r.mine)}
          className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface px-2 text-xs text-ink-2 transition-colors hover:border-line-strong aria-pressed:border-cta aria-pressed:bg-cta-soft aria-pressed:text-ink disabled:cursor-default"
        >
          <span aria-hidden>{r.emoji}</span>
          <span aria-hidden>{r.count}</span>
        </button>
      ))}
      {canComment ? (
        <Popover
          open={open}
          onOpenChange={setOpen}
          label="Add reaction"
          side="bottom"
          className="flex gap-1 p-1.5"
          trigger={
            <button
              type="button"
              aria-label="Add reaction"
              className="inline-flex size-6 items-center justify-center rounded-full text-icon transition-colors hover:bg-surface hover:text-ink"
            >
              <SmilePlus aria-hidden className="size-4" />
            </button>
          }
        >
          {COMMENT_REACTIONS.map((emoji) => {
            const mine = comment.reactions.some((r) => r.emoji === emoji && r.mine);
            return (
              <button
                key={emoji}
                type="button"
                aria-label={emoji}
                aria-pressed={mine}
                onClick={() => {
                  react(emoji, !mine);
                  setOpen(false);
                }}
                className="inline-flex size-8 items-center justify-center rounded-md text-lg transition-colors hover:bg-surface aria-pressed:bg-cta-soft"
              >
                {emoji}
              </button>
            );
          })}
        </Popover>
      ) : null}
    </div>
  );
}

/** A comment's text, each @mention of a member in the link color, as Google Docs shows them. */
function CommentText({ text, members }: { text: string; members: readonly CommentMember[] }) {
  const found = members.length ? findMentions(text, members) : [];
  if (!found.length) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const m of found) {
    if (m.start > at) parts.push(text.slice(at, m.start));
    parts.push(
      <span key={m.start} className="font-medium text-cta">
        {text.slice(m.start, m.end)}
      </span>,
    );
    at = m.end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

/** The first member a text mentions: whom a new comment can be assigned to. */
function firstMentioned(text: string, members: readonly CommentMember[]): CommentMember | null {
  const [first] = findMentions(text, members);
  return first ? (members.find((m) => m.id === first.id) ?? null) : null;
}

/**
 * A box to write a comment, a reply or an edit in. An @ lists the firm's members. ⌘Enter (Ctrl+Enter) sends it;
 * Esc cancels (with the list open, Esc only closes the list). `folded`: a one-line box whose buttons appear once
 * something's typed in it. `assign`: a new comment that mentions someone can be assigned to them, as Google Docs'
 * "Assign to". What's typed stays when sending fails, and with `kept` when the box goes away too.
 */
export function Composer({
  label,
  placeholder,
  submit,
  initial = "",
  autoFocus = false,
  folded = false,
  members = [],
  assign = false,
  onSubmit,
  onCancel,
  kept = null,
  spector = null,
}: {
  label: string;
  placeholder?: string;
  submit: string;
  initial?: string;
  autoFocus?: boolean;
  folded?: boolean;
  members?: readonly CommentMember[];
  assign?: boolean;
  onSubmit: (body: string, assignee?: string) => Promise<string | boolean>;
  onCancel?: () => void;
  /** Where what's typed is kept, when it's to outlast the box. */
  kept?: { unsent: UnsentReply; set: (next: UnsentReply) => void } | null;
  /** Spector under the box, for a reply to this thread. */
  spector?: { spector: CommentSpector; thread: ThreadView } | null;
}) {
  const [own, setOwn] = useState<UnsentReply>({ text: initial, drafted: null });
  const { unsent, set } = kept ?? { unsent: own, set: setOwn };
  const { text } = unsent;
  const setText = (next: string) => set({ ...unsent, text: next });
  // Each time the box is cancelled or posted, what Spector was doing for it is over.
  const [round, setRound] = useState(0);
  const [sending, setSending] = useState(false);
  const [focused, setFocused] = useState(autoFocus);
  // Whom "Assign to" is ticked for: ticked for one person, not for whoever the text mentions first later.
  const [assigning, setAssigning] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useId();
  const hint = useId();
  useEffect(() => {
    if (autoFocus) box.current?.querySelector("textarea")?.focus();
  }, [autoFocus]);
  const empty = !text.trim();
  const mentioned = assign ? firstMentioned(text, members) : null;
  const assignee = mentioned?.reads && assigning === mentioned.id ? mentioned : null;
  const go = async () => {
    if (empty || sending) return;
    setRound((n) => n + 1);
    setSending(true);
    const done = await onSubmit(text.trim(), assignee?.id);
    setSending(false);
    if (done) {
      set(NOTHING);
      setAssigning(null);
    }
  };
  const cancel = () => {
    setRound((n) => n + 1);
    set({ text: initial, drafted: null });
    setAssigning(null);
    onCancel?.();
  };
  const showButtons = !folded || focused || !empty;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void go();
      }}
    >
      <div ref={box}>
        <MentionField
          id={field}
          label={label}
          placeholder={placeholder ?? label}
          value={text}
          onChange={setText}
          members={members}
          maxLength={MAX_COMMENT_LENGTH}
          rows={folded && !focused && empty ? 1 : 3}
          describedBy={hint}
          onSubmit={() => void go()}
          onEscape={cancel}
          onFocusChange={setFocused}
          className="min-h-0! resize-none border-line-strong bg-paper px-2.5 py-1.5 text-sm leading-5 placeholder:text-muted focus:border-cta"
        />
      </div>
      <span id={hint} className="sr-only">
        Type @ to mention a colleague. Press Command or Control and Enter to send, Escape to cancel.
      </span>
      {mentioned ? (
        <label
          className={clsx(
            "mt-2 flex items-center gap-2 text-xs",
            mentioned.reads ? "text-ink-2" : "text-muted",
          )}
        >
          <Checkbox
            checked={assignee !== null}
            disabled={!mentioned.reads}
            onCheckedChange={(on) => setAssigning(on === true ? mentioned.id : null)}
          />
          Assign to {mentioned.name}
          {/* Only someone who can open the document can be given a task on it. */}
          {mentioned.reads ? null : <span>(can&apos;t open this document)</span>}
        </label>
      ) : null}
      {showButtons ? (
        <div className="mt-2 flex justify-end gap-2">
          <Button
            size="sm"
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={cancel}
          >
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={empty} loading={sending}>
            {assignee ? "Assign" : submit}
          </Button>
        </div>
      ) : null}
      {spector ? <ReplyWithSpector key={round} {...spector} box={{ unsent, set, focus: () => box.current?.querySelector("textarea")?.focus() }} /> : null}
    </form>
  );
}
