"use client";

import {
  CLAUSE_CATEGORIES,
  CLAUSE_CATEGORY_LABELS,
  agreementText,
  type ClauseCategory,
  type PMDoc,
  type PMNode,
} from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { BookmarkPlus, Library, Search } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { findClauses, saveClause } from "@/app/(paper)/(app)/agreements/actions";
import type { Clause } from "@/server/agreements/library";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, Field, Input, Popover, Select, pillClasses } from "../ui";
import { PLACEHOLDERS } from "./parties";

/*
 * The clause library from a draft's toolbar, as PandaDoc's content library: search the firm's clauses and Spector's,
 * click one to put it in after the paragraph the caret is in. A clause's fields come in with ids of their own, so the same clause twice is two
 * sets of fields. And the other way: select text and save it to the library.
 */

const SEARCH_DELAY = 200;

/** A clause's fields with new ids: each insertion is fields of its own. */
export function withFreshFieldIds(doc: PMDoc): PMNode[] {
  const fresh = (n: PMNode): PMNode => {
    const next: PMNode = { ...n };
    if (n.type === "agreementField") {
      const kind = String(n.attrs?.kind ?? "text");
      const role = String(n.attrs?.role ?? "client");
      next.attrs = { ...n.attrs, id: `${kind}-${role}-${Math.random().toString(36).slice(2, 8)}` };
    }
    if (n.content) next.content = n.content.map(fresh);
    return next;
  };
  return doc.content.map(fresh);
}

/**
 * Where a clause goes: a passage of its own, so it replaces an empty paragraph the caret is in and otherwise comes
 * after the block the caret is in, never splitting a sentence in two.
 */
export function clauseSpot(editor: Editor): number | { from: number; to: number } {
  const { $from } = editor.state.selection;
  if ($from.depth < 1) return $from.pos;
  const block = $from.node(1);
  if (block.isTextblock && block.content.size === 0) return { from: $from.before(1), to: $from.after(1) };
  return $from.after(1);
}

export function ClausePicker({ editor, disabled }: { editor: Editor | null; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<ClauseCategory | "all">("all");
  const [found, setFound] = useState<{ for: string; clauses: Clause[] } | null>(null);
  const asked = `${q.trim()}|${category}`;
  const inserted = useRef(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = window.setTimeout(
      async () => {
        const clauses = await findClauses({ q: q.trim() || undefined, category: category === "all" ? undefined : category });
        if (live) setFound({ for: `${q.trim()}|${category}`, clauses });
      },
      q.trim() ? SEARCH_DELAY : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [open, q, category]);

  const insert = (c: Clause) => {
    if (!editor) return;
    editor.chain().focus().insertContentAt(clauseSpot(editor), withFreshFieldIds(c.content)).run();
    inserted.current = true;
    setOpen(false);
  };

  const loading = found?.for !== asked;
  const list = found?.clauses ?? [];
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="Clause library"
      align="end"
      onCloseAutoFocus={(e) => {
        // After an insert the caret belongs in the text, just past the clause, not back on the button.
        if (!inserted.current) return;
        inserted.current = false;
        e.preventDefault();
        editor?.commands.focus();
      }}
      className="flex w-[380px] flex-col gap-2.5"
      trigger={
        <Button variant="ghost" size="sm" disabled={disabled}>
          <Library aria-hidden />
          Clause
        </Button>
      }
    >
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
        <Input type="search" aria-label="Search clauses" placeholder="Search clauses" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" autoFocus />
      </div>
      <div role="group" aria-label="Category" className="flex flex-wrap gap-1">
        {(["all", ...CLAUSE_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" aria-pressed={category === c} className={pillClasses({ selected: category === c })} onClick={() => setCategory(c)}>
            {c === "all" ? "All" : CLAUSE_CATEGORY_LABELS[c]}
          </button>
        ))}
      </div>
      <ul aria-label="Clauses" aria-busy={loading} className="scroll-quiet -mx-1 flex max-h-[320px] flex-col overflow-y-auto">
        {loading && list.length === 0 ? <li className="px-2 py-6 text-center text-sm text-muted">Looking…</li> : null}
        {!loading && list.length === 0 ? (
          <li className="px-2 py-6 text-center text-sm text-muted">{q.trim() ? `No clause matches “${q.trim()}”.` : "No clauses here yet."}</li>
        ) : null}
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => insert(c)}
              className="flex w-full flex-col gap-0.5 rounded-md px-2 py-2 text-left hover:bg-surface focus-visible:bg-surface"
            >
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-[11px] font-normal text-faint">
                  {CLAUSE_CATEGORY_LABELS[c.category]}
                  {c.source === "spector" ? " · Spector" : ""}
                </span>
              </span>
              <span className="line-clamp-2 text-xs text-muted">{agreementText(c.content, PLACEHOLDERS).replace(/\n+/g, " ")}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="border-t border-line pt-2 text-[11px] text-faint">Goes in after the paragraph the caret is in. Manage clauses in Agreements › Clauses.</p>
    </Popover>
  );
}

/** Saves the selected text to the library as a clause: the document's own nodes, so italics and lists survive. */
export function SaveAsClause({ editor, disabled }: { editor: Editor | null; disabled?: boolean }) {
  const [picked, setPicked] = useState<PMDoc | null>(null);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!editor) return;
          const { from, to, empty } = editor.state.selection;
          if (empty) return;
          setPicked(editor.state.doc.cut(from, to).toJSON() as PMDoc);
        }}
      >
        <BookmarkPlus aria-hidden />
        Save as clause
      </Button>
      {picked ? <SaveClauseDialog doc={picked} onClose={() => setPicked(null)} /> : null}
    </>
  );
}

function SaveClauseDialog({ doc, onClose }: { doc: PMDoc; onClose: () => void }) {
  const { notify } = useShell();
  const firstLine = agreementText(doc).split("\n").find(Boolean)?.trim() ?? "";
  const [title, setTitle] = useState(firstLine.length <= 60 ? firstLine : "");
  const [category, setCategory] = useState<ClauseCategory>("general");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveClause({ title, category, contentJson: JSON.stringify(doc) });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(`Saved “${title.trim()}” to the clause library`);
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Save to the clause library"
      description="The selected text becomes a clause anyone at the firm can put into a draft."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!title.trim()}>
            Save clause
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) save();
        }}
      >
        <Field label="Title" error={error ?? undefined}>
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus />
          )}
        </Field>
        <Field label="Category">
          {({ id }) => (
            <Select
              id={id}
              value={category}
              onValueChange={(v) => setCategory(v as ClauseCategory)}
              options={CLAUSE_CATEGORIES.map((c) => ({ value: c, label: CLAUSE_CATEGORY_LABELS[c] }))}
            />
          )}
        </Field>
        <p className="line-clamp-4 rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink-2">{agreementText(doc, PLACEHOLDERS)}</p>
      </form>
    </Dialog>
  );
}
