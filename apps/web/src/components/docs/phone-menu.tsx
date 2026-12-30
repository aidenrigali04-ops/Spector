"use client";

import type { ShortcutId } from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { useRef, useState } from "react";
import {
  EllipsisVertical,
  FileDown,
  FilePen,
  Hash,
  History,
  Languages,
  ListChecks,
  MessageSquarePlus,
  Redo2,
  Search,
  Sparkles,
  SpellCheck,
  TextCursorInput,
  Undo2,
  UserPlus,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { floating, FOCUS_RING, menuItem, Tip } from "../ui";
import { isEnabled, isShown, runCommand, type DocMode, type DocUi } from "./commands";

/*
 * The phone layout (Slice 4d): on a phone the menu bar and the toolbar give way to this one menu at the end of the
 * title bar, and to Add comment at the bottom of the screen. What a phone does with a document is read it, comment,
 * accept or reject suggestions, and change its words, so these are the commands it keeps: undo and redo, comments and
 * suggestions, find and the word count, and sharing, downloading or looking back at the document. Each runs the same
 * command as the menus and keys, and is dimmed when it can't run, as theirs are.
 */

const ITEMS: readonly ({ id: ShortcutId; label: string; icon: React.ReactNode } | "separator")[] = [
  { id: "undo", label: "Undo", icon: <Undo2 aria-hidden className="size-4" /> },
  { id: "redo", label: "Redo", icon: <Redo2 aria-hidden className="size-4" /> },
  "separator",
  {
    id: "comment",
    label: "Add comment",
    icon: <MessageSquarePlus aria-hidden className="size-4" />,
  },
  {
    id: "review_suggestions",
    label: "Review suggested edits",
    icon: <ListChecks aria-hidden className="size-4" />,
  },
  "separator",
  { id: "find", label: "Find in document", icon: <Search aria-hidden className="size-4" /> },
  { id: "word_count", label: "Word count", icon: <Hash aria-hidden className="size-4" /> },
  { id: "ask_spector", label: "Ask Spector", icon: <Sparkles aria-hidden className="size-4" /> },
  { id: "draft_with_ai", label: "Draft with AI", icon: <FilePen aria-hidden className="size-4" /> },
  { id: "proofread", label: "Proofread with AI", icon: <SpellCheck aria-hidden className="size-4" /> },
  { id: "fill_blanks", label: "Fill in the blanks with AI", icon: <TextCursorInput aria-hidden className="size-4" /> },
  { id: "translate_document", label: "Translate document", icon: <Languages aria-hidden className="size-4" /> },
  "separator",
  { id: "share", label: "Share", icon: <UserPlus aria-hidden className="size-4" /> },
  { id: "download.docx", label: "Download as Word", icon: <FileDown aria-hidden className="size-4" /> },
  { id: "download.pdf", label: "Download as PDF", icon: <FileDown aria-hidden className="size-4" /> },
  { id: "version_history", label: "Version history", icon: <History aria-hidden className="size-4" /> },
];

export function PhoneMenu({
  editor,
  ui,
  onReturn,
}: {
  editor: Editor | null;
  ui: DocUi;
  /** The menu closed with nothing else taking the keyboard: back to the text. */
  onReturn: () => void;
}) {
  // Held here, so its items are read again each time it opens.
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <Tip label="More">
        <DropdownMenu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label="More"
            className={clsx(
              "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-icon transition-colors hover:bg-surface hover:text-ink data-[state=open]:bg-surface-strong",
              FOCUS_RING,
            )}
          >
            <EllipsisVertical aria-hidden className="size-5" />
          </button>
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        {/* Its items are read as it opens, so each is dimmed as the text is then. */}
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "min-w-56")}
          // What an item opened (find, the review) keeps the keyboard; else it goes back to the text, not to More.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() => {
              const now = document.activeElement;
              if (!now || now === document.body || trigger.current?.contains(now)) onReturn();
            });
          }}
        >
          {ITEMS.filter((item) => item === "separator" || isShown(item.id, ui)).map((item, i) =>
            item === "separator" ? (
              <DropdownMenu.Separator key={`separator-${i}`} className="my-1 h-px bg-line" />
            ) : (
              <DropdownMenu.Item
                key={item.id}
                disabled={!isEnabled(item.id, editor, ui)}
                className={clsx(menuItem, "gap-2 data-[disabled]:opacity-50")}
                onSelect={() => {
                  if (isEnabled(item.id, editor, ui)) runCommand(item.id, editor, ui);
                }}
              >
                {item.icon}
                {item.label}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * Add comment, at the foot of a phone's screen, for the words selected (or the one at the cursor), as Insert > Comment
 * is. Pressing it leaves the text focused, so the selection is still there for the comment.
 */
export function PhoneCommentButton({
  editor,
  ui,
  mode,
  canComment,
}: {
  editor: Editor | null;
  ui: DocUi;
  mode: DocMode;
  canComment: boolean;
}) {
  if (!canComment || mode === "viewing") return null;
  return (
    <button
      type="button"
      aria-label="Add comment"
      onPointerDown={(event) => event.preventDefault()}
      onClick={() => runCommand("comment", editor, ui)}
      className={clsx(
        "fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 inline-flex size-14 items-center justify-center rounded-full bg-cta text-cta-fg shadow-modal transition-colors hover:bg-cta-hover sm:hidden",
        FOCUS_RING,
      )}
    >
      <MessageSquarePlus aria-hidden className="size-6" />
    </button>
  );
}
