"use client";

import type { ShortcutId } from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { useCallback, useImperativeHandle, useState, type Ref } from "react";
import { ClauseDialog, SaveClauseDialog } from "./clause-dialogs";
import { ClipboardHelp, type ClipboardRefusal } from "./clipboard-help";
import type { DocUi } from "./commands";
import type { DocFiling } from "./filing";
import { FileUnderDialog } from "./file-under-dialog";
import { ImageAltDialog, ImageSizeDialog } from "./image-dialogs";
import { MenuSearch } from "./menu-search";
import { OpenDialog } from "./open-dialog";
import { ShortcutList } from "./shortcut-list";
import { TablePicker } from "./table-picker";
import { MergeFieldDialog, SaveTemplateDialog, type TemplateDraft } from "./template-dialogs";
import { useWordUpload } from "./word-upload";

/*
 * The dialogs File, Insert, Format and Help open from inside a document (New document and Move, which are
 * the file-under dialog; Open; Insert > Table's grid picker; Insert > Merge field, Clause and Save as clause; File > Save
 * as template;
 * Format > Image's Alt text and Size; Keyboard shortcuts; Search the menus)
 * and the Edit menu's clipboard help. Each keeps its own open state here; the editor's `ui` opens them through the handle.
 * Closing one gives the keyboard back to the text.
 */

export type DocDialog =
  | "new"
  | "move"
  | "open"
  | "table"
  | "shortcuts"
  | "menuSearch"
  | "imageAlt"
  | "imageSize"
  | "mergeField"
  | "clause"
  | "saveClause"
  | "saveTemplate";

export interface DocDialogsHandle {
  open: (dialog: DocDialog) => void;
  /** The browser refused the clipboard: which keys to use instead. */
  clipboardRefused: (refusal: ClipboardRefusal) => void;
}

export function DocDialogs({
  ref,
  docId,
  title,
  filing,
  onCreate,
  onMove,
  approvedAtOnce,
  onSaveTemplate,
  editor,
  ui,
  onRun,
  onReturn,
}: {
  ref: Ref<DocDialogsHandle>;
  docId: string;
  /** The document's title, for Move's description. */
  title: string;
  /** Where it's filed: where New document and Move start. */
  filing: DocFiling;
  /** File > New document and Move: true once done, so the dialog closes. */
  onCreate: (to: DocFiling) => Promise<boolean>;
  onMove: (to: DocFiling) => Promise<boolean>;
  /** File > Save as template: an admin's is approved as it's saved. */
  approvedAtOnce: boolean;
  /** Saves it: null once saved, else why not. */
  onSaveTemplate: (draft: TemplateDraft) => Promise<string | null>;
  editor: Editor | null;
  ui: DocUi;
  /** A command picked in menu search, run once the search has closed. */
  onRun: (id: ShortcutId) => void;
  /** A dialog closed: back to the text. */
  onReturn: (event: Event) => void;
}) {
  const [opened, setOpened] = useState<Record<DocDialog, boolean>>({
    new: false,
    move: false,
    open: false,
    table: false,
    shortcuts: false,
    menuSearch: false,
    imageAlt: false,
    imageSize: false,
    mergeField: false,
    clause: false,
    saveClause: false,
    saveTemplate: false,
  });
  const [clipboardHelp, setClipboardHelp] = useState<ClipboardRefusal | null>(null);
  const setOpen = useCallback(
    (dialog: DocDialog) => (open: boolean) => setOpened((s) => ({ ...s, [dialog]: open })),
    [],
  );
  useImperativeHandle(
    ref,
    () => ({
      open: (dialog) => setOpened((s) => ({ ...s, [dialog]: true })),
      clipboardRefused: (refusal) => setClipboardHelp(refusal),
    }),
    [],
  );

  // Menu search closed: back to the text, unless the command it ran took the keyboard (a dialog).
  const returnIfFree = useCallback(
    (event: Event) => {
      event.preventDefault();
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) editor?.commands.focus();
      });
    },
    [editor],
  );

  // Where File > New document and Move start: where this one is filed.
  const filedHere = {
    clientId: filing.client.id,
    clientName: filing.client.name,
    matterId: filing.matter?.id ?? null,
  };
  // File > Open > Upload: a Word file as a new document, filed here to start with.
  const upload = useWordUpload({ defaultFiling: filedHere, onCloseAutoFocus: onReturn });

  return (
    <>
      <FileUnderDialog
        open={opened.new}
        onOpenChange={setOpen("new")}
        title="New document"
        remember
        defaultFiling={filedHere}
        onPick={onCreate}
        onCloseAutoFocus={onReturn}
      />
      <FileUnderDialog
        open={opened.move}
        onOpenChange={setOpen("move")}
        title="Move document"
        description={`Pick where "${title}" is filed.`}
        confirmLabel="Move"
        defaultFiling={filedHere}
        onPick={onMove}
        onCloseAutoFocus={onReturn}
      />
      <OpenDialog
        open={opened.open}
        onOpenChange={setOpen("open")}
        onCloseAutoFocus={onReturn}
        onUpload={() => {
          setOpened((s) => ({ ...s, open: false }));
          upload.choose();
        }}
      />
      {upload.dialog}
      <TablePicker
        open={opened.table}
        onOpenChange={setOpen("table")}
        onPick={({ cols, rows }) => {
          setOpened((s) => ({ ...s, table: false }));
          if (editor?.isEditable)
            editor.chain().insertTable({ rows, cols, withHeaderRow: false }).run();
        }}
        onCloseAutoFocus={onReturn}
      />
      <ImageAltDialog
        open={opened.imageAlt}
        onOpenChange={setOpen("imageAlt")}
        editor={editor}
        onCloseAutoFocus={onReturn}
      />
      <ImageSizeDialog
        open={opened.imageSize}
        onOpenChange={setOpen("imageSize")}
        editor={editor}
        onCloseAutoFocus={onReturn}
      />
      <MergeFieldDialog
        open={opened.mergeField}
        onOpenChange={setOpen("mergeField")}
        editor={editor}
        onCloseAutoFocus={onReturn}
      />
      <ClauseDialog
        open={opened.clause}
        onOpenChange={setOpen("clause")}
        docId={docId}
        editor={editor}
        onCloseAutoFocus={onReturn}
      />
      <SaveClauseDialog
        open={opened.saveClause}
        onOpenChange={setOpen("saveClause")}
        editor={editor}
        filing={filing}
        onCloseAutoFocus={onReturn}
      />
      <SaveTemplateDialog
        open={opened.saveTemplate}
        onOpenChange={setOpen("saveTemplate")}
        title={title}
        approvedAtOnce={approvedAtOnce}
        onSave={onSaveTemplate}
        onCloseAutoFocus={onReturn}
      />
      <ShortcutList
        open={opened.shortcuts}
        onOpenChange={setOpen("shortcuts")}
        onCloseAutoFocus={onReturn}
        ui={ui}
      />
      <MenuSearch
        open={opened.menuSearch}
        onOpenChange={setOpen("menuSearch")}
        editor={editor}
        ui={ui}
        onRun={(id) => {
          setOpened((s) => ({ ...s, menuSearch: false }));
          onRun(id);
        }}
        onCloseAutoFocus={returnIfFree}
      />
      <ClipboardHelp
        refusal={clipboardHelp}
        onClose={() => setClipboardHelp(null)}
        onCloseAutoFocus={onReturn}
      />
    </>
  );
}
