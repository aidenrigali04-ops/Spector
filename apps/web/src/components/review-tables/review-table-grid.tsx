"use client";

import { Download, FilePlus2, FileText, ListPlus, MoreHorizontal, Pencil } from "lucide-react";
import { printedMark, typedMark } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  acceptReviewSuggestion,
  addReviewDocuments,
  addReviewQuestion,
  decideReviewCell,
  editReviewQuestion,
  excludeReviewRow,
  linkReviewSource,
  listAddableRecords,
  listKeptAnswers,
  listSourcePages,
  renameReviewTable,
  saveReviewCell,
} from "@/app/(paper)/(app)/review-tables/actions";
import { cn } from "@/lib/cn";
import { openCells, type OpenCells } from "@/lib/review-fill";
import {
  ANSWER_TYPE_LABELS,
  ANSWER_TYPES,
  answerProblem,
  formatAnswer,
  formatMoment,
  REVIEW_STATUS_LABELS,
  reviewStatus,
  sourceHref,
  type AnswerType,
} from "@/lib/review-tables";
import type { AddableRecord, EarlierAnswer, KeptAnswer, ReviewCell, ReviewDocument, ReviewQuestion, ReviewTable, SourcePage } from "@/server/review-tables/queries";
import type { ReviewSuggestion } from "@/server/review-tables/suggestions";
import { SpectorMark } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  FOCUS_RING,
  fieldClass,
  IconButton,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Select,
  Spinner,
  Textarea,
} from "../ui";
import { AskCell, CellAsked, cellKey, FillBar, SuggestionView, useTableFill, type TableFill } from "./table-fill";

/**
 * Puts the keyboard back on a cell's button once its editor closes, or its suggestion is settled. Asked together with
 * what changes the cell, so it waits for the cell as it's then drawn: the button that was there may be gone.
 */
function useFocusCell(): (key: string) => void {
  const [cell, setCell] = useState<{ key: string } | null>(null);
  useEffect(() => {
    if (!cell) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cell="${cell.key}"]`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [cell]);
  return (key) => setCell({ key });
}

/**
 * One review table: a row per document, a column per question, each cell answered by hand, or by accepting what Spector
 * suggests for it. A cell opens an editor
 * fitted to its question (text, yes or no, date, number, choice); Enter or leaving the cell saves, Escape cancels.
 * The answer comes back as the database kept it, with who answered it and when.
 */
export function ReviewTableGrid({
  table,
  timeZone,
  suggestions = null,
  viewOnly = false,
}: {
  table: ReviewTable;
  /** What Spector suggests for the empty cells; null where Fill with Spector is off. */
  suggestions?: ReviewSuggestion[] | null;
  timeZone: string;
  /** The matter was shared with the reader to look at: the page says so above the table. */
  viewOnly?: boolean;
}) {
  const readOnly = table.matterDeleted || viewOnly;
  const { notify } = useShell();
  const focusCell = useFocusCell();
  // Only for those who can answer: a suggestion isn't something the table says.
  const fill = useTableFill(table.id, readOnly ? null : suggestions);
  // Answers saved on this page since it loaded; a cleared cell is null. The server's copy fills in the rest.
  const [saved, setSaved] = useState<Map<string, ReviewCell | null>>(() => new Map());
  const [editing, setEditing] = useState<string | null>(null);
  const loaded = useMemo(() => new Map(table.cells.map((c) => [cellKey(c.rowId, c.columnId), c])), [table.cells]);
  const cellAt = (k: string) => (saved.has(k) ? saved.get(k)! : (loaded.get(k) ?? null));
  const earlier = useMemo(() => new Map(table.earlier.map((e) => [cellKey(e.rowId, e.columnId), e])), [table.earlier]);
  // An excluded document's answers stay in the table, but they aren't part of what the table has answered.
  const excluded = table.documents.filter((d) => d.excluded).length;
  const answered = table.documents.reduce((n, d) => (d.excluded ? n : n + table.questions.filter((q) => cellAt(cellKey(d.id, q.id))).length), 0);
  const toCheck = (d: ReviewDocument, q: ReviewQuestion) => {
    const s = fill && !d.excluded && !d.removed && !cellAt(cellKey(d.id, q.id)) ? fill.suggestionAt(cellKey(d.id, q.id)) : null;
    return s?.status === "suggested" ? s : null;
  };
  const waiting = fill ? table.documents.reduce((n, d) => n + table.questions.filter((q) => toCheck(d, q)).length, 0) : 0;
  const openIn = (documents: ReviewDocument[], questions: ReviewQuestion[]) =>
    openCells(documents, questions, (row, column) => cellAt(cellKey(row, column)) !== null, (row, column) => fill?.suggestionAt(cellKey(row, column)) ?? null);
  const every = fill ? openIn(table.documents, table.questions) : null;

  return (
    <div className="flex w-full flex-col gap-4 px-4 py-6 md:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
          <Link href={`/matters/${table.matterId}`} className={`rounded-sm text-ink-2 underline underline-offset-2 ${FOCUS_RING}`}>
            {table.matterLabel}
          </Link>
          {` · ${table.documents.length} ${table.documents.length === 1 ? "document" : "documents"}${excluded ? ` (${excluded} excluded)` : ""} · ${table.questions.length} ${
            table.questions.length === 1 ? "question" : "questions"
          } · ${answered} answered${waiting ? ` · ${waiting} ${waiting === 1 ? "suggestion" : "suggestions"} to check` : ""}`}
        </p>
        {table.documents.length > 0 && table.questions.length > 0 ? <ExportTable tableId={table.id} /> : null}
        {readOnly ? null : (
          <>
            {fill && every?.asks.length ? (
              <Button size="sm" disabled={fill.pressed?.running} onClick={() => fill.ask("Every empty cell", every)}>
                <SpectorMark size={14} />
                Fill empty cells
              </Button>
            ) : null}
            <RenameTable table={table} />
            <AddQuestion tableId={table.id} />
            <AddDocuments table={table} />
          </>
        )}
      </div>
      {table.matterDeleted ? <Callout tone="warn">This matter was deleted. The table reads as it was; nothing new can be added.</Callout> : null}
      {fill ? <FillBar fill={fill} /> : null}

      {table.documents.length === 0 || table.questions.length === 0 ? (
        <EmptyState title={readOnly ? "Nothing to read yet" : table.questions.length === 0 ? "Add a question" : "Add documents"}>
          {readOnly
            ? "This table has no questions or no documents."
            : table.questions.length === 0 && table.documents.length === 0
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
                    <span className="flex items-start gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-ink">{q.question}</span>
                        <span className="block text-xs font-normal text-muted">
                          {ANSWER_TYPE_LABELS[q.answerType]}
                          {q.choices ? `: ${q.choices.join(", ")}` : ""}
                          {q.version > 1 ? ` · Version ${q.version}` : ""}
                        </span>
                      </span>
                      {readOnly && q.history.length === 0 ? null : (
                        <QuestionActions question={q} timeZone={timeZone} readOnly={readOnly} fill={fill && table.documents.length ? { fill, open: openIn(table.documents, [q]) } : null} />
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.documents.map((d) => {
                const rowReadOnly = readOnly || d.excluded !== null;
                return (
                  <tr key={d.id} className={d.excluded ? "bg-surface/60" : undefined}>
                    <th scope="row" className="sticky left-0 z-[1] border-r border-b border-line bg-paper px-3 py-2 text-left align-top font-medium text-ink">
                      <span className="flex items-start gap-2">
                        <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
                        <span className="min-w-0 flex-1">
                          <Link
                            href={`/matters/${table.matterId}/records/${d.fileId}`}
                            className={`block rounded-sm break-words hover:underline ${FOCUS_RING}`}
                          >
                            {d.name}
                          </Link>
                          {d.removed ? <Badge tone="neutral">Removed from the matter</Badge> : null}
                          {d.excluded ? (
                            <span className="mt-1 block text-xs font-normal text-muted">
                              <Badge tone="warn">Excluded</Badge> {d.excluded.reason}{" "}
                              <span className="block">{`${d.excluded.byName}, ${formatMoment(d.excluded.at, timeZone)}`}</span>
                            </span>
                          ) : null}
                        </span>
                        {readOnly ? null : <RowActions document={d} fill={fill && !rowReadOnly && !d.removed ? { fill, open: openIn([d], table.questions) } : null} />}
                      </span>
                    </th>
                    {table.questions.map((q) => {
                      const k = cellKey(d.id, q.id);
                      const suggestion = toCheck(d, q);
                      /** A suggestion became this cell's answer, or somebody had answered it first. */
                      const settled = (cell: ReviewCell | null, taken: boolean) => {
                        setSaved((m) => new Map(m).set(k, cell));
                        fill?.settle(k, null);
                        if (taken && cell) notify(`${cell.answeredByName} answered this first, so their answer stays.`);
                        focusCell(k);
                      };
                      return (
                        <td key={q.id} className="border-b border-line p-0 align-top">
                          {editing === k ? (
                            <CellEditor
                              question={q}
                              document={d}
                              initial={cellAt(k)?.answer ?? ""}
                              suggested={cellAt(k) ? null : (suggestion?.answer ?? carriedAnswer(q, earlier.get(k)))}
                              onSave={
                                suggestion
                                  ? async (answer) => {
                                      const r = await acceptReviewSuggestion(suggestion.id, answer);
                                      if (r.ok) settled(r.cell, r.taken);
                                      return r;
                                    }
                                  : undefined
                              }
                              onDone={(cell) => {
                                if (cell !== undefined) setSaved((m) => new Map(m).set(k, cell));
                                setEditing(null);
                                focusCell(k);
                              }}
                            />
                          ) : fill && suggestion ? (
                            <SuggestionView
                              fill={fill}
                              cellId={k}
                              question={q}
                              document={d}
                              matterId={table.matterId}
                              suggestion={suggestion}
                              onAccepted={settled}
                              onChange={() => setEditing(k)}
                              onSettled={() => focusCell(k)}
                            />
                          ) : (
                            <CellView
                              cellId={k}
                              matterId={table.matterId}
                              question={q}
                              document={d}
                              cell={cellAt(k)}
                              earlier={earlier.get(k) ?? null}
                              timeZone={timeZone}
                              readOnly={rowReadOnly}
                              fill={rowReadOnly ? null : fill}
                              onEdit={() => setEditing(k)}
                              onChange={(cell) => setSaved((m) => new Map(m).set(k, cell))}
                              onSettled={() => focusCell(k)}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CellView({
  cellId,
  matterId,
  question,
  document,
  cell,
  earlier,
  timeZone,
  readOnly,
  fill,
  onEdit,
  onChange,
  onSettled,
}: {
  cellId: string;
  matterId: string;
  question: ReviewQuestion;
  document: ReviewDocument;
  cell: ReviewCell | null;
  earlier: EarlierAnswer | null;
  timeZone: string;
  readOnly: boolean;
  /** Fill with Spector, where it's on and this cell can be answered. */
  fill: TableFill | null;
  onEdit: () => void;
  onChange: (cell: ReviewCell) => void;
  /** Puts the keyboard back on the cell. */
  onSettled: () => void;
}) {
  const shown = cell ? formatAnswer(question.answerType, cell.answer) : null;
  const by = cell ? `Answered by ${cell.answeredByName}, ${formatMoment(cell.answeredAt, timeZone)}` : null;
  const content = (
    <>
      {/* Where the cell is, for a screen reader; the name then reads on with what's shown. */}
      <span className="sr-only">{`${question.question}, ${document.name}: `}</span>
      <span className={cn("block whitespace-pre-wrap break-words", !shown && "text-muted")}>
        {shown ?? (readOnly ? "No answer" : "Add answer")}
      </span>
      {by ? <span className="mt-0.5 block text-xs text-muted">{by}</span> : null}
      {/* Where an accepted answer began, and what Spector said if it was changed. */}
      {cell?.began ? (
        <span className="block text-xs break-words text-muted">
          {`Started as Spector's suggestion${cell.began.answer === cell.answer ? "" : `: ${formatAnswer(question.answerType, cell.began.answer)}`}`}
        </span>
      ) : null}
      {/* The answer given under the question's earlier wording: shown, never counted as an answer to this one. */}
      {!cell && earlier ? (
        <span className="mt-0.5 block text-xs break-words text-muted">
          {`Version ${earlier.version} answer: ${formatAnswer(earlier.answerType, earlier.answer)} (${earlier.answeredByName})`}
        </span>
      ) : null}
    </>
  );
  const source = cell?.source ?? null;
  const review = cell?.review ?? null;
  const status = cell ? reviewStatus(cell) : null;
  const where = `${question.question}, ${document.name}`;
  // Never asked, or nothing said of it: the way to ask is a button over the cell. Else it's with what came of asking.
  const unasked = fill && !cell && !document.removed && !fill.readingAt(cellId) && !fill.leftAt(cellId) && !fill.suggestionAt(cellId);
  return (
    <div className="group/cell relative flex min-h-14 flex-col">
      {readOnly ? (
        <div className="px-3 py-2">{content}</div>
      ) : (
        <button
          type="button"
          data-cell={cellId}
          onClick={onEdit}
          className={`block w-full flex-1 px-3 py-2 text-left hover:bg-surface/70 ${FOCUS_RING} focus-visible:relative`}
        >
          {content}
        </button>
      )}
      {unasked ? <AskCell where={where} onAsk={() => fill.askCell(document.id, question)} /> : null}
      {fill && !cell && !document.removed ? <CellAsked fill={fill} cellId={cellId} question={question} document={document} onSettled={onSettled} /> : null}
      {cell ? (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2 text-xs">
          {source ? (
            <Link
              // The reading is named while the passage still reads as linked, so the viewer marks it on a corrected page too;
              // a changed source names none past the first, and the viewer says the text changed, marking nothing wrong.
              href={sourceHref(matterId, document.fileId, source)}
              title={`“${source.quote}” · linked by ${source.linkedByName}, ${formatMoment(source.linkedAt, timeZone)}`}
              className={`rounded-sm text-cta-ink underline underline-offset-2 ${FOCUS_RING}`}
            >
              Source p. {source.pageNo}{printedMark(source.pageNo, source.printedPage)}{typedMark(source.typed)}
            </Link>
          ) : null}
          {source?.stale ? <Badge tone="warn">Source changed</Badge> : null}
          {review ? (
            <>
              {/* A review of a passage that no longer reads so is "Review again": never a green "Reviewed" beside it. */}
              <Badge tone={status === "reviewed" ? "ok" : "warn"}>{status ? REVIEW_STATUS_LABELS[status] : null}</Badge>
              <span className="order-last basis-full break-words text-muted">
                {`${review.decision === "reviewed" ? "Reviewed" : "Marked"} by ${review.byName}, ${formatMoment(review.at, timeZone)}${review.reason ? ` · ${review.reason}` : ""}`}
              </span>
            </>
          ) : null}
          {readOnly ? null : <CellActions question={question} document={document} cell={cell} onChange={onChange} />}
        </div>
      ) : null}
    </div>
  );
}

/** A cell's menu: link or unlink its source, and record a review decision. */
function CellActions({
  question,
  document,
  cell,
  onChange,
}: {
  question: ReviewQuestion;
  document: ReviewDocument;
  cell: ReviewCell;
  onChange: (cell: ReviewCell) => void;
}) {
  const [picking, setPicking] = useState(false);
  // The record's pages, loaded when the picker opens: null while loading, or why they couldn't be.
  const [pages, setPages] = useState<SourcePage[] | string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const openPicker = () => {
    setPicking(true);
    setPages(null);
    start(async () => {
      const r = await listSourcePages(cell.rowId);
      setPages(r.ok ? r.pages : r.message);
    });
  };
  const where = `${question.question}, ${document.name}`;
  // A changed source keeps the cell at "Review again" whatever is decided, so the way on is the source, not a decision.
  const stale = cell.source?.stale ?? false;
  const act = (run: () => Promise<{ ok: true; cell: ReviewCell } | { ok: false; message: string }>) =>
    start(async () => {
      setError(null);
      const r = await run();
      if (!r.ok) return setError(r.message);
      onChange(r.cell);
    });
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={`Actions for ${where}`} size="sm" className="ml-auto">
            <MoreHorizontal />
          </IconButton>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={openPicker}>
            {stale ? (
              <span className="flex flex-col py-1">
                Link the source again…
                <span className="text-xs text-muted">Its text changed. Mark this reviewed after that.</span>
              </span>
            ) : cell.source ? (
              "Change source…"
            ) : (
              "Link a source…"
            )}
          </MenuItem>
          {cell.source ? <MenuItem onSelect={() => act(() => linkReviewSource(cell.rowId, cell.columnId, null))}>Unlink source</MenuItem> : null}
          <MenuSeparator />
          {stale ? null : (
            <MenuItem onSelect={() => act(() => decideReviewCell(cell.rowId, cell.columnId, "reviewed", cell.seen))}>Mark reviewed</MenuItem>
          )}
          <MenuItem onSelect={() => act(() => decideReviewCell(cell.rowId, cell.columnId, "needs_review", cell.seen))}>Mark needs review</MenuItem>
        </MenuContent>
      </Menu>
      {error ? (
        <span role="alert" className="basis-full text-danger">
          {error}
        </span>
      ) : null}
      {picking ? (
        <SourcePicker
          where={where}
          cell={cell}
          loaded={pages}
          onClose={() => setPicking(false)}
          onLinked={(c) => {
            setPicking(false);
            onChange(c);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Links a passage: choose a page of the row's record, select the passage in its text (mouse, or Shift and the arrow
 * keys), and link it. The span is counted as the Records viewer counts it, so the link opens on the passage.
 */
function SourcePicker({
  where,
  cell,
  loaded,
  onClose,
  onLinked,
}: {
  where: string;
  cell: ReviewCell;
  loaded: SourcePage[] | string | null;
  onClose: () => void;
  onLinked: (cell: ReviewCell) => void;
}) {
  const pages = Array.isArray(loaded) ? loaded : null;
  // The page chosen; until one is, the source's own page, else the first.
  const [chosen, setChosen] = useState<string | null>(null);
  const [span, setSpan] = useState<{ start: number; end: number } | null>(null);
  const [failure, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const error = failure ?? (typeof loaded === "string" ? loaded : null);
  const pageId = chosen ?? (pages?.find((p) => p.pageNo === cell.source?.pageNo) ?? pages?.[0])?.id ?? "";
  const page = pages?.find((p) => p.id === pageId) ?? null;
  const selected = page && span ? page.text.slice(span.start, span.end) : "";
  const pick = (el: HTMLTextAreaElement) => {
    const { selectionStart: a, selectionEnd: b } = el;
    setSpan(b > a ? { start: a, end: b } : null);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Link a source" description={where} width={640}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!page || !span) return setError("Select the passage on the page.");
          start(async () => {
            const r = await linkReviewSource(cell.rowId, cell.columnId, { pageId: page.id, ...span, quote: selected });
            if (!r.ok) return setError(r.message);
            onLinked(r.cell);
          });
        }}
      >
        {pages === null && !error ? (
          <p className="flex items-center gap-2 text-sm text-muted" role="status">
            <Spinner /> Loading the record&apos;s pages
          </p>
        ) : pages && pages.length === 0 ? (
          <p className="text-sm text-ink-2">This record has no pages with text yet. Its pages are read after it is added.</p>
        ) : pages ? (
          <>
            <Field label="Page">
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={pageId}
                  onValueChange={(v) => {
                    setChosen(v);
                    setSpan(null);
                  }}
                  options={pages.map((p) => ({ value: p.id, label: `Page ${p.pageNo}${typedMark(p.typed)}` }))}
                />
              )}
            </Field>
            <Field label="Passage" hint="Select the words that support the answer.">
              {({ id, describedBy }) => (
                <Textarea
                  id={id}
                  aria-describedby={describedBy}
                  readOnly
                  rows={10}
                  value={page?.text ?? ""}
                  onSelect={(e) => pick(e.currentTarget)}
                  onKeyUp={(e) => pick(e.currentTarget)}
                  onMouseUp={(e) => pick(e.currentTarget)}
                />
              )}
            </Field>
            <p className="text-sm text-ink-2" aria-live="polite">
              {selected ? `Selected: “${selected.length > 200 ? `${selected.slice(0, 200)}…` : selected}”` : "Nothing selected yet."}
            </p>
          </>
        ) : null}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !span}>
            Link passage
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Fill with Spector, with what a press would ask for. */
interface FillItem {
  fill: TableFill;
  open: OpenCells;
}
function FillMenuItem({ title, item: { fill, open } }: { title: string; item: FillItem }) {
  return (
    <MenuItem disabled={!open.asks.length || fill.pressed?.running} onSelect={() => fill.ask(title, open)}>
      {open.asks.length ? "Fill with Spector" : "Nothing left to fill"}
    </MenuItem>
  );
}

/** A document's menu: fill its cells, leave it out of the table with a reason, or bring it back. */
function RowActions({ document, fill }: { document: ReviewDocument; fill: FillItem | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const restore = () =>
    start(async () => {
      const r = await excludeReviewRow(document.id, null);
      if (r.ok) router.refresh();
      else setError(r.message);
    });
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={`Actions for ${document.name}`} size="sm">
            <MoreHorizontal />
          </IconButton>
        </MenuTrigger>
        <MenuContent align="end">
          {fill ? <FillMenuItem title={document.name} item={fill} /> : null}
          {document.excluded ? (
            <MenuItem onSelect={restore}>Bring back into review</MenuItem>
          ) : (
            <MenuItem onSelect={() => setOpen(true)}>Exclude from review…</MenuItem>
          )}
        </MenuContent>
      </Menu>
      {error && !open ? (
        <span role="alert" className="text-xs font-normal text-danger">
          {error}
        </span>
      ) : null}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setReason("");
            setError(null);
          }
        }}
        title="Exclude from review"
        description={`${document.name} stays in the table, marked excluded with your reason. You can bring it back.`}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await excludeReviewRow(document.id, reason);
              if (!r.ok) return setError(r.message);
              setOpen(false);
              setReason("");
              router.refresh();
            });
          }}
        >
          <Field label="Reason" error={error}>
            {({ id, describedBy, invalid }) => (
              <Textarea id={id} aria-describedby={describedBy} invalid={invalid} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pending || !reason.trim()}>
              Exclude
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** A cell's editor. `onDone(cell)` with the saved cell (null when cleared), or with nothing when cancelled. */
function CellEditor({
  question,
  document,
  initial,
  suggested,
  onSave,
  onDone,
}: {
  question: ReviewQuestion;
  document: ReviewDocument;
  initial: string;
  /** What Spector suggests, or the earlier version's answer when it still fits the question: the editor starts with it, and nothing is saved until the person confirms. */
  suggested: string | null;
  /** Saves it as something other than an answer by hand: a suggestion the person changed. */
  onSave?: (answer: string) => Promise<{ ok: true; cell: ReviewCell | null } | { ok: false; message: string }>;
  onDone: (cell?: ReviewCell | null) => void;
}) {
  const opened = suggested ?? initial;
  const [value, setValue] = useState(opened);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Enter and then leaving the cell would send the same answer twice; a refusal keeps the editor open.
  const sending = useRef(false);
  const label = `${question.question}, ${document.name}`;
  const errorId = `${question.id}-${document.id}-error`;

  // `chosen` is Enter or a pick from a list. Leaving the cell saves what was typed, but never an earlier version's
  // answer the person didn't touch: that one is theirs only once they confirm it.
  const save = (next: string, chosen = false) => {
    if (sending.current) return;
    if (!chosen && suggested !== null && next === suggested) return onDone();
    if (next.trim() === initial.trim()) return onDone();
    const problem = answerProblem(question.answerType, next, question.choices);
    if (problem) return setError(problem);
    sending.current = true;
    start(async () => {
      const r = await (onSave?.(next) ?? saveReviewCell(document.id, question.id, next));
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
      save(value, true);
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
          save(e.target.value, true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          }
        }}
        // Leaving without a change closes it; a change is saving, and closes it when saved (or shows why not). Going to
        // the button beside it isn't leaving.
        onBlur={(e) => !sending.current && value === opened && !e.currentTarget.parentElement?.contains(e.relatedTarget) && onDone()}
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
      {/* A list saves what is picked, so the option it opened on needs its own way to be confirmed. */}
      {(type === "yes_no" || type === "choice") && suggested !== null && value === suggested && !pending ? (
        <Button
          size="sm"
          className="self-start"
          // The list keeps the keyboard while this is pressed: a browser that doesn't focus a pressed button would close the editor first.
          onMouseDown={(e) => e.preventDefault()}
          onBlur={(e) => !sending.current && !e.currentTarget.parentElement?.contains(e.relatedTarget) && onDone()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onDone();
            }
          }}
          onClick={() => save(suggested, true)}
        >
          {`Answer ${formatAnswer(type, suggested)}`}
        </Button>
      ) : null}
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

/** An earlier version's answer to start the editor with, when it still fits the question as asked now. */
function carriedAnswer(question: ReviewQuestion, earlier: EarlierAnswer | undefined): string | null {
  if (!earlier || earlier.answerType !== question.answerType) return null;
  return answerProblem(question.answerType, earlier.answer, question.choices) === null ? earlier.answer : null;
}

/** The table as a file: CSV or Excel, with each answer's review state and source. */
function ExportTable({ tableId }: { tableId: string }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm">
          <Download aria-hidden />
          Export
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem asChild>
          <a href={`/api/review-tables/${tableId}/export?format=xlsx`} download>
            Excel (.xlsx)
          </a>
        </MenuItem>
        <MenuItem asChild>
          <a href={`/api/review-tables/${tableId}/export?format=csv`} download>
            CSV (.csv)
          </a>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** A question's menu: change it by a new version, and read its earlier versions. */
function QuestionActions({
  question,
  timeZone,
  readOnly,
  fill,
}: {
  question: ReviewQuestion;
  timeZone: string;
  readOnly: boolean;
  /** Null where it's off. */
  fill: FillItem | null;
}) {
  const [open, setOpen] = useState<"edit" | "history" | null>(null);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={`Actions for the question: ${question.question}`} size="sm">
            <MoreHorizontal />
          </IconButton>
        </MenuTrigger>
        <MenuContent align="end">
          {fill ? <FillMenuItem title={question.question} item={fill} /> : null}
          {readOnly ? null : <MenuItem onSelect={() => setOpen("edit")}>Edit question…</MenuItem>}
          {question.history.length > 0 ? <MenuItem onSelect={() => setOpen("history")}>Earlier versions…</MenuItem> : null}
        </MenuContent>
      </Menu>
      {open === "edit" ? <EditQuestion question={question} onClose={() => setOpen(null)} /> : null}
      {open === "history" ? <QuestionHistory question={question} timeZone={timeZone} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** A question's versions, newest first, each earlier one with the answers kept under it. */
function QuestionHistory({ question, timeZone, onClose }: { question: ReviewQuestion; timeZone: string; onClose: () => void }) {
  // The kept answers are read when the history opens: a table doesn't carry them on every load.
  const [kept, setKept] = useState<KeptAnswer[] | string | null>(null);
  useEffect(() => {
    let live = true;
    void listKeptAnswers(question.id).then((r) => live && setKept(r.ok ? r.kept : r.message));
    return () => {
      live = false;
    };
  }, [question.id]);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Earlier versions"
      description="Each earlier wording is kept as it was, with the answers given under it."
      width={560}
    >
      <ol className="flex flex-col gap-3 text-sm">
        {[{ ...question, answers: null }, ...question.history].map((v) => {
          const answers = Array.isArray(kept) ? kept.filter((k) => k.versionId === v.id) : [];
          return (
            <li key={v.id} className="rounded-md border border-line px-3 py-2">
              <span className="block text-xs text-muted">
                {`Version ${v.version}${v.id === question.id ? " (asked now)" : ""} · ${v.writtenByName}, ${formatMoment(v.writtenAt, timeZone)}`}
              </span>
              <span className="block text-ink">{v.question}</span>
              <span className="block text-xs text-muted">
                {ANSWER_TYPE_LABELS[v.answerType]}
                {v.choices ? `: ${v.choices.join(", ")}` : ""}
                {v.answers === null ? "" : ` · ${v.answers} ${v.answers === 1 ? "answer" : "answers"} kept`}
              </span>
              {answers.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1.5 border-t border-line pt-2">
                  {answers.map((k) => {
                    const status = reviewStatus({ review: k.review, source: null });
                    return (
                      <li key={k.rowId}>
                        <span className="block text-xs text-muted">{k.document}</span>
                        <span className="block whitespace-pre-wrap break-words text-ink">{formatAnswer(v.answerType, k.answer)}</span>
                        <span className="block text-xs text-muted">
                          {`Answered by ${k.answeredByName}, ${formatMoment(k.answeredAt, timeZone)} · ${status ? REVIEW_STATUS_LABELS[status] : "Not reviewed"}`}
                          {k.sourcePageNo ? ` · Source p. ${k.sourcePageNo}${typedMark(k.sourceTyped)}` : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
      {kept === null ? (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted">
          <Spinner /> Loading the earlier answers
        </p>
      ) : typeof kept === "string" ? (
        <Callout tone="danger">{kept}</Callout>
      ) : null}
    </Dialog>
  );
}

function EditQuestion({ question: current, onClose }: { question: ReviewQuestion; onClose: () => void }) {
  const router = useRouter();
  const [question, setQuestion] = useState(current.question);
  const [answerType, setAnswerType] = useState<AnswerType>(current.answerType);
  const [choices, setChoices] = useState((current.choices ?? []).join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const list = answerType === "choice" ? choices.split("\n").map((c) => c.trim()).filter(Boolean) : null;
  const same =
    question.trim() === current.question && answerType === current.answerType && (list ?? []).join("\n") === (current.choices ?? []).join("\n");
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit question"
      description="This starts a new version of the question."
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await editReviewQuestion(current.id, { question, answerType, choices: list });
            if (!r.ok) return setError(r.message);
            onClose();
            router.refresh();
          });
        }}
      >
        <Callout tone="info">
          Answers given so far were to the question as it reads now. They are kept under its earlier version, with their sources and reviews, and each
          document shows its earlier answer until it is answered again.
        </Callout>
        <QuestionFields question={question} answerType={answerType} choices={choices} onQuestion={setQuestion} onAnswerType={setAnswerType} onChoices={setChoices} />
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || same || !question.trim() || (answerType === "choice" && !choices.trim())}>
            Save new version
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The fields of a question: its words, its answer type, and its choices when it has them. */
function QuestionFields({
  question,
  answerType,
  choices,
  onQuestion,
  onAnswerType,
  onChoices,
}: {
  question: string;
  answerType: AnswerType;
  choices: string;
  onQuestion: (v: string) => void;
  onAnswerType: (v: AnswerType) => void;
  onChoices: (v: string) => void;
}) {
  return (
    <>
      <Field label="Question">
        {({ id, describedBy }) => (
          <Textarea id={id} aria-describedby={describedBy} value={question} maxLength={1000} rows={2} onChange={(e) => onQuestion(e.target.value)} />
        )}
      </Field>
      <Field label="Answer type">
        {({ id, describedBy }) => (
          <Select
            id={id}
            aria-describedby={describedBy}
            value={answerType}
            onValueChange={(v) => onAnswerType(v as AnswerType)}
            options={ANSWER_TYPES.map((t) => ({ value: t, label: ANSWER_TYPE_LABELS[t] }))}
          />
        )}
      </Field>
      {answerType === "choice" ? (
        <Field label="Choices" hint="One per line, up to 50.">
          {({ id, describedBy }) => (
            <Textarea id={id} aria-describedby={describedBy} value={choices} rows={4} onChange={(e) => onChoices(e.target.value)} />
          )}
        </Field>
      ) : null}
    </>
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
        <QuestionFields question={question} answerType={answerType} choices={choices} onQuestion={setQuestion} onAnswerType={setAnswerType} onChoices={setChoices} />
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
            // Rows go in the order the records were ticked; Select all ticks them in the list's order.
            const listed = new Set((records ?? []).map((r) => r.id));
            const order = [...chosen].filter((id) => listed.has(id));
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
