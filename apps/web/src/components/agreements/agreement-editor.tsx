"use client";

import { cleanChoices, FEE_TABLE, feeRows, feeTableLines, FIELD_KINDS, hasWords, newFieldAttrs, VARIABLE_KEY, type FieldKind, type PMDoc, type VariableValues } from "@spector/core/agreements";
import { Extension, mergeAttributes, Node, type Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type ReactNodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { clsx } from "clsx";
import { Pencil } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { FieldChip, type BodyRecipient } from "./agreement-body";
import { BlockGrip } from "./block-grip";
import { FeeTable } from "./fee-table";
import { FeeTableDialog } from "./fee-table-dialog";
import { FIELD_DRAG_TYPE } from "./parties";

/*
 * A draft's text, editable: Tiptap with the blocks an agreement uses (headings, paragraphs, lists, bold, italic,
 * underline) and three atoms of its own: a variable (drawn as its value, or its name while empty), a signer's field
 * (a box in the signer's colour) and a fee table, a block with its rows filled in in a dialog. Fields come from the Fields panel, by click or by dragging one onto the
 * text; a selected field's settings are the panel's too. In an agreement and a template its blocks and sections are
 * rearranged by a grip beside them (block-grip.tsx). The page loads this module only for a draft, so a sent
 * agreement's page carries no Tiptap.
 */

/** What the atoms are drawn with: the draft's values and recipients, as the page has them now. */
export interface EditorFacts {
  variables: VariableValues;
  recipients: BodyRecipient[];
  roleLabels: Record<string, string>;
}

const Facts = createContext<EditorFacts>({ variables: {}, recipients: [], roleLabels: {} });


function VariableView({ node, selected }: ReactNodeViewProps) {
  const { variables } = useContext(Facts);
  const key = String(node.attrs.key ?? "");
  const value = variables[key]?.trim();
  return (
    <NodeViewWrapper
      as="span"
      title={value ? key : `${key} is empty`}
      className={clsx(
        "rounded-sm",
        value ? "bg-cta-soft/70 px-0.5 text-ink" : "border border-dashed border-warn-line bg-warn-soft px-1 font-mono text-[0.85em] text-warn",
        selected && "ring-2 ring-cta ring-offset-1",
      )}
    >
      {value || key}
    </NodeViewWrapper>
  );
}

function FieldView({ node, selected }: ReactNodeViewProps) {
  const { recipients, roleLabels } = useContext(Facts);
  const role = String(node.attrs.role ?? "");
  const recipient = recipients.find((r) => r.role_key === role);
  return (
    <NodeViewWrapper as="span" data-drag-handle className={clsx("cursor-grab rounded-sm", selected && "ring-2 ring-cta ring-offset-1")}>
      <FieldChip
        kind={node.attrs.kind as FieldKind}
        role={role}
        label={(node.attrs.label as string | null) ?? null}
        required={node.attrs.required !== false}
        choices={(node.attrs.choices as string[] | null) ?? null}
        recipient={recipient}
        roleLabels={roleLabels}
      />
    </NodeViewWrapper>
  );
}

export const AgreementVariable = Node.create({
  name: "agreementVariable",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { key: { default: "" } };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-agreement-variable]",
        getAttrs: (el) => {
          const key = (el as HTMLElement).getAttribute("data-agreement-variable") ?? "";
          return VARIABLE_KEY.test(key) ? { key } : false;
        },
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-agreement-variable": node.attrs.key }), `{{${node.attrs.key}}}`];
  },
  renderText({ node }) {
    return `{{${node.attrs.key}}}`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(VariableView, { as: "span" });
  },
});

export const AgreementField = Node.create({
  name: "agreementField",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      id: { default: null },
      kind: { default: "signature" },
      role: { default: "client" },
      required: { default: true },
      label: { default: null },
      /** A dropdown's choices; null for every other kind. */
      choices: { default: null },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-agreement-field]",
        getAttrs: (el) => {
          const e = el as HTMLElement;
          const kind = e.getAttribute("data-kind");
          if (!FIELD_KINDS.includes(kind as FieldKind)) return false;
          // A pasted field is a new one: the server gives it its own id.
          let choices: string[] | null = null;
          try {
            choices = kind === "dropdown" ? cleanChoices(JSON.parse(e.getAttribute("data-choices") ?? "null")) : null;
          } catch {
            choices = null;
          }
          return {
            id: null,
            kind,
            role: e.getAttribute("data-role") ?? "client",
            required: e.getAttribute("data-required") !== "false",
            label: e.getAttribute("data-label"),
            choices,
          };
        },
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-agreement-field": "",
        "data-kind": node.attrs.kind,
        "data-role": node.attrs.role,
        "data-required": String(node.attrs.required !== false),
        ...(node.attrs.label ? { "data-label": node.attrs.label } : {}),
        ...(node.attrs.choices ? { "data-choices": JSON.stringify(node.attrs.choices) } : {}),
      }),
      `[${node.attrs.label ?? node.attrs.kind}]`,
    ];
  },
  renderText({ node }) {
    return `[${node.attrs.label ?? node.attrs.kind}]`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(FieldView, { as: "span" });
  },
});

/** A fee table in a draft: as the signer will see it, with its rows a click away. */
function FeeTableView({ node, selected, editor, updateAttributes }: ReactNodeViewProps) {
  const [editing, setEditing] = useState(false);
  const { variables } = useContext(Facts);
  const rows = feeRows(node.attrs.rows);
  return (
    <NodeViewWrapper className={clsx("mb-4 rounded-sm", selected && "ring-2 ring-cta ring-offset-4")}>
      <FeeTable rows={rows} variables={variables} />
      {editor.isEditable ? (
        <Button size="xs" className="mt-2" onClick={() => setEditing(true)}>
          <Pencil aria-hidden />
          Edit fees
        </Button>
      ) : null}
      {editing ? (
        <FeeTableDialog
          rows={rows}
          onClose={() => setEditing(false)}
          onSave={(to) => {
            updateAttributes({ rows: to });
            setEditing(false);
          }}
        />
      ) : null}
    </NodeViewWrapper>
  );
}

/** Its own group, which only the document itself holds: never inside a list, where nothing would draw it. */
export const AgreementFeeTable = Node.create({
  name: FEE_TABLE,
  group: "feeTable",
  atom: true,
  selectable: true,
  addAttributes() {
    return { rows: { default: [], rendered: false } };
  },
  parseHTML() {
    return [
      {
        tag: "div[data-agreement-fees]",
        getAttrs: (el) => {
          try {
            const rows = feeRows(JSON.parse((el as HTMLElement).getAttribute("data-agreement-fees") ?? "null"));
            return rows.length > 0 ? { rows } : false;
          } catch {
            return false;
          }
        },
      },
    ];
  },
  renderHTML({ node }) {
    const rows = feeRows(node.attrs.rows);
    return ["div", { "data-agreement-fees": JSON.stringify(rows) }, feeTableLines(rows).join("\n")];
  },
  renderText({ node }) {
    return feeTableLines(feeRows(node.attrs.rows)).join("\n");
  },
  addNodeView() {
    return ReactNodeViewRenderer(FeeTableView);
  },
});

/** The document: StarterKit's blocks, and fee tables between them. */
const AgreementDocument = Node.create({ name: "doc", topNode: true, content: "(block | feeTable)+" });

/** A blank agreement's first line says what goes there, until anything is written. */
const StartsHere = Extension.create({
  name: "startsHere",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations: ({ doc }) => {
            const first = doc.firstChild;
            if (!first || first.type.name !== "paragraph" || first.content.size > 0 || hasWords(doc.toJSON() as PMDoc)) return null;
            return DecorationSet.create(doc, [Decoration.node(0, first.nodeSize, { class: "starts-here", "data-hint": "Write the agreement here, or add a clause" })]);
          },
        },
      }),
    ];
  },
});

/** Puts a new field of a party's at a place in the text. */
function dropField(view: EditorView, kind: FieldKind, role: string, pos: number) {
  const node = view.state.schema.nodes.agreementField!.create(newFieldAttrs(kind, role, `${kind}-${role}-${Math.random().toString(36).slice(2, 8)}`));
  // Dropped where the pointer is, so already in view: no scroll, which would move the page under the app.
  view.dispatch(view.state.tr.insert(pos, node));
  view.focus();
}

/** Whether someone is already typing somewhere else: the page is loaded late, and never takes their place. */
const typingElsewhere = () => document.activeElement?.closest("input, textarea, [contenteditable='true'], [role='dialog']") != null;

/** What an agreement's text may hold: its editor's schema. */
export const AGREEMENT_EXTENSIONS = [
  AgreementDocument,
  StarterKit.configure({
    document: false,
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    blockquote: false,
    horizontalRule: false,
    strike: false,
    link: false,
    // Where a field being dragged would go.
    dropcursor: { color: "var(--cta)", width: 2 },
  }),
  AgreementVariable,
  AgreementField,
  AgreementFeeTable,
];

/** The page's type, as the read-only body sets it, so editing doesn't move a line. */
const TEXT = clsx(
  "min-h-[24rem] text-[14px] leading-[1.65] text-ink-2 outline-none focus-visible:outline-none",
  "[&_h1]:mb-5 [&_h1]:text-[22px] [&_h1]:font-semibold [&_h1]:text-ink",
  "[&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h2]:text-ink",
  "[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-[14px] [&_h3]:font-semibold [&_h3]:text-ink",
  "[&_p]:mb-3 [&_p]:min-h-[1.6em] [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mb-1 [&_li>p]:mb-0",
  "[&_.ProseMirror-selectednode]:outline-none",
  "[&_.starts-here]:before:pointer-events-none [&_.starts-here]:before:float-left [&_.starts-here]:before:h-0 [&_.starts-here]:before:text-faint [&_.starts-here]:before:content-[attr(data-hint)]",
);

export interface AgreementEditorProps {
  doc: PMDoc;
  facts: EditorFacts;
  /** Every change to the text, as the document to save. */
  onChange: (doc: PMDoc) => void;
  onReady: (editor: Editor | null) => void;
  /** An agreement's own page: a blank one says what goes on its first line, and opens ready to write there. */
  startsBlank?: boolean;
  /** Its blocks and sections can be rearranged, and clauses dragged in: an agreement's or a template's page. */
  rearranges?: boolean;
  /** A field in the text was clicked: its settings are the Fields panel's. */
  onField?: () => void;
}

export default function AgreementEditor({ doc, facts, onChange, onReady, startsBlank = false, rearranges = false, onField }: AgreementEditorProps) {
  const root = useRef<HTMLDivElement>(null);
  const editor = useEditor({
    extensions: startsBlank ? [...AGREEMENT_EXTENSIONS, StartsHere] : AGREEMENT_EXTENSIONS,
    content: doc,
    onCreate: ({ editor: e }) => {
      if (startsBlank && !hasWords(doc) && !typingElsewhere()) e.commands.focus("start");
    },
    immediatelyRender: false,
    editorProps: {
      attributes: { class: TEXT, "aria-label": "Agreement text", "aria-multiline": "true", role: "textbox", spellcheck: "true" },
      handleClickOn: (_view, _pos, node, _at, _event, direct) => {
        if (direct && node.type.name === "agreementField") onField?.();
        return false;
      },
      handleDrop: (view, event) => {
        const raw = event.dataTransfer?.getData(FIELD_DRAG_TYPE);
        if (!raw) return false;
        let field: { kind?: string; role?: string };
        try {
          field = JSON.parse(raw);
        } catch {
          return false;
        }
        if (!FIELD_KINDS.includes(field.kind as FieldKind) || !field.role) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (!at) return false;
        event.preventDefault();
        dropField(view, field.kind as FieldKind, field.role, at.pos);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getJSON() as PMDoc),
  });

  const onDropField = useCallback(
    (kind: FieldKind, role: string, pos: number) => {
      if (editor) dropField(editor.view, kind, role, pos);
    },
    [editor],
  );

  useEffect(() => {
    onReady(editor);
    return () => onReady(null);
  }, [editor, onReady]);

  return (
    <Facts.Provider value={facts}>
      <div ref={root} className="relative">
        {rearranges && editor ? (
          <BlockGrip editor={editor} root={root} values={facts.variables} onDropField={onDropField} />
        ) : null}
        <EditorContent editor={editor} className="relative" />
      </div>
    </Facts.Provider>
  );
}
