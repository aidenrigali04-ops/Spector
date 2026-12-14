"use client";

import { keysFor, type ShortcutId } from "@spector/core/docs";
import { useState } from "react";
import { Button, Dialog, DialogClose } from "../ui";
import type { ClipboardCommand } from "./commands";
import { usePlatform } from "./platform";

/*
 * The browser wouldn't let Edit's item use the clipboard (it asks first, or never allows it): as
 * Google Docs does, a small dialog says which keys do it instead, ⌘V on a Mac and Ctrl+V elsewhere.
 * When it was ⌘⇧V itself (a browser that doesn't paste on those keys, so the page reads the
 * clipboard), the keys that still work are ⌘V and then Clear formatting.
 */

const WHAT: Record<ClipboardCommand, string> = {
  cut: "cut",
  copy: "copy",
  paste: "paste",
  paste_plain: "paste without formatting",
};

/** What the browser refused: an Edit item, or ⌘⇧V pressed in the text. */
export interface ClipboardRefusal {
  command: ClipboardCommand;
  from: "menu" | "keys";
}

export function ClipboardHelp({
  refusal,
  onClose,
  onCloseAutoFocus,
}: {
  /** What the browser refused, or null when the dialog is shut. */
  refusal: ClipboardRefusal | null;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const platform = usePlatform();
  // What it said stays while it closes.
  const [shown, setShown] = useState(refusal);
  if (refusal && refusal !== shown) setShown(refusal);
  const keys = (id: ShortcutId) => keysFor(id, platform) ?? "";
  const [title, description] = !shown
    ? ["", ""]
    : shown.from === "keys"
      ? [
          `Use ${keys("paste")} to paste`,
          `Your browser doesn't let the page read the clipboard for ${keys("paste_plain")} here. Paste with ${keys("paste")}, then Format > Clear formatting (${keys("clear_formatting")}) takes the formatting off.`,
        ]
      : [
          `Use ${keys(shown.command)} to ${WHAT[shown.command]}`,
          "Your browser doesn't let the Edit menu use the clipboard here, but the keys still work.",
        ];
  return (
    <Dialog
      open={refusal !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      description={description}
      width={400}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <DialogClose asChild>
          <Button variant="primary">OK</Button>
        </DialogClose>
      }
    />
  );
}
