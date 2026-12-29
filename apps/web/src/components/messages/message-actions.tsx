"use client";

import { textOf, type MessageRow } from "@spector/core/messages";
import { Bookmark, CalendarPlus, CircleDot, Clock, Copy, History, Link2, ListTodo, MessageSquareText, MoreHorizontal, Pencil, Pin, PinOff, SmilePlus, Trash2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { Fragment, useEffect, useRef, type PointerEvent, type SyntheticEvent } from "react";
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { EmojiPicker } from "./emoji-picker";
import { newEventFrom } from "./from-message";
import type { Item } from "./message";
import { useStep } from "./phone";
import { isDirectPlace, useMessages, type Asking } from "./use-messages";

/* What can be done with a message: over its corner with a mouse or the keyboard, or in a sheet when it's held on a phone. */

interface Action {
  name: string;
  Icon: LucideIcon;
  /** What it does, or the page it opens. That one's address is made in the browser, which knows the site's. */
  does: (() => void) | { opens: () => string };
  danger?: boolean;
  /** Why it can't be done here. */
  blocked?: string;
}

export interface ActionsProps {
  message: MessageRow;
  item: Item;
  inThread: boolean;
  /** Gives the keyboard back to the message. */
  back: () => void;
  onAsk: (about: Asking["about"]) => void;
}

const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined);

/** The menu's actions: what anyone does with it, then what its author or an admin does to it. */
function useActions({ message: m, item, onAsk }: ActionsProps): Action[][] {
  const { me, canModerate, place, togglePin } = useMessages();
  const where = place(m.channelId);
  const mine = m.authorId === me.id;
  const theirs = mine || canModerate;
  const some = (...list: (Action | null | undefined | false)[]) => list.filter((a): a is Action => Boolean(a));
  return [
    some(
      item.onUnread && { name: "Mark unread", Icon: CircleDot, does: item.onUnread },
      { name: "Remind me", Icon: Clock, does: () => onAsk("remind") },
      { name: "Copy link", Icon: Link2, does: () => copy(`${location.origin}/messages/${m.channelId}?m=${m.id}`) },
      // Pinning needs a conversation that's open to posts.
      where?.canPost && { name: m.pinned ? "Unpin" : "Pin to this conversation", Icon: m.pinned ? PinOff : Pin, does: () => togglePin(m) },
      where && !isDirectPlace(where) && !where.onlyView && { name: "Create or link a task", Icon: ListTodo, does: () => onAsk("task") },
      where && !isDirectPlace(where) && !where.onlyView && { name: "Create event", Icon: CalendarPlus, does: { opens: () => newEventFrom(m, where) } },
    ),
    some(
      mine && !where?.onlyView && { name: "Edit message", Icon: Pencil, does: item.onEdit },
      theirs && m.editedAt !== null && { name: "See earlier versions", Icon: History, does: () => onAsk("versions") },
      theirs && !where?.onlyView && { name: "Delete message", Icon: Trash2, danger: true, does: () => onAsk("delete"), blocked: where?.onHold ? "On legal hold" : undefined },
    ),
  ].filter((group) => group.length);
}

/** One of them in the menu: a component, so nothing of it is made until the menu is open. */
function ActionItem({ action: { name, Icon, does, danger, blocked } }: { action: Action }) {
  if (typeof does === "object")
    return (
      <MenuItem asChild>
        <Link href={does.opens()} prefetch={false}>
          <Icon aria-hidden />
          {name}
        </Link>
      </MenuItem>
    );
  return (
    <MenuItem destructive={danger} disabled={Boolean(blocked)} onSelect={does}>
      <Icon aria-hidden />
      {name}
      {blocked ? <span className="ml-auto pl-3 text-xs">{blocked}</span> : null}
    </MenuItem>
  );
}

const TOOL = "inline-flex size-7 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring";

/** Over a message's corner while it's pointed at or the keyboard is in it. */
export function MessageTools({ open, onBusy, ...props }: ActionsProps & { open: boolean; onBusy: (busy: boolean) => void }) {
  const { message: m, inThread, back } = props;
  const { place, quick, toggleReaction, toggleSaved, openThread } = useMessages();
  const actions = useActions(props);
  /** A menu closes: the keyboard goes back to the message, unless what was chosen took it (an edit, a dialog). */
  const closed = (e: Event) => {
    e.preventDefault();
    if (document.activeElement === document.body) back();
  };
  return (
    <div role="toolbar" aria-label="Message actions" className={cn("absolute -top-3 right-4 z-10 gap-0.5 rounded-md border border-line bg-card p-0.5 shadow-float group-hover:flex", open ? "flex" : "hidden")}>
      {/* Reacting and replying need a conversation that's open to posts. */}
      {place(m.channelId)?.canPost ? (
        <>
          {quick.map((e) => (
            <IconButton key={e} label={`React with ${e}`} size="sm" side="top" onClick={() => toggleReaction(m, e)}>
              <span aria-hidden>{e}</span>
            </IconButton>
          ))}
          <EmojiPicker
            onPick={(e) => toggleReaction(m, e)}
            onOpenChange={onBusy}
            onCloseAutoFocus={closed}
            trigger={
              <button type="button" aria-label="Add reaction" className={TOOL}>
                <SmilePlus aria-hidden className="size-4" />
              </button>
            }
          />
          {inThread ? null : (
            <IconButton label="Reply in thread" size="sm" side="top" onClick={() => openThread(m.threadParentId ?? m.id)}>
              <MessageSquareText />
            </IconButton>
          )}
        </>
      ) : null}
      <IconButton label={m.saved ? "Remove from Later" : "Save for later"} size="sm" side="top" onClick={() => toggleSaved(m)}>
        <Bookmark className={cn(m.saved && "fill-current text-cta-ink")} />
      </IconButton>
      <Menu onOpenChange={onBusy}>
        <MenuTrigger asChild>
          <button type="button" aria-label="More actions" className={TOOL}>
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        </MenuTrigger>
        <MenuContent align="end" onCloseAutoFocus={closed}>
          {actions.map((group, i) => (
            <Fragment key={group[0]!.name}>
              {i ? <MenuSeparator /> : null}
              {group.map((a) => (
                <ActionItem key={a.name} action={a} />
              ))}
            </Fragment>
          ))}
        </MenuContent>
      </Menu>
    </div>
  );
}

const HOLD_MS = 450;
/** How far a finger may stray and still be holding, not scrolling. */
const STILL_PX = 10;
/** How soon after the finger lifts the click that ends a hold comes, on the phones that send one. */
const CLICK_MS = 350;

/** Tells when a message is held with a finger; without `onHeld` it can't be. What's spread on it goes on the message. */
export function useHeld(onHeld: (() => void) | null) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const from = useRef({ x: 0, y: 0, touch: false });
  /** It was held: lifting the finger isn't a tap on whatever is under it by then, the message or the sheet that came over it. */
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const lift = () => {
    stop();
    if (held.current) timer.current = setTimeout(() => (held.current = false), CLICK_MS);
  };
  /** React also tells a message of what happens in its card and its sheet, which aren't on it. */
  const on = (e: SyntheticEvent) => e.currentTarget.contains(e.target as Node);
  return {
    onPointerDown: (e: PointerEvent) => {
      // What's pressed after a hold is meant, in the sheet too.
      held.current = false;
      stop();
      if (!on(e)) return;
      from.current = { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" };
      if (!onHeld || e.pointerType !== "touch" || !e.isPrimary) return;
      timer.current = setTimeout(() => {
        held.current = true;
        onHeld();
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (!held.current && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > STILL_PX) stop();
    },
    onPointerUp: lift,
    // The list began to scroll.
    onPointerCancel: lift,
    onClickCapture: (e: React.MouseEvent) => {
      if (!held.current) return;
      held.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // Android's own menu for a held link or text.
    onContextMenu: (e: React.MouseEvent) => {
      if (onHeld && from.current.touch && on(e)) e.preventDefault();
    },
  };
}

/** What can be done with a message that's held on a phone. */
export function MessageSheet({ author, onClose, ...props }: ActionsProps & { author: string; onClose: () => void }) {
  const { message: m, inThread, back } = props;
  const { place, quick, toggleReaction, toggleSaved, openThread } = useMessages();
  const canPost = Boolean(place(m.channelId)?.canPost);
  const first: Action[] = [
    ...(canPost && !inThread ? [{ name: "Reply in thread", Icon: MessageSquareText, does: () => openThread(m.threadParentId ?? m.id) }] : []),
    { name: m.saved ? "Remove from Later" : "Save for later", Icon: Bookmark, does: () => toggleSaved(m) },
    ...(m.bodyText ? [{ name: "Copy text", Icon: Copy, does: () => copy(textOf(m)) }] : []),
  ];
  const groups = [first, ...useActions(props)];
  // On a phone Back closes it. The step waits for the finger to lift: a browser's own Back passes over one nobody made.
  const step = useStep(onClose);
  useEffect(() => {
    window.addEventListener("pointerup", step.take, { once: true });
    return () => window.removeEventListener("pointerup", step.take);
  }, [step]);
  const close = () => {
    onClose();
    step.drop();
  };
  const choose = (does: Action["does"]) => {
    if (typeof does === "object") {
      onClose();
      return step.go(does.opens());
    }
    close();
    does();
  };
  const react = (emoji: string) => choose(() => toggleReaction(m, emoji));
  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-[rgb(14_20_34/0.32)] animate-fade" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // The sheet itself: a button would look chosen already.
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (document.activeElement === document.body) back();
          }}
          className="scroll-quiet fixed inset-x-0 bottom-0 z-[var(--z-modal)] mx-auto max-h-[85dvh] max-w-md overflow-y-auto rounded-t-2xl bg-paper px-2 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-ink shadow-modal outline-none animate-rise"
        >
          <Dialog.Title className="sr-only">{author}’s message</Dialog.Title>
          {canPost ? (
            <div className="flex items-center gap-2 px-2 pb-2">
              {quick.map((e) => (
                <button key={e} type="button" aria-label={`React with ${e}`} onClick={() => react(e)} className="flex size-11 items-center justify-center rounded-full bg-surface text-xl outline-none active:bg-surface-strong focus-visible:ring-2 focus-visible:ring-ring">
                  <span aria-hidden>{e}</span>
                </button>
              ))}
              <EmojiPicker
                onPick={react}
                trigger={
                  <button type="button" aria-label="Add reaction" className="flex size-11 items-center justify-center rounded-full bg-surface text-icon outline-none active:bg-surface-strong focus-visible:ring-2 focus-visible:ring-ring">
                    <SmilePlus aria-hidden className="size-5" />
                  </button>
                }
              />
            </div>
          ) : null}
          {groups.map((group) => (
            <ul key={group[0]!.name} className="border-t border-line py-1 first:border-t-0">
              {group.map((a) => (
                <li key={a.name}>
                  <button
                    type="button"
                    disabled={Boolean(a.blocked)}
                    onClick={() => choose(a.does)}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-[15px] outline-none active:bg-surface focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
                      a.danger ? "text-danger" : "[&_svg]:text-icon",
                    )}
                  >
                    <a.Icon aria-hidden />
                    {a.name}
                    {a.blocked ? <span className="ml-auto text-sm">{a.blocked}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
