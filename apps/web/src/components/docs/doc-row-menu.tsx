"use client";

import { clsx } from "clsx";
import {
  Copy,
  EllipsisVertical,
  ExternalLink,
  FolderInput,
  PencilLine,
  Star,
  Trash2,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogClose,
  Field,
  floating,
  Input,
  menuItem,
  menuItemDanger,
  menuSeparator,
} from "../ui";

/*
 * A document's menu in the Docs home, as Google Docs' row menu: Rename, Move, Star, Open in new tab, Make
 * a copy and Remove. It opens from ⋮, a right click, Shift+F10 or the context-menu key. Rename and Move
 * open their dialogs once the menu has closed, so the keyboard lands in the dialog, and goes back to
 * the document's row when that closes.
 */

export type RowAction = "rename" | "move" | "star" | "open" | "copy" | "remove";

export function DocRowMenu({
  doc,
  open,
  onOpenChange,
  onChoose,
  onCloseAutoFocus,
  className,
}: {
  /** `readOnly`: only what changes nothing about it is offered. */
  doc: { id: string; title: string; starred: boolean; readOnly: boolean };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** An item was picked; the menu is closing. */
  onChoose: (action: RowAction) => void;
  /** The menu has closed: where the keyboard goes next is the list's to say. */
  onCloseAutoFocus: (event: Event) => void;
  className?: string;
}) {
  return (
    // Not modal, as the CRM's row menus: the page isn't hidden from a screen reader behind a short menu.
    <DropdownMenu.Root modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        {/* The row itself is the tab stop; this is for the pointer, and Shift+F10 for the keyboard. */}
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Actions for ${doc.title}`}
          className={clsx(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-icon transition-colors duration-[var(--dur-fast)] hover:bg-surface-strong hover:text-ink data-[state=open]:bg-surface-strong data-[state=open]:text-ink [&_svg]:size-4",
            className,
          )}
        >
          <EllipsisVertical aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "w-52")}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          {doc.readOnly ? null : (
            <>
              <DropdownMenu.Item className={menuItem} onSelect={() => onChoose("rename")}>
                <PencilLine aria-hidden />
                Rename
              </DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem} onSelect={() => onChoose("move")}>
                <FolderInput aria-hidden />
                Move
              </DropdownMenu.Item>
            </>
          )}
          <DropdownMenu.Item className={menuItem} onSelect={() => onChoose("star")}>
            <Star aria-hidden className={clsx(doc.starred && "fill-current")} />
            {doc.starred ? "Unstar" : "Star"}
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={menuItem} onSelect={() => onChoose("open")}>
            <a href={`/docs/${doc.id}`} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden />
              Open in new tab
            </a>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItem} onSelect={() => onChoose("copy")}>
            <Copy aria-hidden />
            Make a copy
          </DropdownMenu.Item>
          {doc.readOnly ? null : (
            <>
              <DropdownMenu.Separator className={menuSeparator} />
              <DropdownMenu.Item className={menuItemDanger} onSelect={() => onChoose("remove")}>
                <Trash2 aria-hidden />
                Remove
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Rename: the title as it is, selected, so typing replaces it; Enter renames. */
export function RenameDialog({
  doc,
  open,
  onOpenChange,
  onRename,
  onCloseAutoFocus,
}: {
  doc: { id: string; title: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** True once renamed; false keeps the dialog open to try again. */
  onRename: (title: string) => Promise<boolean>;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Rename document"
      width={440}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {doc ? (
        <RenameForm
          key={doc.id}
          title={doc.title}
          onRename={onRename}
          onDone={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

function RenameForm({
  title,
  onRename,
  onDone,
}: {
  title: string;
  onRename: (title: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const formId = useId();
  const [value, setValue] = useState(title);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    field.current?.select();
    return () => {
      alive.current = false;
    };
  }, []);

  return (
    <form
      id={formId}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (value === title) return onDone();
        setBusy(true);
        let done = false;
        try {
          done = await onRename(value);
        } catch {
          done = false;
        }
        if (!alive.current) return;
        setBusy(false);
        if (done) onDone();
      }}
    >
      <Field label="Title" hint="Left empty, it's called Untitled document.">
        {(ids) => (
          <Input
            ref={field}
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={value}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </Field>
      <div className="-mx-5 mt-5 -mb-4 flex items-center justify-end gap-2 rounded-b-lg border-t border-line bg-surface/60 px-5 py-3">
        <DialogClose asChild>
          <Button>Cancel</Button>
        </DialogClose>
        <Button type="submit" variant="primary" loading={busy}>
          Rename
        </Button>
      </div>
    </form>
  );
}
