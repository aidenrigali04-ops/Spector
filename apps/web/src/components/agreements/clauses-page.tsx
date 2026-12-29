"use client";

import { CLAUSE_CATEGORIES, CLAUSE_CATEGORY_LABELS, agreementText, fieldsIn, roleLabel, type ClauseCategory, type PMDoc } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { ChevronLeft, Copy, FileText, Library, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { agreementAction, duplicateClause, saveClause } from "@/app/(paper)/(app)/agreements/actions";
import type { Clause } from "@/server/agreements/library";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, EmptyState, Field, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Select, Skeleton, buttonClass, pillClasses } from "../ui";
import { AgreementBody } from "./agreement-body";
import { PLACEHOLDERS } from "./parties";
import { written } from "./clause-text";

/*
 * The clause library, as PandaDoc's content library: passages the firm reuses (its own, then Spector's starters),
 * searched and sorted by what they cover. A draft's toolbar puts one in at the caret, and so does Insert > Clause in
 * a document: it's one library for both. A starter is duplicated to change; the firm's are edited here, in the same
 * editor as a draft, which takes away the formatting only a document has.
 */

const ClauseEditor = dynamic(() => import("./agreement-editor"), { ssr: false, loading: () => <Skeleton className="h-40 w-full" /> });
const ClauseToolbar = dynamic(() => import("./draft-tools").then((m) => m.DraftToolbar), { ssr: false, loading: () => <div className="h-8" /> });

const NO_FACTS = { variables: PLACEHOLDERS, recipients: [], roleLabels: {} };
const BLANK: PMDoc = { type: "doc", content: [{ type: "paragraph" }] };

type Editing = { clause: Clause | null } | null;

export function ClausesPage({ clauses, timeZone }: { clauses: Clause[]; timeZone: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<ClauseCategory | "all">("all");
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<Clause | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const texts = useMemo(() => new Map(clauses.map((c) => [c.id, agreementText(c.content, PLACEHOLDERS)])), [clauses]);
  const words = q.trim().toLowerCase();
  const shown = clauses.filter(
    (c) => (category === "all" || c.category === category) && (!words || `${c.title}\n${texts.get(c.id)}`.toLowerCase().includes(words)),
  );
  const firm = shown.filter((c) => c.source === "firm");
  const starters = shown.filter((c) => c.source === "spector");

  const duplicate = async (c: Clause) => {
    const r = await duplicateClause(c.id);
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made the firm a copy of “${c.title}”`);
    router.refresh();
  };

  const list = (items: Clause[]) => (
    <ul className="mt-3 flex flex-col divide-y divide-line rounded-md border border-line bg-card">
      {items.map((c) => {
        const expanded = open === c.id;
        return (
          <li key={c.id} className="flex flex-col">
            <div className="flex items-start gap-3 px-4 py-3">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : c.id)}
                className="flex min-w-0 flex-1 flex-col gap-0.5 text-left"
              >
                <span className="flex items-center gap-2">
                  <FileText aria-hidden className="size-4 shrink-0 text-cta" />
                  <span className="truncate text-sm font-medium text-ink">{c.title}</span>
                  <span className="shrink-0 text-[11px] text-faint">{CLAUSE_CATEGORY_LABELS[c.category]}</span>
                </span>
                {expanded ? null : <span className="line-clamp-2 pl-6 text-xs text-muted">{texts.get(c.id)?.replace(/\n+/g, " ")}</span>}
              </button>
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="ghost" size="sm" aria-label={`More for ${c.title}`} className="px-1.5">
                    <MoreHorizontal aria-hidden />
                  </Button>
                </MenuTrigger>
                <MenuContent align="end" className="min-w-48">
                  {c.editable ? (
                    <MenuItem onSelect={() => setEditing({ clause: c })}>
                      <Pencil aria-hidden />
                      Edit
                    </MenuItem>
                  ) : null}
                  <MenuItem onSelect={() => void duplicate(c)}>
                    <Copy aria-hidden />
                    {c.editable ? "Duplicate" : "Duplicate to edit"}
                  </MenuItem>
                  {c.editable ? (
                    <>
                      <MenuSeparator />
                      <MenuItem onSelect={() => setRemoving(c)} destructive>
                        <Trash2 aria-hidden />
                        Delete
                      </MenuItem>
                    </>
                  ) : null}
                </MenuContent>
              </Menu>
            </div>
            {expanded ? (
              <div className="border-t border-line bg-surface/50 px-10 py-4">
                <AgreementBody
                  doc={c.content}
                  variables={PLACEHOLDERS}
                  recipients={[]}
                  roleLabels={Object.fromEntries(fieldsIn(c.content).map((f) => [f.role, roleLabel(f.role)]))}
                  draft
                  timeZone={timeZone}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[960px] px-4 pt-4 pb-12 md:px-8">
        <Link href="/agreements" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Agreements
        </Link>
        <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">Clauses</h1>
            <p className="mt-0.5 max-w-[64ch] text-sm text-muted">
              Passages the firm reuses, in agreements and documents. Put one into a draft from its toolbar&apos;s Clause button, or into a document with Insert &gt; Clause.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/agreements/templates" className={buttonClass("secondary")}>
              <Library aria-hidden />
              Templates
            </Link>
            <Button variant="primary" onClick={() => setEditing({ clause: null })}>
              <Plus aria-hidden />
              New clause
            </Button>
          </div>
        </header>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-[320px]">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
            <Input type="search" aria-label="Search clauses" placeholder="Search clauses" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
          </div>
          <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
            {(["all", ...CLAUSE_CATEGORIES] as const).map((c) => (
              <button key={c} type="button" aria-pressed={category === c} className={pillClasses({ selected: category === c })} onClick={() => setCategory(c)}>
                {c === "all" ? "All" : CLAUSE_CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        </div>

        <section aria-labelledby="firm-clauses" className="mt-6">
          <h2 id="firm-clauses" className="text-sm font-semibold text-ink">
            The firm&apos;s clauses
          </h2>
          {firm.length > 0 ? (
            list(firm)
          ) : clauses.some((c) => c.source === "firm") ? (
            <p className="mt-3 text-sm text-muted">None of the firm&apos;s clauses match.</p>
          ) : (
            <div className="mt-3">
              <EmptyState art={<Library aria-hidden className="size-6 text-icon" />} title="No clauses of the firm's own yet">
                Write one, select text in a draft or a document and save it as a clause, or duplicate one of Spector&apos;s below.
              </EmptyState>
            </div>
          )}
        </section>

        <section aria-labelledby="starter-clauses" className="mt-8">
          <h2 id="starter-clauses" className="text-sm font-semibold text-ink">
            Spector&apos;s starters
          </h2>
          {starters.length > 0 ? list(starters) : <p className="mt-3 text-sm text-muted">No starter matches.</p>}
        </section>
      </div>
      {editing ? <ClauseDialog clause={editing.clause} onClose={() => setEditing(null)} /> : null}
      {removing ? <RemoveClauseDialog clause={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

/** A clause written or changed in the draft editor, saved when it's done (not as it's typed: it's a library entry). */
function ClauseDialog({ clause, onClose }: { clause: Clause | null; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [title, setTitle] = useState(clause?.title ?? "");
  const [category, setCategory] = useState<ClauseCategory>(clause?.category ?? "general");
  const [doc, setDoc] = useState<PMDoc>(clause?.content ?? BLANK);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const empty = agreementText(doc).trim() === "";
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveClause({ clause_id: clause?.id, title, category, contentJson: JSON.stringify(written(doc, clause?.content ?? doc)) });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(clause ? `Saved “${title.trim()}”` : `Added “${title.trim()}” to the library`);
      router.refresh();
      onClose();
    });
  return (
    <Dialog
      open
      width={760}
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={clause ? "Edit clause" : "New clause"}
      description={
        clause?.from_docs
          ? "Saved from a document. Changing the text here takes away its numbering, tables and colors in Docs. Drafts it's already in keep their own text."
          : "Drafts it's already in keep their own text."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!title.trim() || empty}>
            {clause ? "Save clause" : "Add clause"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
          <Field label="Title">
            {({ id }) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Limitation of liability" autoFocus />}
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
        </div>
        <div className="flex flex-col rounded-md border border-line">
          <div className="border-b border-line px-2 py-1.5">
            <ClauseToolbar editor={editor} />
          </div>
          {/* The whole box is the text: a click below the last line puts the caret at the end. */}
          <div
            className="scroll-quiet max-h-[44vh] min-h-40 cursor-text overflow-y-auto px-5 py-4"
            onMouseDown={(e) => {
              if (e.target !== e.currentTarget || !editor) return;
              e.preventDefault();
              editor.commands.focus("end");
            }}
          >
            <ClauseEditor doc={clause?.content ?? BLANK} facts={NO_FACTS} onChange={setDoc} onReady={setEditor} />
          </div>
        </div>
        {error ? (
          <Callout tone="danger" title="Not saved">
            {error}
          </Callout>
        ) : null}
      </div>
    </Dialog>
  );
}

function RemoveClauseDialog({ clause, onClose }: { clause: Clause; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const remove = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("delete_agreement_clause", { clause_id: clause.id });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(`Deleted the clause “${clause.title}”`);
      router.refresh();
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={`Delete “${clause.title}”?`}
      description="It leaves the library for good. Drafts it's already in keep their text."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={remove} loading={busy}>
            Delete clause
          </Button>
        </>
      }
    >
      {error ? (
        <Callout tone="danger" title="Not deleted">
          {error}
        </Callout>
      ) : null}
    </Dialog>
  );
}

export function ClausesPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pt-4 md:px-8" role="status" aria-busy aria-label="Loading clauses">
      <Skeleton className="h-7 w-32" />
      <Skeleton className="mt-6 h-14 w-full" />
      <Skeleton className="mt-2 h-14 w-full" />
      <Skeleton className="mt-2 h-14 w-full" />
    </div>
  );
}
