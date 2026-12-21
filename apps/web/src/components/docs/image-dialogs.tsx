"use client";

import { altTextOf, heightFor, inchesOf, MAX_ALT_TEXT, pixelsOf } from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { Button, Dialog, Field, Input, Textarea } from "../ui";
import { naturalSizeOf, selectedImage, type ImageAttrs } from "./extensions/image";

/*
 * Format > Image's dialogs, for the selected image (Task 19). Alt text (⌘⌥Y) is what a screen reader says for
 * it. Size sets its width in inches from the keyboard, its height following, as a drag of a corner does; Original
 * size puts back its own size, no wider than the text.
 */

const ALT_FORM = "image-alt-form";
const SIZE_FORM = "image-size-form";

interface ImageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: Editor | null;
  onCloseAutoFocus: (event: Event) => void;
}

export function ImageAltDialog({ open, onOpenChange, editor, onCloseAutoFocus }: ImageDialogProps) {
  const image = editor && open ? selectedImage(editor.state) : null;
  return (
    <Dialog
      open={open && image !== null}
      onOpenChange={onOpenChange}
      title="Alt text"
      description="What a screen reader says for this image. Describe what it shows."
      width={440}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={ALT_FORM}>
            OK
          </Button>
        </>
      }
    >
      {image ? (
        <AltForm
          alt={String(image.node.attrs.alt ?? "")}
          onSave={(alt) => {
            editor?.chain().setImageAlt(alt).run();
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function AltForm({ alt, onSave }: { alt: string; onSave: (alt: string) => void }) {
  const [text, setText] = useState(alt);
  return (
    <form
      id={ALT_FORM}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(altTextOf(text));
      }}
    >
      <Field label="Description">
        {({ id, describedBy }) => (
          <Textarea
            id={id}
            rows={3}
            maxLength={MAX_ALT_TEXT}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter saves, as one line; Shift+Enter is no use in alt text either.
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            aria-describedby={describedBy}
          />
        )}
      </Field>
    </form>
  );
}

export function ImageSizeDialog({ open, onOpenChange, editor, onCloseAutoFocus }: ImageDialogProps) {
  const image = editor && open ? selectedImage(editor.state) : null;
  const attrs = image?.node.attrs as ImageAttrs | undefined;
  const shape =
    editor && image
      ? (naturalSizeOf(editor.view, image.pos) ??
        (attrs?.width && attrs.height ? { width: attrs.width, height: attrs.height } : null))
      : null;
  const shown = image
    ? ((editor?.view.nodeDOM(image.pos) as HTMLElement | null)?.offsetWidth ?? attrs?.width ?? 0)
    : 0;
  return (
    <Dialog
      open={open && image !== null}
      onOpenChange={onOpenChange}
      title="Size"
      description="The image keeps its shape, and is never wider than the text."
      width={400}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button
            variant="secondary"
            className="mr-auto"
            onClick={() => {
              editor?.chain().setImageWidth("original").run();
              onOpenChange(false);
            }}
          >
            Original size
          </Button>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={SIZE_FORM}>
            OK
          </Button>
        </>
      }
    >
      {image && shape ? (
        <SizeForm
          width={shown || shape.width}
          shape={shape}
          onSave={(width) => {
            editor?.chain().setImageWidth(width).run();
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function SizeForm({
  width,
  shape,
  onSave,
}: {
  width: number;
  shape: { width: number; height: number };
  onSave: (width: number) => void;
}) {
  const [inches, setInches] = useState(String(inchesOf(width)));
  const [error, setError] = useState<string | null>(null);
  const px = pixelsOf(inches);
  const tall = px ? inchesOf(heightFor(px, shape)) : null;
  return (
    <form
      id={SIZE_FORM}
      className="flex items-start gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (px === null) {
          setError("Enter a width in inches, like 3.5.");
          return;
        }
        onSave(px);
      }}
    >
      <Field label="Width (inches)" error={error} className="flex-1">
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={inches}
            onChange={(e) => {
              setInches(e.target.value);
              setError(null);
            }}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
      <div className="flex flex-1 flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">Height (inches)</span>
        <output className="flex h-9 items-center text-sm text-ink-2 tabular-nums" aria-live="polite">
          {tall === null ? "—" : tall}
        </output>
      </div>
    </form>
  );
}
