"use client";

import { FilePlus2, FileText, ListPlus, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import {
  addReviewDocuments,
  addReviewQuestion,
  listAddableRecords,
  renameReviewTable,
  saveReviewCell,
} from "@/app/(paper)/(app)/review-tables/actions";
import { cn } from "@/lib/cn";
import {
  ANSWER_TYPE_LABELS,
  ANSWER_TYPES,
  answerProblem,
  formatAnswer,
  formatMoment,
  type AnswerType,
} from "@/lib/review-tables";
import type { AddableRecord, ReviewCell, ReviewDocument, ReviewQuestion, ReviewTable } from "@/server/review-tables/queries";
import { Badge, Button, Callout, Checkbox, Dialog, EmptyState, Field, FOCUS_RING, fieldClass, Input, Select, Spinner, Textarea } from "../ui";

const cellKey = (rowId: string, columnId: string) => `${rowId}:${columnId}`;

/** Puts the keyboard back on a cell's button once its editor closes. */
function focusCell(key: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${key}"]`)?.focus());
}

/**
 * One review table: a row per document, a column per question, each cell answered by hand. A cell opens an editor
 * fitted to its question (text, yes or no, date, number, choice); Enter or leaving the cell saves, Escape cancels.
 * The answer comes back as the database kept it, with who answered it and when.
 */
export function ReviewTableGrid({ table, timeZone }: { table: ReviewTable; timeZone: string }) {
  const readOnly = table.matterDeleted;
  // Answers saved on this page since it loaded; a cleared cell is null. The server's copy fills in the rest.
  const [saved, setSaved] = useState<Map<string, ReviewCell | null>>(() => new Map());
  const [editing, setEditing] = useState<string | null>(null);
  const loaded = useMemo(() => new Map(table.cells.map((c) => [cellKey(c.rowId, c.columnId), c])), [table.cells]);
  const cellAt = (k: string) => (saved.has(k) ? saved.get(k)! : (loaded.get(k) ?? null));
  const answered = table.documents.length * table.questions.length === 0
    ? 0
    : table.documents.reduce((n, d) => n + table.questions.filter((q) => cellAt(cellKey(d.id, q.id))).length, 0);

  return (
    <div className="flex w-full flex-col gap-4 px-4 py-6 md:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="mr-auto text-sm text-muted">
          <Link href={`/matters/${table.matterId}`} className={`rounded-sm text-ink-2 underline underline-offset-2 ${FOCUS_RING}`}>
            {table.matterLabel}
          </Link>
          {` · ${table.documents.length} ${table.documents.length === 1 ? "document" : "documents"} · ${table.questions.length} ${
            table.questions.length === 1 ? "question" : "questions"
          } · ${answered} answered`}
        </p>
        {readOnly ? null : (
          <>
            <RenameTable table={table} />
            <AddQuestion tableId={table.id} />
            <AddDocuments table={table} />
          </>
        )}
      </div>
      {readOnly ? <Callout tone="warn">This matter was deleted. The table reads as it was; nothing new can be added.</Callout> : null}

      {table.documents.length === 0 || table.questions.length === 0 ? (
        <EmptyState title={table.questions.length === 0 ? "Add a question" : "Add documents"}>
          {table.questions.length === 0 && table.documents.length === 0
            ? "Add the questions to ask, then the matter's records to ask them of. Each document is a row, each question a column."
            : table.questions.length === 0
              ? "Each question is a column, asked of every document."
              : "Each of the matter's records you add is a row."}
        </EmptyState>
      ) : (
        <div
          role="region"
          aria-label={`${table.name}, scrolls sideways`}
          tabIndex={0}
          className={`scroll-quiet overflow-x-auto rounded-md border border-line ${FOCUS_RING}`}
        >
          <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
            <caption className="sr-only">{table.name}</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-[2] min-w-56 border-r border-b border-line bg-paper px-3 py-2 text-left text-xs font-medium text-muted"
                >
                  Document
                </th>
                {table.questions.map((q) => (
                  <th key={q.id} scope="col" className="min-w-56 max-w-80 border-b border-line bg-paper px-3 py-2 text-left align-bottom font-medium">
                    <span className="block text-sm text-ink">{q.question}</span>
                    <span className="block text-xs font-normal text-muted">
                      {ANSWER_TYPE_LABELS[q.answerType]}
                      {q.choices ? `: ${q.choices.join(", ")}` : ""}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.documents.map((d) => (
                <tr key={d.id}>
                  <th scope="row" className="sticky left-0 z-[1] border-r border-b border-line bg-paper px-3 py-2 text-left align-top font-medium text-ink">
                    <span className="flex items-start gap-2">
                      <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
                      <span className="min-w-0">
                        <span className="block break-words">{d.name}</span>
                        {d.removed ? <Badge tone="neutral">Removed from the matter</Badge> : null}
                      </span>
                    </span>
                  </th>
                  {table.questions.map((q) => {
                    const k = cellKey(d.id, q.id);
                    return (
                      <td key={q.id} className="border-b border-line p-0 align-top">
                        {editing === k ? (
                          <CellEditor
                            question={q}
                            document={d}
                            initial={cellAt(k)?.answer ?? ""}
                            onDone={(cell) => {
                              if (cell !== undefined) setSaved((m) => new Map(m).set(k, cell));
                              setEditing(null);
                              focusCell(k);
                            }}
                          />
                        ) : (
                          <CellView
                            cellId={k}
                            question={q}
                            document={d}
                            cell={cellAt(k)}
                            timeZone={timeZone}
                            readOnly={readOnly}
                            onEdit={() => setEditing(k)}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CellView({
  cellId,
  question,
  document,
  cell,
  timeZone,
  readOnly,
  onEdit,
}: {
  cellId: string;
  question: ReviewQuestion;
  document: ReviewDocument;
  cell: ReviewCell | null;
  timeZone: string;
  readOnly: boolean;
  onEdit: () => void;
}) {
  const shown = cell ? formatAnswer(question.answerType, cell.answer) : null;
  const by = cell ? `Answered by ${cell.answeredByName}, ${formatMoment(cell.answeredAt, timeZone)}` : null;
  const content = (
    <>
      {/* Where the cell is, for a screen reader; the name then reads on with what's shown. */}
      <span className="sr-only">{`${question.question}, ${document.name}: `}</span>
      <span className={cn("block whitespace-pre-wrap break-words", !shown && "text-muted")}>{shown ?? (readOnly ? "No answer" : "Add answer")}</span>
      {by ? <span className="mt-0.5 block text-xs text-muted">{by}</span> : null}
    </>
  );
  if (readOnly) return <div className="px-3 py-2">{content}</div>;
  return (
    <button
      type="button"
      data-cell={cellId}
      onClick={onEdit}
      className={`block min-h-14 w-full px-3 py-2 text-left hover:bg-surface/70 ${FOCUS_RING} focus-visible:relative`}
    >
      {content}
    </button>
  );
}

/** A cell's editor. `onDone(cell)` with the saved cell (null when cleared), or with nothing when cancelled. */
function CellEditor({
  question,
  document,
  initial,
  onDone,
}: {
  question: ReviewQuestion;
  document: ReviewDocument;
  initial: string;
  onDone: (cell?: ReviewCell | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Enter and then leaving the cell would send the same answer twice; a refusal keeps the editor open.
  const sending = useRef(false);
  const label = `${question.question}, ${document.name}`;
  const errorId = `${question.id}-${document.id}-error`;

  const save = (next: string) => {
    if (sending.current) return;
    if (next.trim() === initial.trim()) return onDone();
    const problem = answerProblem(question.answerType, next, question.choices);
    if (problem) return setError(problem);
    sending.current = true;
    start(async () => {
      const r = await saveReviewCell(document.id, question.id, next);
      sending.current = false;
      if (!r.ok) return setError(r.message);
      onDone(r.cell);
    });
  };
  const keys = (e: React.KeyboardEvent, multiline = false) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onDone();
    } else if (e.key === "Enter" && !(multiline && e.shiftKey)) {
      e.preventDefault();
      save(value);
    }
  };
  const common = {
    "aria-label": label,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    autoFocus: true,
    disabled: pending,
  } as const;

  let control: React.ReactNode;
  const type: AnswerType = question.answerType;
  if (type === "yes_no" || type === "choice") {
    const options = type === "yes_no" ? [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] : (question.choices ?? []).map((c) => ({ value: c, label: c }));
    control = (
      <select
        {...common}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          save(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          }
        }}
        // Leaving without a change closes it; a change is saving, and closes it when saved (or shows why not).
        onBlur={() => !sending.current && value === initial && onDone()}
        className={cn(fieldClass, "h-8 px-2")}
      >
        <option value="">No answer</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (type === "text") {
    control = (
      <Textarea {...common} value={value} rows={3} maxLength={5000} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => keys(e, true)} onBlur={() => save(value)} />
    );
  } else {
    control = (
      <Input
        {...common}
        type={type === "date" ? "date" : "text"}
        inputMode={type === "number" ? "decimal" : undefined}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => keys(e)}
        onBlur={() => save(value)}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1 p-1.5">
      {control}
      {pending ? (
        <span className="flex items-center gap-1 text-xs text-muted" role="status">
          <Spinner /> Saving
        </span>
      ) : null}
      {error ? (
        <span id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function RenameTable({ table }: { table: ReviewTable }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(table.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setError(null);
        if (o) setName(table.name);
      }}
      trigger={
        <Button variant="ghost" size="sm">
          <Pencil aria-hidden />
          Rename
        </Button>
      }
      title="Rename table"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await renameReviewTable(table.id, name);
            if (!r.ok) return setError(r.message);
            setOpen(false);
            router.refresh();
          });
        }}
      >
        <Field label="Name" error={error}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} aria-describedby={describedBy} invalid={invalid} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !name.trim()}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AddQuestion({ tableId }: { tableId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [answerType, setAnswerType] = useState<AnswerType>("text");
  const [choices, setChoices] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const reset = () => {
    setQuestion("");
    setAnswerType("text");
    setChoices("");
    setError(null);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
      trigger={
        <Button size="sm">
          <ListPlus aria-hidden />
          Add question
        </Button>
      }
      title="Add a question"
      description="It becomes a column, asked of every document in the table."
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const list = answerType === "choice" ? choices.split("\n").map((c) => c.trim()).filter(Boolean) : null;
            const r = await addReviewQuestion(tableId, { question, answerType, choices: list });
            if (!r.ok) return setError(r.message);
            setOpen(false);
            reset();
            router.refresh();
          });
        }}
      >
        <Field label="Question">
          {({ id, describedBy }) => (
            <Textarea id={id} aria-describedby={describedBy} value={question} maxLength={1000} rows={2} onChange={(e) => setQuestion(e.target.value)} />
          )}
        </Field>
        <Field label="Answer type">
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={answerType}
              onValueChange={(v) => setAnswerType(v as AnswerType)}
              options={ANSWER_TYPES.map((t) => ({ value: t, label: ANSWER_TYPE_LABELS[t] }))}
            />
          )}
        </Field>
        {answerType === "choice" ? (
          <Field label="Choices" hint="One per line, up to 50.">
            {({ id, describedBy }) => (
              <Textarea id={id} aria-describedby={describedBy} value={choices} rows={4} onChange={(e) => setChoices(e.target.value)} />
            )}
          </Field>
        ) : null}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !question.trim() || (answerType === "choice" && !choices.trim())}>
            Add question
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AddDocuments({ table }: { table: ReviewTable }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<AddableRecord[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = () => {
    setRecords(null);
    setChosen(new Set());
    setError(null);
    start(async () => {
      const r = await listAddableRecords(table.id);
      if (!r.ok) return setError(r.message);
      setRecords(r.records);
    });
  };
  const toggle = (id: string, on: boolean) =>
    setChosen((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const all = records !== null && records.length > 0 && chosen.size === records.length;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) load();
      }}
      trigger={
        <Button size="sm" variant="primary">
          <FilePlus2 aria-hidden />
          Add documents
        </Button>
      }
      title="Add documents"
      description="Each record you add becomes a row, as it is now."
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const order = (records ?? []).filter((r) => chosen.has(r.id)).map((r) => r.id);
            const r = await addReviewDocuments(table.id, order);
            if (!r.ok) return setError(r.message);
            setOpen(false);
            router.refresh();
          });
        }}
      >
        {records === null && !error ? (
          <p className="flex items-center gap-2 text-sm text-muted" role="status">
            <Spinner /> Loading the matter&apos;s records
          </p>
        ) : records && records.length === 0 ? (
          <p className="text-sm text-ink-2">
            {table.documents.length > 0 ? "Every record on this matter is already in the table." : "This matter has no records yet."}{" "}
            <Link href={`/matters/${table.matterId}`} className={`rounded-sm text-cta-ink hover:underline ${FOCUS_RING}`}>
              Add records on the matter
            </Link>
          </p>
        ) : records ? (
          <fieldset className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            <legend className="sr-only">Records on {table.matterLabel}</legend>
            <label className="flex items-center gap-2 rounded-sm px-1 py-1.5 text-sm font-medium text-ink">
              <Checkbox
                checked={all ? true : chosen.size > 0 ? "indeterminate" : false}
                onCheckedChange={(c) => setChosen(c === true ? new Set(records.map((r) => r.id)) : new Set())}
              />
              Select all
            </label>
            {records.map((r) => (
              <label key={r.id} className="flex items-center gap-2 rounded-sm px-1 py-1.5 text-sm text-ink hover:bg-surface">
                <Checkbox checked={chosen.has(r.id)} onCheckedChange={(c) => toggle(r.id, c === true)} />
                <FileText aria-hidden className="size-4 shrink-0 text-icon" />
                <span className="min-w-0 break-words">{r.name}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || chosen.size === 0}>
            {chosen.size > 1 ? `Add ${chosen.size} documents` : "Add document"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
