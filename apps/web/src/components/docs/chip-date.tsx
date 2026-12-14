"use client";

import type { Editor, EditorEvents } from "@tiptap/core";
import { clsx } from "clsx";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Button, Field, floating, Input } from "../ui";
import { dateLabel } from "./chips";
import { setChipDate } from "./extensions/mention";

/*
 * A date chip's date picker (Task 12): a click on a date chip, or Date… in the @ menu, opens it under the
 * chip, as Google Docs does. Change puts the new date in as one undo step and saves like any edit; Escape
 * or a click away leaves the chip as it was. The browser's own date field is the calendar, so it is
 * keyboard-first and speaks in the person's language.
 *
 * It holds the chip's place in the document, so it closes when the text changes under it or stops being
 * editable (stale, or lost): Change only ever changes the chip it opened on. It follows the chip as the desk
 * scrolls, and hides while the chip is scrolled out of the desk.
 */
export function ChipDatePicker({
  editor,
  pos,
  editable,
  onClose,
}: {
  editor: Editor;
  /** Where the date chip is in the document. */
  pos: number;
  /** Whether the text can be edited now: the picker closes when it can't. */
  editable: boolean;
  onClose: () => void;
}) {
  const [start] = useState(() => {
    const node = editor.state.doc.nodeAt(pos);
    const dom = editor.view.nodeDOM(pos);
    const chip = dom instanceof HTMLElement ? dom : null;
    return {
      date: typeof node?.attrs.date === "string" ? node.attrs.date : "",
      // The chip, measured as it is now each time the picker places itself; its scrollers move the picker.
      anchor: {
        current: {
          getBoundingClientRect: () => chip?.getBoundingClientRect() ?? new DOMRect(),
          contextElement: chip ?? undefined,
        },
      },
      desk: chip?.closest<HTMLElement>("[data-doc-desk]") ?? null,
    };
  });
  const [date, setDate] = useState(start.date);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editable) {
      onClose();
      return;
    }
    const changed = ({ transaction }: EditorEvents["transaction"]) => {
      if (transaction.docChanged) onClose();
    };
    editor.on("transaction", changed);
    return () => {
      editor.off("transaction", changed);
    };
  }, [editor, editable, onClose]);

  return (
    <Popover.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Popover.Anchor virtualRef={start.anchor} />
      <Popover.Portal>
        <Popover.Content
          aria-label="Change date"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          // Kept within the desk, and hidden while the chip is scrolled out of it.
          collisionBoundary={start.desk}
          hideWhenDetached
          className={clsx(floating, "w-64 p-3")}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            // Back to the text, the caret beside the chip, without scrolling the page.
            event.preventDefault();
            requestAnimationFrame(() => {
              if (!editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false });
            });
          }}
        >
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!dateLabel(date) || !setChipDate(editor, pos, date)) {
                setError("Enter a date.");
                input.current?.focus();
                return;
              }
              onClose();
            }}
          >
            <Field label="Date" error={error}>
              {(ids) => (
                <Input
                  ref={input}
                  id={ids.id}
                  type="date"
                  inputSize="sm"
                  aria-describedby={ids.describedBy}
                  aria-invalid={ids.invalid || undefined}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setError(null);
                  }}
                />
              )}
            </Field>
            <div className="flex items-center justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="primary">
                Change
              </Button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
