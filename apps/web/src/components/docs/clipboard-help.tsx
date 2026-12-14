"use client";

import { keysFor } from "@spector/core/docs";
import { useState } from "react";
import { Button, Dialog, DialogClose } from "../ui";
import type { ClipboardCommand } from "./commands";
import { usePlatform } from "./platform";

/*
 * The browser wouldn't let Edit's item use the clipboard (it asks first, or never allows it): as Google
 * Docs does, a small dialog says which keys do it instead, ⌘V on a Mac and Ctrl+V elsewhere.
 */

const WHAT: Record<ClipboardCommand, string> = {
  cut: "cut",
  copy: "copy",
  paste: "paste",
  paste_plain: "paste without formatting",
};

export function ClipboardHelp({
  command,
  onClose,
  onCloseAutoFocus,
}: {
  /** The item the browser refused, or null when the dialog is shut. */
  command: ClipboardCommand | null;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const platform = usePlatform();
  // What it said stays while it closes.
  const [shown, setShown] = useState(command);
  if (command && command !== shown) setShown(command);
  const keys = shown ? keysFor(shown, platform) : null;
  return (
    <Dialog
      open={command !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={shown && keys ? `Use ${keys} to ${WHAT[shown]}` : ""}
      description="Your browser doesn't let the Edit menu use the clipboard here, but the keys still work."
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
