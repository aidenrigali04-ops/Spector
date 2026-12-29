"use client";

import { DRAFT_COVERS_MAX, DRAFT_NAME_MAX, DRAFT_SECTIONS_MAX, DRAFT_TITLE_MAX, WRITE_CHANGES_MAX, WRITE_REQUEST_MAX, type DocOutlining, type DocWriting } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Check, Circle, Minus, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { NotRead, RecordLinks } from "../ai/record-links";
import { WorkingMark } from "../brand/logos";
import { Button, Checkbox, IconButton, Input, Textarea } from "../ui";
import { Asked, RequestField } from "./ask-fields";
import { forgetDraft, keepDraft, keptDraft, NEW_DRAFT, outlineOf, type DraftRow, type KeptDraft } from "./draft-keep";
import { putSection, removeDrafted } from "./drafted";
import { SpectorPanel } from "./spector-panel";

/*
 * Draft with AI (Slice 8, Task 40), beside the document it writes: a request in the person's own words, an outline they
 * change until it's right, then its sections, put in the document one at a time as they're written, each from what's
 * been written and changed so far. They can stop between any two. What goes in is marked unread (extensions/drafted.ts).
 */

export const DRAFT_WITH_AI = "Draft with AI";
export const DRAFT_LABEL = "What to draft";
export const KNOWN_LABEL = "What Spector should know";
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
const CANT_WRITE = "You can't edit this document right now, so nothing can be put in it.";
const PLAN_SAYS: Record<Exclude<DocOutlining["status"], "outlined" | "declined">, string> = {
  unusable: "Nothing came back that can be used. Try again, or say it another way.",
  refused: "Spector couldn't plan this. Try asking for it another way.",
};
const SECTION_SAYS: Record<Exclude<DocWriting["status"], "written" | "declined">, string> = {
  unusable: "Nothing came back that can be used for this section. Try it again, or leave it out.",
  too_long: "The document is too long now for Spector to read before it writes the next section.",
  refused: "Spector couldn't write this section. Try it again, or leave it out.",
};

/** A draft that isn't finished: `at` of its `of` sections are done, and `name` is the one being written, when one is. */
export interface DraftProgress {
  at: number;
  of: number;
  name: string | null;
}

export interface DraftPanelProps {
  editor: Editor | null;
  docId: string;
  /** Whether this person is editing now. */
  canWrite: boolean;
  /** Saves what's typed, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  onRead: (revision: number) => void;
  /** What to call the file, once it's planned. */
  onNamed: (name: string) => void;
  /** How far the writing is, for whoever has closed the panel; null when nothing's being written. */
  onProgress: (progress: DraftProgress | null) => void;
  /** Counts the times it was opened: each puts the keyboard in it. */
  asked: number;
  modal: boolean;
  hidden: boolean;
  onClose: () => void;
  /** To the first paragraph to read, once it's finished. */
  onFinish: () => void;
}

/** What's under way: the outline, or a section by its place. */
type Busy = "plan" | number | null;
type Got = { outlining?: DocOutlining; writing?: DocWriting; revision?: number; notRead?: string[]; error?: string };

export function DraftPanel({ editor, docId, canWrite, settle, onRead, onNamed, onProgress, asked, modal, hidden, onClose, onFinish }: DraftPanelProps) {
  const [draft, setDraft] = useState<KeptDraft>(() => keptDraft(docId) ?? NEW_DRAFT);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [change, setChange] = useState("");
  const running = useRef<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const request = useRef<HTMLTextAreaElement>(null);
  /** What has the keyboard once it's drawn: a section moved, added, or the one after one taken out. */
  const focusOn = useRef<string | null>(null);
  const made = useRef(0);
  const ids = useId();
  /** As they are when an answer comes, not as they were when it was asked for. */
  const now = useRef({ editor, canWrite, settle, onRead, onNamed });
  useEffect(() => void (now.current = { editor, canWrite, settle, onRead, onNamed }));

  const { stage, plan } = draft;
  const outline = plan ? outlineOf(plan) : null;
  const sections = outline?.sections ?? [];
  const patch = (next: Partial<KeptDraft>) => setDraft((d) => ({ ...d, ...next }));
  const patchPlan = (next: Partial<NonNullable<KeptDraft["plan"]>>) => setDraft((d) => (d.plan ? { ...d, plan: { ...d.plan, ...next } } : d));
  const rowId = (key: number, part = "name") => `${ids}-${key}-${part}`;

  useEffect(() => {
    if (stage === "done") forgetDraft(docId);
    else if (draft !== NEW_DRAFT) keepDraft(docId, draft);
  }, [docId, draft, stage]);
  const [at, of, name] = [typeof busy === "number" ? busy : draft.next, sections.length, typeof busy === "number" ? (sections[busy]?.name ?? null) : null];
  const unfinished = stage === "write";
  useEffect(() => onProgress(unfinished ? { at, of, name } : null), [onProgress, unfinished, at, of, name]);
  // Leaving the document stops what's on its way.
  useEffect(
    () => () => {
      running.current?.abort();
      onProgress(null);
    },
    [onProgress],
  );

  // Each step begins at its top. What was pressed to get there is gone, and the keyboard stays in the panel.
  useEffect(() => {
    body.current?.scrollTo?.({ top: 0 });
  }, [stage]);
  useEffect(() => {
    const wanted = focusOn.current ? document.getElementById(focusOn.current) : null;
    focusOn.current = null;
    if (wanted) wanted.focus();
    else if (!hidden && document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [stage, busy, plan?.rows, hidden]);
  useEffect(() => {
    if (asked > 0 && !hidden) ((modal ? null : request.current) ?? panel.current)?.focus({ preventScroll: true });
  }, [asked, hidden, modal]);

  const picked = draft.picks.map(({ kind, id }) => ({ kind, id }));
  /** One call, from the last save. A string is what to say instead; null when it was stopped. */
  async function call(ask: object, signal: AbortSignal): Promise<Got | string | null> {
    try {
      const unsaved = await now.current.settle();
      if (signal.aborted) return null;
      if (unsaved) return unsaved;
      const response = await fetch(`/api/docs/${docId}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: draft.request.trim(), known: draft.known.trim(), picks: picked, ...ask }),
        signal,
      });
      const got = (await response.json().catch(() => null)) as Got | null;
      if (signal.aborted) return null;
      if (!response.ok || !got) return got?.error ?? OFFLINE;
      if (got.revision) now.current.onRead(got.revision);
      return got;
    } catch {
      return signal.aborted ? null : OFFLINE;
    }
  }
  const begin = (what: Exclude<Busy, null>) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setMessage(null);
    setBusy(what);
    return controller.signal;
  };
  const stop = () => {
    running.current?.abort();
    setBusy(null);
    if (stage === "write") setMessage("Stopped. What's written so far is in the document.");
  };

  async function outlineIt(wanted?: string) {
    if (busy !== null || !draft.request.trim()) return;
    const signal = begin("plan");
    const changes = plan?.changes ?? [];
    const redo = wanted && outline ? { outline, earlier: changes, change: wanted } : undefined;
    const got = await call({ step: "outline", redo }, signal);
    if (signal.aborted) return;
    setBusy(null);
    if (typeof got === "string" || !got) return setMessage(got ?? OFFLINE);
    const read = got.outlining;
    if (read?.status !== "outlined") return setMessage(!read ? OFFLINE : read.status === "declined" ? read.why : PLAN_SAYS[read.status]);
    if (redo) setChange("");
    const { title, numbered } = read.outline;
    patch({
      stage: "plan",
      notRead: got.notRead ?? [],
      plan: {
        title,
        numbered,
        rows: read.outline.sections.map((s) => ({ ...s, key: ++made.current })),
        missing: read.missing,
        records: read.records,
        changes: redo ? [...changes, wanted!].slice(-WRITE_CHANGES_MAX) : [],
      },
    });
    now.current.onNamed(read.called);
  }

  async function writeFrom(from: number, skipped = draft.skipped) {
    if (busy !== null || !outline) return;
    let needed = draft.needed;
    const id = from === 0 || !draft.id ? crypto.randomUUID().slice(0, 8) : draft.id;
    const signal = begin(from);
    patch({ stage: "write", id, next: from, skipped });
    for (let at = from; at < outline.sections.length; at++) {
      setBusy(at);
      const got = await call({ step: "section", outline, at }, signal);
      if (signal.aborted) return;
      const failed = (say: string) => {
        setBusy(null);
        setMessage(say);
      };
      if (typeof got === "string" || !got) return failed(got ?? OFFLINE);
      const read = got.writing;
      if (read?.status !== "written") return failed(!read ? OFFLINE : read.status === "declined" ? read.why : SECTION_SAYS[read.status]);
      const { editor: live, canWrite: may } = now.current;
      if (!live || !may || !putSection(live, outline, at, read, { id, first: outline.sections.slice(0, at).every((_, i) => skipped.includes(i)) })) return failed(CANT_WRITE);
      needed = [...new Set([...needed, ...read.needed])];
      patch({ next: at + 1, needed, notRead: got.notRead ?? [] });
    }
    setBusy(null);
    // The last section saves too.
    void now.current.settle();
    patch(skipped.length < outline.sections.length ? { stage: "done" } : { stage: "plan", next: 0, skipped: [] });
  }

  const startOver = () => {
    if (editor) removeDrafted(editor, draft.id);
    setMessage(null);
    patch({ stage: "plan", next: 0, skipped: [], needed: [] });
  };
  const close = () => {
    // Nothing was asked for: it doesn't open by itself the next time.
    if (stage === "ask" && !plan && !draft.request.trim()) forgetDraft(docId);
    onClose();
  };
  const finish = () => {
    setDraft(NEW_DRAFT);
    onFinish();
  };

  const rows = plan?.rows ?? [];
  const move = (i: number, by: -1 | 1) => {
    const next = [...rows];
    const [row] = next.splice(i, 1);
    next.splice(i + by, 0, row!);
    // At an end, the button that got it there is off: the other one has the keyboard.
    const stuck = by < 0 ? i + by === 0 : i + by === rows.length - 1;
    focusOn.current = rowId(row!.key, by < 0 !== stuck ? "up" : "down");
    patchPlan({ rows: next });
  };
  const remove = (i: number) => {
    const after = rows[i + 1] ?? rows[i - 1];
    focusOn.current = after ? rowId(after.key) : `${ids}-add`;
    patchPlan({ rows: rows.filter((_, k) => k !== i) });
  };
  const add = () => {
    const key = Math.max(made.current, ...rows.map((r) => r.key), 0) + 1;
    made.current = key;
    focusOn.current = rowId(key);
    // Where people sign stays last.
    const at = rows.at(-1)?.titled === false && rows.length > 1 ? rows.length - 1 : rows.length;
    patchPlan({ rows: [...rows.slice(0, at), { key, name: "", covers: "", titled: rows.some((r) => r.titled) }, ...rows.slice(at)] });
  };
  const edit = (key: number, next: Partial<DraftRow>) => patchPlan({ rows: rows.map((r) => (r.key === key ? { ...r, ...next } : r)) });
  const planning = busy === "plan";

  return (
    <SpectorPanel panel={panel} title={DRAFT_WITH_AI} modal={modal} hidden={hidden} closeLabel="Close the draft" onClose={close}>
      <div ref={body} className="scroll-quiet flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-sm leading-[1.6] text-ink">
        {stage === "ask" ? (
          <>
            <p className="text-ink-2">Say what the document is for. Spector plans it first, and writes it once the outline is right.</p>
            <RequestField
              field={request}
              label={DRAFT_LABEL}
              placeholder="A letter to the client that sums up where the case stands and what comes next"
              hint="Spector reads this client's file. Bring in another with @."
              request={draft.request}
              onRequest={(next) => patch({ request: next })}
              picks={draft.picks}
              onPicks={(picks) => patch({ picks })}
              busy={planning}
              onSend={() => void outlineIt()}
            />
          </>
        ) : null}

        {stage === "plan" && plan ? (
          <>
            <Asked disabled={planning} onChange={() => patch({ stage: "ask" })}>
              {draft.request}
            </Asked>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Title
              <Input value={plan.title} maxLength={DRAFT_TITLE_MAX} placeholder="None" readOnly={planning} onChange={(e) => patchPlan({ title: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-2">
              <Checkbox checked={plan.numbered} disabled={planning} onCheckedChange={(on) => patchPlan({ numbered: on === true })} />
              Number the sections
            </label>
            <ol aria-label="Outline" className="flex flex-col gap-2">
              {rows.map((row, i) => {
                const called = row.name.trim() || `Section ${i + 1}`;
                return (
                  <li key={row.key} className="flex flex-col gap-1 rounded-md border border-line px-2.5 pt-1.5 pb-2 focus-within:border-line-strong">
                    <div className="flex items-center gap-0.5">
                      <input
                        id={rowId(row.key)}
                        aria-label={`Section ${i + 1}`}
                        placeholder="Name"
                        value={row.name}
                        maxLength={DRAFT_NAME_MAX}
                        readOnly={planning}
                        onChange={(e) => edit(row.key, { name: e.target.value })}
                        className="h-7 min-w-0 flex-1 rounded-xs bg-transparent px-1 text-base font-medium text-ink outline-none placeholder:text-faint focus-visible:shadow-focus md:text-sm"
                      />
                      <IconButton id={rowId(row.key, "up")} label={`Move ${called} up`} size="sm" variant="ghost" disabled={planning || i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp aria-hidden />
                      </IconButton>
                      <IconButton id={rowId(row.key, "down")} label={`Move ${called} down`} size="sm" variant="ghost" disabled={planning || i === rows.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown aria-hidden />
                      </IconButton>
                      <IconButton label={`Take out ${called}`} size="sm" variant="ghost" disabled={planning} onClick={() => remove(i)}>
                        <X aria-hidden />
                      </IconButton>
                    </div>
                    <textarea
                      aria-label={`What ${called} says`}
                      placeholder="What it says"
                      value={row.covers}
                      rows={1}
                      maxLength={DRAFT_COVERS_MAX}
                      readOnly={planning}
                      onChange={(e) => edit(row.key, { covers: e.target.value })}
                      className="resize-none rounded-xs bg-transparent px-1 text-base leading-[20px] text-ink-2 outline-none [field-sizing:content] placeholder:text-faint focus-visible:shadow-focus md:text-[13px]"
                    />
                  </li>
                );
              })}
            </ol>
            {rows.length < DRAFT_SECTIONS_MAX ? (
              <Button id={`${ids}-add`} size="sm" variant="ghost" className="self-start" disabled={planning} onClick={add}>
                <Plus aria-hidden />
                Add a section
              </Button>
            ) : null}
            <div className="flex flex-col gap-1.5">
              {plan.missing.length ? (
                <>
                  <p className="font-medium">Not on file</p>
                  <ul className="list-disc pl-5 text-ink-2">
                    {plan.missing.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              <Textarea
                aria-label={KNOWN_LABEL}
                placeholder={plan.missing.length ? "Tell Spector here. What you leave out becomes a blank to fill in." : "Anything else Spector should know"}
                value={draft.known}
                rows={2}
                maxLength={WRITE_REQUEST_MAX}
                readOnly={planning}
                onChange={(e) => patch({ known: e.target.value })}
                className="min-h-16 max-md:text-base"
              />
            </div>
            {plan.records.length ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                Planned from
                <RecordLinks records={plan.records} />
              </p>
            ) : null}
          </>
        ) : null}

        {stage === "write" ? (
          <ol aria-label="Sections" className="flex flex-col gap-1.5">
            {sections.map((s, i) => {
              const left = draft.skipped.includes(i);
              const state = busy === i ? "being written" : left ? "left out" : i < draft.next ? "written" : "to come";
              return (
                <li key={i} aria-current={busy === i ? "step" : undefined} className={clsx("flex items-center gap-2", busy === i || i < draft.next ? "text-ink" : "text-muted")}>
                  {busy === i ? (
                    <WorkingMark size={16} />
                  ) : left ? (
                    <Minus aria-hidden className="size-4 shrink-0" />
                  ) : i < draft.next ? (
                    <Check aria-hidden className="size-4 shrink-0 text-cta" />
                  ) : (
                    <Circle aria-hidden className="size-4 shrink-0 text-line-strong" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className="sr-only">, {state}</span>
                </li>
              );
            })}
          </ol>
        ) : null}

        {stage === "done" ? (
          <>
            <p>The draft is in the document. Nobody has read it yet: each paragraph has a line beside it until you change it or say you&apos;ve read it.</p>
            {draft.needed.length ? (
              <div className="flex flex-col gap-1.5">
                <p className="font-medium">Blanks to fill in</p>
                <ul className="list-disc pl-5 text-ink-2">
                  {draft.needed.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
        <NotRead notRead={draft.notRead} />
      </div>

      <footer className="flex shrink-0 flex-col gap-2.5 border-t border-line px-5 py-3.5 text-sm">
        <div aria-live="polite" className={clsx("text-ink-2", busy === null && !message && "sr-only")}>
          {planning ? (
            <span className="flex items-center gap-2">
              <WorkingMark size={16} />
              {stage === "plan" ? "Changing the outline…" : "Planning the document…"}
            </span>
          ) : typeof busy === "number" ? (
            `Writing ${sections[busy]?.name ?? "the document"}, ${busy + 1} of ${sections.length}`
          ) : (
            message
          )}
        </div>
        {busy !== null ? (
          <Button size="sm" className="self-start" onClick={stop}>
            Stop
          </Button>
        ) : stage === "ask" ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={!draft.request.trim()} onClick={() => void outlineIt()}>
              Plan it
            </Button>
            {plan ? (
              <Button size="sm" onClick={() => patch({ stage: "plan" })}>
                Back to the outline
              </Button>
            ) : null}
          </div>
        ) : stage === "plan" ? (
          <>
            <form
              className="flex items-end gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (change.trim()) void outlineIt(change.trim());
              }}
            >
              <Input
                aria-label="What to change in the outline"
                placeholder="“Add a section on insurance”"
                value={change}
                maxLength={WRITE_REQUEST_MAX}
                onChange={(e) => setChange(e.target.value)}
                className="flex-1 max-md:text-base"
              />
              <Button type="submit" aria-label="Send" title="Send" size="icon" disabled={!change.trim() || !sections.length}>
                <ArrowUp aria-hidden />
              </Button>
            </form>
            <Button variant="primary" size="sm" className="self-start" disabled={!canWrite || !sections.length} onClick={() => void writeFrom(0, [])}>
              Write the draft
            </Button>
            {canWrite ? null : <p className="text-xs text-muted">{CANT_WRITE}</p>}
          </>
        ) : stage === "write" ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={!canWrite} onClick={() => void writeFrom(draft.next)}>
              {draft.next < sections.length ? `Go on with ${sections[draft.next]!.name}` : "Go on"}
            </Button>
            {draft.next < sections.length ? (
              <Button size="sm" disabled={!canWrite} onClick={() => void writeFrom(draft.next + 1, [...draft.skipped, draft.next])}>
                Leave it out
              </Button>
            ) : null}
            <Button size="sm" disabled={!canWrite} onClick={startOver}>
              Take it out and change the outline
            </Button>
          </div>
        ) : (
          <Button variant="primary" size="sm" className="self-start" onClick={finish}>
            Start reading
          </Button>
        )}
      </footer>
    </SpectorPanel>
  );
}
