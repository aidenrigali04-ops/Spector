"use client";

import { CLAUSE_CATEGORIES, CLAUSE_CATEGORY_LABELS, type ClauseCategory } from "@spector/core/agreements";
import {
  clauseBlockers,
  clauseFromDocs,
  clauseLines,
  DOC_SCHEMA,
  fillMergeFields,
  mergeFieldLabel,
  mergeFieldsIn,
  namesToFields,
  type ClauseBlocker,
  type DocJSON,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { saveAsClause } from "@/app/(paper)/(app)/docs/actions";
import type { ClauseProblem, DocClause, DocClauses } from "@/server/docs/clauses";
import { useShell } from "../shell/shell-context";
import { Button, Checkbox, Dialog, Field, Input, Select } from "../ui";
import { insertClause, selectedBlocks } from "./clauses";
import type { DocFiling } from "./filing";
import { SearchList } from "./search-list";

/*
 * Slice 6b's dialogs inside a document: Insert > Clause finds a clause in the library Docs and Agreements share, shows
 * what it says here and puts it in after the paragraph the caret is in; Insert > Save as clause names what's selected
 * and adds it to that library.
 */

const SAVE_FORM = "save-clause-form";
const SEARCH_DELAY = 150;
const TITLE_MAX = 120;

type Found = { asked: string; failed: false; read: DocClauses } | { asked: string; failed: true };

export function ClauseDialog({
  open,
  onOpenChange,
  docId,
  editor,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  docId: string;
  editor: Editor | null;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const { notify } = useShell();
  const [current, setCurrent] = useState<DocClause | null>(null);
  const [fill, setFill] = useState(true);
  const [found, setFound] = useState<Found | null>(null);
  const [asked, setAsked] = useState("");
  // While a search runs, the list is still the one before it: nothing goes in from there.
  const settled = found?.asked === asked;
  const values = found && !found.failed ? found.read.values : {};
  const newer = (clause: DocClause) => (clause.schema ?? 0) > DOC_SCHEMA;

  const insert = (clause: DocClause) => {
    if (!settled || newer(clause) || !editor?.isEditable) return;
    const filled = fill ? fillMergeFields({ type: "doc", content: clause.blocks }, values) : null;
    onOpenChange(false);
    if (!insertClause(editor, filled?.content.content ?? clause.blocks)) {
      notify("This clause can't go in here. Reload the page and try again.", { tone: "danger" });
      return;
    }
    // What the record couldn't fill stays a field, flagged, as in a document made from a template.
    const missing = filled?.missing.map(mergeFieldLabel) ?? [];
    if (missing.length)
      notify(
        missing.length === 1
          ? `Fill in ${missing[0]}: the record doesn't have it.`
          : `Fill in ${missing.length} fields the record doesn't have: ${missing.join(", ")}.`,
        { tone: "info" },
      );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Insert a clause"
      description="The firm's clauses and Spector's, shared with Agreements. It goes in after the paragraph or the list you're in."
      width={820}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Link href="/agreements/clauses" target="_blank" className="mr-auto text-sm text-muted hover:text-ink hover:underline">
            Manage clauses
          </Link>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!current || !settled || newer(current)} onClick={() => current && insert(current)}>
            Insert clause
          </Button>
        </>
      }
    >
      {/* A new search each time it opens. */}
      {open ? (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <Library docId={docId} found={found} onAsk={setAsked} onFound={setFound} onCurrent={setCurrent} onChoose={insert} />
          <ClausePreview clause={current} newer={current ? newer(current) : false} values={values} fill={fill} onFill={setFill} />
        </div>
      ) : null}
    </Dialog>
  );
}

function Library({
  docId,
  found,
  onAsk,
  onFound,
  onCurrent,
  onChoose,
}: {
  docId: string;
  found: Found | null;
  /** Hears what's being searched for, as `Found` says what was. */
  onAsk: (asked: string) => void;
  onFound: (found: Found) => void;
  onCurrent: (clause: DocClause | null) => void;
  onChoose: (clause: DocClause) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ClauseCategory | "all">("all");
  const asked = JSON.stringify([query.trim(), category]);

  useEffect(() => {
    onAsk(asked);
    const controller = new AbortController();
    const [q, wanted] = JSON.parse(asked) as [string, ClauseCategory | "all"];
    // Typing waits a moment; the first list and another category come at once.
    const timer = setTimeout(
      () => {
        fetch(`/api/docs/${docId}/clauses`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q, category: wanted === "all" ? null : wanted }),
          signal: controller.signal,
        })
          .then(async (response) => {
            if (!response.ok) throw new Error(`clauses ${response.status}`);
            onFound({ asked, failed: false, read: (await response.json()) as DocClauses });
          })
          .catch(() => {
            if (!controller.signal.aborted) onFound({ asked, failed: true });
          });
      },
      q ? SEARCH_DELAY : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [asked, docId, onAsk, onFound]);

  // The last list stays while the next one comes.
  const clauses = found && !found.failed ? found.read.clauses : [];
  const byId = (id: string | null) => clauses.find((c) => c.id === id) ?? null;
  const settled = found?.asked === asked;
  return (
    <div className="min-w-0">
      <SearchList
        label="Clauses"
        placeholder="Search clauses"
        query={query}
        onQuery={setQuery}
        filter={
          <Select
            aria-label="Category"
            value={category}
            onValueChange={(v) => setCategory(v as ClauseCategory | "all")}
            options={[{ value: "all", label: "All categories" }, ...CLAUSE_CATEGORIES.map((c) => ({ value: c, label: CLAUSE_CATEGORY_LABELS[c] }))]}
          />
        }
        options={clauses.map((c) => ({
          key: c.id,
          label: c.title,
          detail: `${CLAUSE_CATEGORY_LABELS[c.category]}${c.source === "spector" ? " · Spector" : ""}`,
        }))}
        onCurrent={(id) => onCurrent(byId(id))}
        onChoose={(id) => {
          const clause = byId(id);
          if (clause) onChoose(clause);
        }}
        busy={!settled}
        empty={found?.failed ? "Couldn't load the clauses. Try again." : query.trim() || category !== "all" ? "No clause matches." : "No clauses yet."}
      />
    </div>
  );
}

function ClausePreview({
  clause,
  newer,
  values,
  fill,
  onFill,
}: {
  clause: DocClause | null;
  newer: boolean;
  values: Record<string, string>;
  fill: boolean;
  onFill: (fill: boolean) => void;
}) {
  if (!clause) return <div className="hidden rounded-md border border-line bg-surface sm:block" />;
  const text: DocJSON = { type: "doc", content: clause.blocks };
  const fillable = mergeFieldsIn(text).filter((key) => values[key]?.trim());
  const shown = fill ? (fillMergeFields(text, values).content.content ?? []) : clause.blocks;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div
        role="region"
        aria-label={`Preview of ${clause.title}`}
        className="scroll-quiet max-h-80 min-h-40 flex-1 overflow-y-auto rounded-md border border-line bg-surface px-4 py-3"
        tabIndex={0}
      >
        <ClauseLines blocks={shown} />
      </div>
      {newer ? (
        <p className="text-sm text-muted">This clause was saved with a newer version of Spector. Reload the page to insert it.</p>
      ) : fillable.length ? (
        <Choice checked={fill} onChange={onFill}>
          Fill in {listed(fillable.map(mergeFieldLabel))} from the record
        </Choice>
      ) : null}
    </div>
  );
}

function Choice({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm text-ink-2">
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(on) => onChange(on === true)} />
      <span>{children}</span>
    </label>
  );
}

/** "Client name", "Client name and Matter number", "Client name, Matter name and Firm name". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** A clause's lines with their numbers, as the document will draw them. */
function ClauseLines({ blocks }: { blocks: readonly DocJSON[] }) {
  return (
    <div className="flex flex-col gap-1.5 text-sm text-ink-2">
      {clauseLines(blocks).map((line, i) => (
        <p key={i} className={clsx("flex gap-2 whitespace-pre-wrap", line.kind === "heading" && "font-medium text-ink")} style={{ paddingLeft: `${Math.max(0, line.depth - 1) * 1.25}rem` }}>
          {line.depth > 0 ? <span className="min-w-5 shrink-0 tabular-nums">{line.label}</span> : line.label ? <span className="shrink-0 tabular-nums">{line.label}</span> : null}
          <span className="min-w-0 flex-1">{line.text}</span>
        </p>
      ))}
    </div>
  );
}

const BLOCKED: Record<ClauseBlocker, string> = {
  images: "A clause can't hold images. Select the text without them.",
  footnotes: "A clause can't hold footnotes. Select text without any.",
  suggestions: "Accept or reject the suggestions in it first.",
};

const PROBLEMS: Record<ClauseProblem, string> = {
  ...BLOCKED,
  invalid: "This text can't be saved as a clause. Select whole paragraphs and try again.",
  empty: "There's no text in what you selected.",
  too_long: "This is too long for a clause. Select less of it.",
  title_taken: "The library already has a clause with that title.",
  outdated: "Reload the page to save clauses: Spector has been updated.",
  unavailable: "Saving clauses from a document isn't available yet. Try again in a few minutes.",
  failed: "Couldn't save the clause. Try again.",
};

/** Why what's selected can't be a clause, before anyone names it; null when it can. */
export function whyNotAClause(editor: Editor): string | null {
  const blocks = selectedBlocks(editor.state);
  if (!blocks.length) return PROBLEMS.invalid;
  const blocker = clauseBlockers(blocks)[0];
  if (blocker) return BLOCKED[blocker];
  return clauseFromDocs(blocks).length ? null : PROBLEMS.empty;
}

export function SaveClauseDialog({
  open,
  onOpenChange,
  editor,
  filing,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: Editor | null;
  /** Whose document it is: their names become merge fields, unless the person keeps them. */
  filing: DocFiling;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !busy) onOpenChange(next);
      }}
      title="Save as clause"
      description="Everyone in the firm can put it in a document or an agreement."
      width={520}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={SAVE_FORM} loading={busy}>
            Save clause
          </Button>
        </>
      }
    >
      {open && editor ? <SaveClauseForm editor={editor} filing={filing} busy={busy} onBusy={setBusy} onSaved={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function SaveClauseForm({
  editor,
  filing,
  busy,
  onBusy,
  onSaved,
}: {
  editor: Editor;
  filing: DocFiling;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: () => void;
}) {
  const { notify } = useShell();
  // As selected when the dialog opened.
  const [picked] = useState(() => {
    const names = [
      { key: "Client.Name", name: filing.client.name },
      ...(filing.matter
        ? [
            { key: "Matter.Name", name: filing.matter.title },
            { key: "Matter.Number", name: filing.matter.number },
          ]
        : []),
    ];
    return { blocks: clauseFromDocs(selectedBlocks(editor.state)), names };
  });
  // The names that stay as they were typed: a matter's name can be a word of the clause's own.
  const [asTyped, setAsTyped] = useState<readonly string[]>([]);
  const { blocks, found } = useMemo(
    () => namesToFields(picked.blocks, picked.names.filter((n) => !asTyped.includes(n.key))),
    [picked, asTyped],
  );
  const [title, setTitle] = useState(() => {
    // Its heading, or a first line short enough to be a name.
    const first = clauseLines(blocks)[0];
    const text = first?.text.replace(/\s+/g, " ").trim() ?? "";
    return first && (first.kind === "heading" || text.length <= 60) ? text.slice(0, TITLE_MAX) : "";
  });
  const [category, setCategory] = useState<ClauseCategory>("general");
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      id={SAVE_FORM}
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!title.trim()) {
          setProblem("Give the clause a title.");
          return;
        }
        onBusy(true);
        let result: Awaited<ReturnType<typeof saveAsClause>>;
        try {
          result = await saveAsClause({ title: title.trim(), category, text: JSON.stringify(blocks), schema: DOC_SCHEMA });
        } catch {
          result = { error: "failed" };
        }
        onBusy(false);
        if ("error" in result) {
          setProblem(PROBLEMS[result.error]);
          return;
        }
        notify(`Saved “${title.trim()}” to the clause library`);
        onSaved();
      }}
    >
      <Field label="Title" error={problem}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            maxLength={TITLE_MAX}
            value={title}
            autoFocus
            onChange={(e) => {
              setTitle(e.target.value);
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
            onValueChange={(v) => setCategory(v as ClauseCategory)}
            options={CLAUSE_CATEGORIES.map((c) => ({ value: c, label: CLAUSE_CATEGORY_LABELS[c] }))}
          />
        )}
      </Field>
      <div role="region" aria-label="What's saved" className="scroll-quiet max-h-52 overflow-y-auto rounded-md border border-line bg-surface px-4 py-3" tabIndex={0}>
        <ClauseLines blocks={blocks} />
      </div>
      {picked.names
        .filter((n) => found.includes(n.key) || asTyped.includes(n.key))
        .map((n) => (
          <Choice key={n.key} checked={!asTyped.includes(n.key)} onChange={(field) => setAsTyped((keys) => (field ? keys.filter((k) => k !== n.key) : [...keys, n.key]))}>
            Use a merge field for the {mergeFieldLabel(n.key).toLowerCase()}, “{n.name}”
          </Choice>
        ))}
    </form>
  );
}
