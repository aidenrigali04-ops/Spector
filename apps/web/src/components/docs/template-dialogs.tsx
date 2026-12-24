"use client";

import {
  MERGE_FIELDS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_DESCRIPTION_MAX,
  TEMPLATE_NAME_MAX,
  isTemplateCategory,
  type TemplateCategory,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "../ui";

/*
 * Slice 6's dialogs inside a document. Insert > Merge field puts a field at the caret: the client, the matter, the
 * firm or the lawyer fill it in when a document is made from this one as a template; the rest are for the writer.
 * File > Save as template saves the document, as last saved, as one of the firm's templates, waiting for an
 * admin's approval unless an admin saves it.
 */

const FIELD_FORM = "merge-field-form";
const TEMPLATE_FORM = "save-template-form";

export function MergeFieldDialog({
  open,
  onOpenChange,
  editor,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: Editor | null;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [key, setKey] = useState(MERGE_FIELDS[0]!.key);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Merge field"
      description="Filled in from the client and matter when a document is made from this one as a template."
      width={440}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={FIELD_FORM}>
            Insert
          </Button>
        </>
      }
    >
      <form
        id={FIELD_FORM}
        onSubmit={(e) => {
          e.preventDefault();
          onOpenChange(false);
          if (editor?.isEditable) editor.chain().insertMergeField(key).run();
        }}
      >
        <Field
          label="Field"
          hint={
            MERGE_FIELDS.find((f) => f.key === key)?.fromRecord
              ? "Filled in from the record."
              : "Left for the writer to fill in."
          }
        >
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={key}
              onValueChange={setKey}
              autoFocus
              options={MERGE_FIELDS.map((f) => ({ value: f.key, label: f.label, hint: f.group }))}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

export interface TemplateDraft {
  name: string;
  category: TemplateCategory;
  description: string;
}

export function SaveTemplateDialog({
  open,
  onOpenChange,
  title,
  approvedAtOnce,
  onSave,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The document's title: the template's name to start with. */
  title: string;
  /** An admin's template is approved as it's saved; anyone else's waits for one. */
  approvedAtOnce: boolean;
  /** Saves it: null once saved, else why not, said in the dialog. */
  onSave: (draft: TemplateDraft) => Promise<string | null>;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Save as template"
      description={
        approvedAtOnce
          ? "Everyone in the firm can start a document from it right away."
          : "An admin approves it before anyone else in the firm can use it."
      }
      width={480}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={TEMPLATE_FORM}>
            Save template
          </Button>
        </>
      }
    >
      {open ? <TemplateForm title={title} onSave={onSave} onSaved={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function TemplateForm({
  title,
  onSave,
  onSaved,
}: {
  title: string;
  onSave: (draft: TemplateDraft) => Promise<string | null>;
  onSaved: () => void;
}) {
  const [name, setName] = useState(title.slice(0, TEMPLATE_NAME_MAX));
  const [category, setCategory] = useState<TemplateCategory>("other");
  const [description, setDescription] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      id={TEMPLATE_FORM}
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!name.trim()) {
          setProblem("Give the template a name.");
          return;
        }
        setBusy(true);
        const why = await onSave({ name: name.trim(), category, description: description.trim() });
        setBusy(false);
        if (why) setProblem(why);
        else onSaved();
      }}
    >
      <Field label="Name" error={problem}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            maxLength={TEMPLATE_NAME_MAX}
            value={name}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setProblem(null);
            }}
          />
        )}
      </Field>
      <Field label="Category">
        {({ id, describedBy }) => (
          <Select
            id={id}
            aria-describedby={describedBy}
            value={category}
            onValueChange={(v) => isTemplateCategory(v) && setCategory(v)}
            options={TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] }))}
          />
        )}
      </Field>
      <Field label="Description" hint="Optional. Shown under its name in the gallery.">
        {({ id, describedBy }) => (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            rows={2}
            maxLength={TEMPLATE_DESCRIPTION_MAX}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        )}
      </Field>
    </form>
  );
}
