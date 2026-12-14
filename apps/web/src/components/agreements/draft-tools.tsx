"use client";

import {
  FIELD_INFO,
  FIELD_KINDS,
  RECIPIENT_COLORS,
  VARIABLES,
  fieldsIn,
  newFieldAttrs,
  type FieldKind,
  type PMDoc,
} from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { clsx } from "clsx";
import {
  AtSign,
  Bold,
  Braces,
  CalendarDays,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Signature,
  SquareCheck,
  SquareChevronDown,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
  Undo2,
  User,
} from "lucide-react";
import { useState } from "react";
import { Button, Callout, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger, Select, Switch, Tip } from "../ui";
import { ClausePicker, SaveAsClause } from "./clause-tools";
import { DropdownChoices } from "./dropdown-choices";
import { FIELD_DRAG_TYPE, roleName, type Party } from "./parties";

/*
 * The tools around a draft's text: the toolbar over the page (styles, lists, undo, variables) and the Fields panel
 * beside it, PandaDoc's Fillable fields: pick who fills it, then click a field to put it at the caret or drag it
 * onto the text. A selected field's settings (who fills it, required, its label, a dropdown's choices) are edited
 * there too.
 */

export const FIELD_ICON: Record<FieldKind, typeof Signature> = {
  signature: Signature,
  initials: Type,
  date: CalendarDays,
  name: User,
  email: AtSign,
  text: TextCursorInput,
  checkbox: SquareCheck,
  dropdown: SquareChevronDown,
};

const newFieldId = (kind: string, role: string) => `${kind}-${role}-${Math.random().toString(36).slice(2, 8)}`;

export function insertFieldAt(editor: Editor, kind: FieldKind, role: string) {
  editor
    .chain()
    .focus()
    .insertContent({ type: "agreementField", attrs: newFieldAttrs(kind, role, newFieldId(kind, role)) })
    .run();
}

/** The field the caret has selected, with where it is, or null. */
function selectedField(editor: Editor | null) {
  const sel = editor?.state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== "agreementField") return null;
  return {
    pos: sel.from,
    attrs: sel.node.attrs as { id: string | null; kind: FieldKind; role: string; required: boolean; label: string | null; choices: string[] | null },
  };
}

export function FieldsPanel({ editor, parties, doc }: { editor: Editor | null; parties: Party[]; doc: PMDoc }) {
  const [role, setRole] = useState(parties[0]?.role ?? "client");
  const party = parties.find((p) => p.role === role) ?? parties[0]!;
  const selected = useEditorState({ editor, selector: ({ editor: e }) => selectedField(e) });
  const fields = fieldsIn(doc);

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Who fills it" className="flex flex-col gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Who fills it</h2>
        <div role="radiogroup" aria-label="Who fills it" className="flex flex-wrap gap-1.5">
          {parties.map((p) => {
            const c = p.color === null ? null : RECIPIENT_COLORS[p.color % RECIPIENT_COLORS.length]!;
            const on = p.role === party.role;
            return (
              <button
                key={p.role}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setRole(p.role)}
                className={clsx(
                  "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-xs",
                  on ? "border-ink text-ink" : "border-line text-ink-2 hover:border-line-strong",
                )}
              >
                <span aria-hidden className="size-2.5 rounded-full border" style={c ? { background: c.edge, borderColor: c.edge } : { borderStyle: "dashed" }} />
                {p.label}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="Fields to place" className="flex flex-col gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">Fields</h2>
        <p className="text-xs text-muted">Click to put one at the caret, or drag it onto the text.</p>
        <ul className="grid grid-cols-2 gap-1.5">
          {FIELD_KINDS.map((kind) => {
            const Icon = FIELD_ICON[kind];
            return (
              <li key={kind}>
                <button
                  type="button"
                  draggable
                  disabled={!editor}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(FIELD_DRAG_TYPE, JSON.stringify({ kind, role: party.role }));
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => editor && insertFieldAt(editor, kind, party.role)}
                  title={FIELD_INFO[kind].hint}
                  className="flex h-9 w-full cursor-grab items-center gap-2 rounded-md border border-line bg-paper px-2.5 text-left text-sm text-ink hover:border-line-strong hover:bg-surface disabled:opacity-50"
                >
                  <Icon aria-hidden className="size-4 text-muted" />
                  {FIELD_INFO[kind].label}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {selected && editor ? <SelectedField editor={editor} field={selected} parties={parties} /> : null}

      <section aria-label="Fields by recipient" className="flex flex-col gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">In this agreement</h2>
        {parties.map((p) => {
          const mine = fields.filter((f) => f.role === p.role);
          const signs = mine.some((f) => f.kind === "signature");
          return (
            <p key={p.role} className="flex items-center justify-between text-sm">
              <span className="text-ink-2">{p.label}</span>
              <span className={clsx("text-xs", mine.length > 0 && !signs ? "text-warn" : "text-muted")}>
                {mine.length} {mine.length === 1 ? "field" : "fields"}
                {mine.length > 0 && !signs ? " · no signature" : ""}
              </span>
            </p>
          );
        })}
      </section>
    </div>
  );
}

function SelectedField({
  editor,
  field,
  parties,
}: {
  editor: Editor;
  field: NonNullable<ReturnType<typeof selectedField>>;
  parties: Party[];
}) {
  const set = (attrs: Partial<typeof field.attrs>) =>
    editor.chain().command(({ tr }) => {
      tr.setNodeMarkup(field.pos, undefined, { ...field.attrs, ...attrs });
      tr.setSelection(NodeSelection.create(tr.doc, field.pos));
      return true;
    }).run();
  const roles = parties.some((p) => p.role === field.attrs.role) ? parties : [...parties, { role: field.attrs.role, label: roleName(field.attrs.role), color: null }];
  return (
    <section aria-label="Selected field" className="flex flex-col gap-3 rounded-md border border-cta-line bg-cta-soft/40 p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-ink">{FIELD_INFO[field.attrs.kind].label} field</h2>
        <IconButton label="Delete this field" variant="ghost" size="sm" onClick={() => editor.chain().focus().deleteSelection().run()}>
          <Trash2 aria-hidden />
        </IconButton>
      </div>
      <Field label="Filled by">
        {({ id }) => (
          <Select id={id} value={field.attrs.role} onValueChange={(role) => set({ role })} options={roles.map((p) => ({ value: p.role, label: p.label }))} />
        )}
      </Field>
      <Field label="Label" hint="Shown in the box and to the signer.">
        {({ id, describedBy }) => (
          <Input
            key={`${field.pos}:${field.attrs.label ?? ""}`}
            id={id}
            aria-describedby={describedBy}
            defaultValue={field.attrs.label ?? ""}
            placeholder={FIELD_INFO[field.attrs.kind].label}
            maxLength={80}
            onBlur={(e) => {
              const label = e.target.value.trim() || null;
              if (label !== field.attrs.label) set({ label });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        )}
      </Field>
      {field.attrs.kind === "dropdown" ? (
        <DropdownChoices key={field.attrs.id ?? field.pos} choices={field.attrs.choices} onChange={(choices) => set({ choices })} />
      ) : null}
      <label className="flex items-center justify-between text-sm text-ink-2">
        Required to finish
        <Switch checked={field.attrs.required} onCheckedChange={(required) => set({ required })} aria-label="Required to finish" />
      </label>
    </section>
  );
}

const STYLES = [
  { value: "p", label: "Text" },
  { value: "h1", label: "Title" },
  { value: "h2", label: "Heading" },
  { value: "h3", label: "Subheading" },
] as const;
type Style = (typeof STYLES)[number]["value"];

/** The text's tools; `library` adds the clause library (insert one, save the selection as one), left off in a clause's own editor. */
export function DraftToolbar({ editor, library = true }: { editor: Editor | null; library?: boolean }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            style: (e.isActive("heading", { level: 1 }) ? "h1" : e.isActive("heading", { level: 2 }) ? "h2" : e.isActive("heading", { level: 3 }) ? "h3" : "p") as Style,
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            underline: e.isActive("underline"),
            bullets: e.isActive("bulletList"),
            numbers: e.isActive("orderedList"),
            undo: e.can().undo(),
            redo: e.can().redo(),
            selection: !e.state.selection.empty,
          }
        : null,
  });
  const off = !editor || !state;
  const setStyle = (s: Style) => {
    if (!editor) return;
    const c = editor.chain().focus();
    if (s === "p") c.setParagraph().run();
    else c.setHeading({ level: Number(s.slice(1)) as 1 | 2 | 3 }).run();
  };
  const groups = [...new Set(VARIABLES.map((v) => v.group))];
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-1">
      <div className="w-32 shrink-0">
        <Select
          aria-label="Text style"
          value={state?.style ?? "p"}
          onValueChange={(v) => setStyle(v as Style)}
          options={STYLES.map((s) => ({ value: s.value, label: s.label }))}
          disabled={off}
        />
      </div>
      <Sep />
      <Toggle label="Bold" keys="⌘B" on={state?.bold} disabled={off} onClick={() => editor?.chain().focus().toggleBold().run()}>
        <Bold aria-hidden />
      </Toggle>
      <Toggle label="Italic" keys="⌘I" on={state?.italic} disabled={off} onClick={() => editor?.chain().focus().toggleItalic().run()}>
        <Italic aria-hidden />
      </Toggle>
      <Toggle label="Underline" keys="⌘U" on={state?.underline} disabled={off} onClick={() => editor?.chain().focus().toggleUnderline().run()}>
        <Underline aria-hidden />
      </Toggle>
      <Sep />
      <Toggle label="Bulleted list" on={state?.bullets} disabled={off} onClick={() => editor?.chain().focus().toggleBulletList().run()}>
        <List aria-hidden />
      </Toggle>
      <Toggle label="Numbered list" on={state?.numbers} disabled={off} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>
        <ListOrdered aria-hidden />
      </Toggle>
      <Sep />
      <Toggle label="Undo" keys="⌘Z" disabled={off || !state?.undo} onClick={() => editor?.chain().focus().undo().run()}>
        <Undo2 aria-hidden />
      </Toggle>
      <Toggle label="Redo" keys="⇧⌘Z" disabled={off || !state?.redo} onClick={() => editor?.chain().focus().redo().run()}>
        <Redo2 aria-hidden />
      </Toggle>
      <Sep />
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="sm" disabled={off}>
            <Braces aria-hidden />
            Variable
          </Button>
        </MenuTrigger>
        <MenuContent align="start" className="max-h-[60vh] w-64 overflow-y-auto">
          {groups.map((g) => (
            <div key={g}>
              <MenuLabel>{g}</MenuLabel>
              {VARIABLES.filter((v) => v.group === g).map((v) => (
                <MenuItem
                  key={v.key}
                  onSelect={() => editor?.chain().focus().insertContent({ type: "agreementVariable", attrs: { key: v.key } }).run()}
                >
                  <span className="flex-1">{v.label}</span>
                  <span className="font-mono text-[11px] text-faint">{v.key}</span>
                </MenuItem>
              ))}
            </div>
          ))}
        </MenuContent>
      </Menu>
      {library ? (
        <>
          <ClausePicker editor={editor} disabled={off} />
          {/* Kept mounted with no selection: its dialog lives here, and focus moving into it mustn't close it. */}
          <SaveAsClause editor={editor} disabled={off || !state?.selection} />
        </>
      ) : null}
    </div>
  );
}

function Sep() {
  return <span aria-hidden className="mx-1 h-5 w-px bg-line" />;
}

function Toggle({
  label,
  keys,
  on,
  disabled,
  onClick,
  children,
}: {
  label: string;
  keys?: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tip label={keys ? `${label} (${keys})` : label}>
      <IconButton
        label={label}
        variant="ghost"
        size="sm"
        aria-pressed={on === undefined ? undefined : on}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={clsx(on && "bg-cta-soft text-cta")}
      >
        {children}
      </IconButton>
    </Tip>
  );
}

export function NoFieldsCallout() {
  return <Callout tone="info">Place a signature field for each signer before sending.</Callout>;
}
