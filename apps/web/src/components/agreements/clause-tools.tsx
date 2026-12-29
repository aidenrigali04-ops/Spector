"use client";

import {
  CLAUSE_CATEGORIES,
  CLAUSE_CATEGORY_LABELS,
  agreementText,
  type ClauseCategory,
  type PMDoc,
} from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { BookmarkPlus, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { findClauses, saveClause } from "@/app/(paper)/(app)/agreements/actions";
import type { Clause } from "@/server/agreements/library";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, Field, IconButton, Input, Select, pillClasses } from "../ui";
import { dragGhost } from "./drag-ghost";
import { PLACEHOLDERS } from "./parties";
import { CLAUSE_DRAG_TYPE, newSpot, putIn, withFreshFieldIds } from "./rearrange";

/*
 * The clause library beside a draft, as PandaDoc's content library: search the firm's clauses and Spector's, then
 * click one or drag it onto the page. A clause's fields come in with ids of their own, so the same clause twice is
 * two sets of fields. And the other way: select text and save it to the library.
 */

const SEARCH_DELAY = 200;

/**
 * The library beside a draft or a template: click a clause to put it in after the caret's paragraph, or drag it to
 * where it belongs. `focused` changes when the toolbar asks for a clause: the search takes the keyboard.
 */
export function ClausesPanel({
  editor,
  focused = 0,
  onWrite,
}: {
  editor: Editor | null;
  focused?: number;
  /** Has Spector find or write one: for what was looked for, or with nothing, to be asked. Left out where that's off. */
  onWrite?: (request?: string) => void;
}) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<ClauseCategory | "all">("all");
  const [found, setFound] = useState<{ for: string; clauses: Clause[] } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const asked = `${q.trim()}|${category}`;

  useEffect(() => {
    if (focused > 0) search.current?.focus({ preventScroll: true });
  }, [focused]);

  useEffect(() => {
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
  }, [q, category]);

  const loading = found?.for !== asked;
  const list = found?.clauses ?? [];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted">Click one to add it after the section you&apos;re in<span className="pointer-coarse:hidden">, or drag it onto the page</span>.</p>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
        <Input ref={search} type="search" aria-label="Search clauses" placeholder="Search clauses" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
      </div>
      <div role="group" aria-label="Category" className="flex flex-wrap gap-1">
        {(["all", ...CLAUSE_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" aria-pressed={category === c} className={pillClasses({ selected: category === c })} onClick={() => setCategory(c)}>
            {c === "all" ? "All" : CLAUSE_CATEGORY_LABELS[c]}
          </button>
        ))}
      </div>
      <ul aria-label="Clauses" aria-busy={loading} className="flex flex-col gap-1.5">
        {loading && list.length === 0 ? <li className="py-6 text-center text-sm text-muted">Looking…</li> : null}
        {!loading && list.length === 0 ? (
          <li className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted">
            {q.trim() ? `No clause matches “${q.trim()}”.` : "No clauses here yet."}
            {onWrite && q.trim() ? (
              <Button size="sm" onClick={() => onWrite(q.trim())}>
                Write one with Spector
              </Button>
            ) : null}
          </li>
        ) : null}
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              draggable
              disabled={!editor}
              title="Click to add it, or drag it onto the page"
              onDragStart={(e) => {
                e.dataTransfer.setData(CLAUSE_DRAG_TYPE, JSON.stringify({ title: c.title, content: c.content }));
                e.dataTransfer.effectAllowed = "copy";
                dragGhost(e, c.title);
              }}
              onClick={() => editor && putIn(editor, withFreshFieldIds(c.content), newSpot(editor, c.content.content), c.title)}
              className="flex w-full cursor-grab flex-col gap-0.5 rounded-md border border-line bg-paper px-2.5 py-2 text-left hover:border-line-strong hover:bg-surface active:cursor-grabbing disabled:opacity-50"
            >
              <span className="flex w-full items-center gap-2 text-sm font-medium text-ink">
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-[11px] font-normal text-muted">
                  {CLAUSE_CATEGORY_LABELS[c.category]}
                  {c.source === "spector" ? " · Spector" : ""}
                </span>
              </span>
              <span className="line-clamp-2 text-xs text-muted">{agreementText(c.content, PLACEHOLDERS).replace(/\n+/g, " ")}</span>
            </button>
          </li>
        ))}
      </ul>
      {onWrite ? (
        <Button size="sm" onClick={() => onWrite()} className="self-start">
          <Sparkles aria-hidden />
          Write a clause with Spector
        </Button>
      ) : null}
      <Link href="/agreements/clauses" className="self-start text-xs text-muted hover:text-ink hover:underline">
        Manage clauses
      </Link>
    </div>
  );
}

/** Saves the selected text to the library as a clause: the document's own nodes, so italics and lists survive. */
export function SaveAsClause({ editor, disabled }: { editor: Editor | null; disabled?: boolean }) {
  const [picked, setPicked] = useState<PMDoc | null>(null);
  return (
    <>
      <IconButton
        label="Save as clause"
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
      </IconButton>
      {picked ? <SaveClauseDialog doc={picked} onClose={() => setPicked(null)} /> : null}
    </>
  );
}

/** Names a passage and keeps it in the library; `title` is what it's called already (a section's heading). */
export function SaveClauseDialog({ doc, title: called, onClose }: { doc: PMDoc; title?: string; onClose: () => void }) {
  const { notify } = useShell();
  const firstLine = agreementText(doc).split("\n").find(Boolean)?.trim() ?? "";
  const [title, setTitle] = useState(called || (firstLine.length <= 60 ? firstLine : ""));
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
      description="It becomes a clause anyone at the firm can put into a draft."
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
