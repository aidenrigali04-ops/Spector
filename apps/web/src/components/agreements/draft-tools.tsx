"use client";

import {
  FEE_TABLE,
  FIELD_INFO,
  FIELD_KINDS,
  RECIPIENT_COLORS,
  VARIABLES,
  fieldPlaces,
  fieldsIn,
  isOwnParty,
  newFieldAttrs,
  signingEnd,
  type FieldKind,
  type PMDoc,
  type VariableValues,
} from "@spector/core/agreements";
import { REWRITE_STYLES, shortcut, type RewriteStyle } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { clsx } from "clsx";
import {
  AtSign,
  Bold,
  Braces,
  CalendarDays,
  Italic,
  Library,
  List,
  ListOrdered,
  Redo2,
  Signature,
  Sparkles,
  SquareCheck,
  SquareChevronDown,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
  ReceiptText,
  Undo2,
  User,
} from "lucide-react";
import { useRef, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { Button, Callout, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Select, Switch, Tip } from "../ui";
import { FILL_IT_IN, IMPROVE_IT, PROOFREAD_IT } from "./card-words";
import { SaveAsClause } from "./clause-tools";
import { dragGhost } from "./drag-ghost";
import { DropdownChoices } from "./dropdown-choices";
import { FIELD_DRAG_TYPE, roleName, type Party } from "./parties";
import { FeeTableDialog } from "./fee-table-dialog";
import { docOf, newSpot, posOf, putIn, untouched } from "./rearrange";

/*
 * The tools around a draft's text: the toolbar over the page (styles, lists, undo, variables) and the Fields panel
 * beside it, PandaDoc's Fillable fields: pick who fills it, then click a field to put it at the caret or drag it
 * onto the text. A selected field's settings (who fills it, required, its label, a dropdown's choices) are edited
 * there too, and every field already on the page is listed under whoever fills it, one click from where it sits.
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

/** `name`: who it's for, as the text calls them over their signature. */
export function insertFieldAt(editor: Editor, kind: FieldKind, role: string, name?: string) {
  const field = { type: "agreementField", attrs: newFieldAttrs(kind, role, newFieldId(kind, role)) };
  const { selection, doc } = editor.state;
  const onItsLine = (at: number, over?: string) => {
    const line = { type: "paragraph", content: [field] };
    const label = over ? [{ type: "paragraph", content: [{ type: "text", text: over, marks: [{ type: "bold" }] }] }] : [];
    const to = at + (over ? over.length + 2 : 0) + 1;
    chainApart(editor).insertContentAt(at, [...label, line]).setNodeSelection(to).run();
    showField(editor, to);
  };
  // The caret is nowhere yet: on a line of its own, not in its title. Who signs goes under the signatures there are;
  // anything else, after the agreement's words.
  if (untouched(editor.state)) {
    if (!SIGNS_WITH.includes(kind)) return onItsLine(posOf(doc, newSpot(editor)));
    const text = docOf(editor);
    // Someone who signs as themselves has their name over it: under the firm's signature it would read as the firm's.
    const first = isOwnParty(role) && !fieldsIn(text).some((f) => f.role === role);
    return onItsLine(posOf(doc, signingEnd(text)), first ? name : undefined);
  }
  // The one just placed is still selected: the next goes under it, never in its place.
  if (selection instanceof NodeSelection && selection.node.isInline && selection.$from.parent.childCount === 1) return onItsLine(selection.$from.after());
  if (selection instanceof NodeSelection && selection.node.type.name === FEE_TABLE) return onItsLine(selection.to);
  insertAtCaret(editor, field);
}

/** What goes with a signature, one under the other. */
const SIGNS_WITH: FieldKind[] = ["signature", "name", "date", "email"];

/** A change of its own to undo, however soon after the last one. */
const chainApart = (editor: Editor) =>
  editor.chain().command(({ tr }) => {
    closeHistory(tr);
    return true;
  });

/** Puts a field or a variable at the caret; after a field, a variable or a fee table that's selected, not in its place. */
function insertAtCaret(editor: Editor, node: { type: string; attrs: Record<string, unknown> }) {
  const { selection } = editor.state;
  const chain = chainApart(editor).focus();
  if (selection instanceof NodeSelection && selection.node.type.name === FEE_TABLE) {
    chain.insertContentAt(selection.to, { type: "paragraph", content: [node] }).run();
    return;
  }
  if (selection instanceof NodeSelection && selection.node.isInline) chain.setTextSelection(selection.to);
  chain.insertContent(node).run();
}

/** Brings a field into view in the page's own scroller, with the keyboard on it. */
function showField(editor: Editor, pos: number) {
  const el = editor.view.nodeDOM(pos);
  scrollWithin(el instanceof HTMLElement ? el : null, { block: "center" });
  editor.view.focus();
}

/** Selects a field on the page by its id, so its settings open, and shows it. */
function goToField(editor: Editor, id: string) {
  let at = -1;
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name === "agreementField" && n.attrs.id === id) at = pos;
    return at < 0;
  });
  if (at < 0) return;
  editor.commands.setNodeSelection(at);
  showField(editor, at);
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

export function FieldsPanel({
  editor,
  parties,
  doc,
  variables,
  steps = {},
  party: picked,
  onParty,
}: {
  editor: Editor | null;
  parties: Party[];
  doc: PMDoc;
  /** What variables read as, for the headings fields sit under. */
  variables?: VariableValues;
  /** Each party's step in the signing, as the progress strip and their signature box number it. */
  steps?: Record<string, number | undefined>;
  /** Whose fields are placed, where the page says (a signer with none, pointed to by what's left to do). */
  party?: string | null;
  onParty?: (role: string) => void;
}) {
  const [own, setOwn] = useState(parties[0]?.role ?? "client");
  const role = picked ?? own;
  const party = parties.find((p) => p.role === role) ?? parties[0]!;
  const selected = useEditorState({ editor, selector: () => selectedField(editor) });
  const fields = fieldsIn(doc);
  const places = fieldPlaces(doc, variables);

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
                onClick={() => {
                  setOwn(p.role);
                  onParty?.(p.role);
                }}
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
        <p className="text-xs text-muted">Click to put one at the caret<span className="pointer-coarse:hidden">, or drag it onto the text</span>.</p>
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
                    dragGhost(e, `${FIELD_INFO[kind].label} · ${party.label}`);
                  }}
                  onClick={() => editor && insertFieldAt(editor, kind, party.role, party.label)}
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

      <section aria-label="On the page" className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">On the page</h2>
        {parties.map((p) => {
          const mine = fields.filter((f) => f.role === p.role);
          const signs = mine.some((f) => f.kind === "signature");
          const c = p.color === null ? null : RECIPIENT_COLORS[p.color % RECIPIENT_COLORS.length]!;
          const step = steps[p.role];
          return (
            <div key={p.role} className="flex flex-col gap-1">
              <p className="flex items-center gap-2 text-sm">
                <span
                  aria-hidden
                  className={clsx("inline-flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold tabular-nums", !c && "border-dashed border-line-strong text-muted")}
                  style={c ? { background: c.fill, borderColor: c.edge, color: c.ink } : undefined}
                >
                  {step}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink">
                  {p.label}
                  {step ? <span className="sr-only">, step {step}</span> : null}
                </span>
                <span className={clsx("shrink-0 text-xs", mine.length > 0 && !signs ? "text-warn" : "text-muted")}>
                  {mine.length === 0 ? "No fields yet" : signs ? `${mine.length} ${mine.length === 1 ? "field" : "fields"}` : "No signature"}
                </span>
              </p>
              {mine.length > 0 ? (
                <ul className="flex flex-col">
                  {mine.map((f) => {
                    const Icon = FIELD_ICON[f.kind];
                    const on = selected?.attrs.id === f.id;
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          disabled={!editor}
                          aria-current={on || undefined}
                          onClick={() => editor && goToField(editor, f.id)}
                          className={clsx("flex min-h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-sm", on ? "bg-cta-soft text-cta-ink" : "text-ink-2 hover:bg-surface hover:text-ink")}
                        >
                          <Icon aria-hidden className="size-3.5 shrink-0 text-icon" />
                          <span className="max-w-[60%] shrink-0 truncate">{f.label ?? FIELD_INFO[f.kind].label}</span>
                          <span className="min-w-0 flex-1 truncate text-right text-xs text-muted">
                            {f.required ? "" : "Optional · "}
                            {places[f.id] ?? "At the top"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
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

/**
 * The text's tools, on one row: as the page narrows its words go and its icons stay, and on a phone it slides
 * sideways. `onClauses` opens the clause library beside the page (and lets a selection be saved to it); a clause's
 * own editor has neither.
 */
export function DraftToolbar({
  editor,
  onClauses,
  onReword,
  onWrite,
  onProofread,
  onImprove,
  onFill,
}: {
  editor: Editor | null;
  onClauses?: () => void;
  /** Has Spector reword what's selected, in one of the menu's ways or, with null, in their own words. */
  onReword?: (style: RewriteStyle | null) => void;
  /** Has Spector find or write a clause where the caret is. */
  onWrite?: () => void;
  /** Has Spector proofread the draft, in its panel. */
  onProofread?: () => void;
  /** Has it find the draft's loose ends, there too. */
  onImprove?: () => void;
  /** And has it look up what goes in its blanks. */
  onFill?: () => void;
}) {
  // The editor given here, not the one the hook hands over: that's still none when the editor came after the toolbar,
  // until something is typed or selected.
  const e = editor;
  const state = useEditorState({
    editor,
    selector: () =>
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
  // Spector's button takes the room of the words, which are then each button's name and what it says when pointed at.
  const spector = Boolean(onReword || onWrite || onProofread || onImprove || onFill);
  const named = clsx("hidden", !spector && "@min-[700px]/tools:inline");
  const setStyle = (s: Style) => {
    if (!editor) return;
    const c = editor.chain().focus();
    if (s === "p") c.setParagraph().run();
    else c.setHeading({ level: Number(s.slice(1)) as 1 | 2 | 3 }).run();
  };
  const groups = [...new Set(VARIABLES.map((v) => v.group))];
  const [feesOpen, setFeesOpen] = useState(false);
  return (
    // While its buttons are all off, before the editor has loaded, there's nothing in it to scroll to, with the keyboard or without.
    <div role="toolbar" aria-label="Formatting" className={clsx("scroll-quiet flex min-w-0 flex-1 items-center gap-0.5 @max-[560px]/tools:pr-5 @max-[560px]/tools:[mask-image:linear-gradient(to_right,black_calc(100%-20px),transparent)]", off ? "overflow-x-hidden" : "overflow-x-auto")}>
      {/* First, as in Google Docs: still there when the row is too narrow for the rest. */}
      <Toggle label="Undo" keys="⌘Z" disabled={off || !state?.undo} onClick={() => editor?.chain().focus().undo().run()}>
        <Undo2 aria-hidden />
      </Toggle>
      <Toggle label="Redo" keys="⇧⌘Z" disabled={off || !state?.redo} onClick={() => editor?.chain().focus().redo().run()}>
        <Redo2 aria-hidden />
      </Toggle>
      <Sep />
      <div className={clsx("w-[104px] shrink-0 max-md:w-[118px]", !spector && "@min-[760px]/tools:w-32")}>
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
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="sm" disabled={off} aria-label="Variable" title="Put in a variable: a name, a fee, a date" className="shrink-0">
            <Braces aria-hidden />
            <span className={named}>Variable</span>
          </Button>
        </MenuTrigger>
        <MenuContent align="start" className="max-h-[60vh] w-64 overflow-y-auto">
          {groups.map((g) => (
            <div key={g}>
              <MenuLabel>{g}</MenuLabel>
              {VARIABLES.filter((v) => v.group === g).map((v) => (
                <MenuItem
                  key={v.key}
                  onSelect={() => editor && insertAtCaret(editor, { type: "agreementVariable", attrs: { key: v.key } })}
                >
                  <span className="flex-1">{v.label}</span>
                  <span className="font-mono text-[11px] text-faint">{v.key}</span>
                </MenuItem>
              ))}
            </div>
          ))}
        </MenuContent>
      </Menu>
      <Button variant="ghost" size="sm" disabled={off} aria-label="Fee table" title="Add a table of fees, with a total" className="shrink-0" onClick={() => setFeesOpen(true)}>
        <ReceiptText aria-hidden />
        <span className={named}>Fee table</span>
      </Button>
      {feesOpen ? (
        <FeeTableDialog
          rows={[]}
          onClose={() => setFeesOpen(false)}
          onSave={(rows) => {
            setFeesOpen(false);
            if (!editor) return;
            const table = [{ type: FEE_TABLE, attrs: { rows } }];
            putIn(editor, table, newSpot(editor, table), "Fee table");
          }}
        />
      ) : null}
      {onClauses ? (
        <>
          <Button variant="ghost" size="sm" disabled={off} aria-label="Clause" title="Add a clause from the library" className="shrink-0" onClick={onClauses}>
            <Library aria-hidden />
            <span className={named}>Clause</span>
          </Button>
          {/* Kept mounted with no selection: its dialog lives here, and focus moving into it mustn't close it. */}
          <SaveAsClause editor={editor} disabled={off || !state?.selection} />
        </>
      ) : null}
      {spector ? <SpectorMenu off={off} selection={Boolean(state?.selection)} onReword={onReword} onWrite={onWrite} onProofread={onProofread} onImprove={onImprove} onFill={onFill} /> : null}
    </div>
  );
}

export const SPECTOR_MENU = "Spector on this draft";
const WAYS = new Intl.ListFormat("en-US", { type: "disjunction" });

/** What Spector does to a draft, for the keyboard and a small screen too: a clause where the caret is, what's selected in one of the menu's ways, and the whole text proofread. */
function SpectorMenu({
  off,
  selection,
  onReword,
  onWrite,
  onProofread,
  onImprove,
  onFill,
}: {
  off: boolean;
  selection: boolean;
  onReword?: (style: RewriteStyle | null) => void;
  onWrite?: () => void;
  onProofread?: () => void;
  onImprove?: () => void;
  onFill?: () => void;
}) {
  const picked = useRef(false);
  const item = (label: string, run: () => void, disabled = false) => (
    <MenuItem
      key={label}
      disabled={disabled}
      onSelect={() => {
        picked.current = true;
        run();
      }}
    >
      {label}
    </MenuItem>
  );
  const way = (style: RewriteStyle | null) => item(shortcut(`rewrite.${style ?? "words"}`).label, () => onReword?.(style), !selection);
  return (
    <Menu onOpenChange={(open) => open && (picked.current = false)}>
      <MenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={off}
          aria-label={SPECTOR_MENU}
          title={`Have Spector ${WAYS.format([onWrite && "write a clause", onReword && "reword what's selected", onProofread && "proofread it", onImprove && "find its loose ends", onFill && "fill in its blanks"].filter((way) => typeof way === "string"))}`}
          className="shrink-0"
        >
          <Sparkles aria-hidden />
          <span className="hidden @min-[700px]/tools:inline">Spector</span>
        </Button>
      </MenuTrigger>
      {/* The card it opens has the keyboard. */}
      <MenuContent align="end" onCloseAutoFocus={(e) => picked.current && e.preventDefault()}>
        {onWrite ? item("Write a clause…", onWrite) : null}
        {onReword ? (
          <>
            {onWrite ? <MenuSeparator /> : null}
            <MenuLabel>{selection ? "Reword what's selected" : "Select words to reword them"}</MenuLabel>
            {way(null)}
            {REWRITE_STYLES.map(way)}
          </>
        ) : null}
        {onProofread || onImprove || onFill ? (
          <>
            {onWrite || onReword ? <MenuSeparator /> : null}
            {onFill ? item(FILL_IT_IN, onFill) : null}
            {onProofread ? item(PROOFREAD_IT, onProofread) : null}
            {onImprove ? item(IMPROVE_IT, onImprove) : null}
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

function Sep() {
  return <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-line" />;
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
