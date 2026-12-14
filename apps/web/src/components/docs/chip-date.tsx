"use client";

import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import { Popover } from "radix-ui";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Field, floating, Input } from "../ui";
import { dateLabel } from "./chips";
import { setChipDate } from "./extensions/mention";

/*
 * A date chip's date picker (Task 12): a click on a date chip, or Date… in the @ menu, opens it under the
 * chip, as Google Docs does. Change puts the new date in as one undo step and saves like any edit; Escape
 * or a click away leaves the chip as it was. The browser's own date field is the calendar, so it is
 * keyboard-first and speaks in the person's language.
 */
export function ChipDatePicker({
  editor,
  pos,
  onClose,
}: {
  editor: Editor;
  /** Where the date chip is in the document. */
  pos: number;
  onClose: () => void;
}) {
  const [start] = useState(() => {
    const node = editor.state.doc.nodeAt(pos);
    const dom = editor.view.nodeDOM(pos);
    const r = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
    return {
      date: typeof node?.attrs.date === "string" ? node.attrs.date : "",
      box: r
        ? { left: r.left, top: r.top, width: Math.max(1, r.width), height: Math.max(1, r.height) }
        : { left: 0, top: 0, width: 1, height: 1 },
    };
  });
  const [date, setDate] = useState(start.date);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  return (
    <Popover.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      {createPortal(
        <Popover.Anchor asChild>
          <span aria-hidden className="pointer-events-none fixed" style={start.box} />
        </Popover.Anchor>,
        document.body,
      )}
      <Popover.Portal>
        <Popover.Content
          aria-label="Change date"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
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
