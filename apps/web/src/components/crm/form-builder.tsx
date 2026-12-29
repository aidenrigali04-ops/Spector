"use client";

import { yearDate } from "@spector/core";
import {
  copyAfter,
  FORM_NAME_MAX,
  FORM_QUESTIONS_MAX,
  moveTo,
  newQuestion,
  place,
  QUESTION_TYPES,
  roomFor,
  settle,
  without,
  type Edited,
  type FormContent,
  type FormProblem,
  type Question,
  type QuestionType,
} from "@spector/core/intake";
import { clsx } from "clsx";
import { Calendar, CircleDot, Ellipsis, GripVertical, Info, Lock, Minus, Plus, SquareCheck, Text, ToggleLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { publish } from "@/app/(paper)/(app)/clients/form-actions";
import type { FormToEdit } from "@/server/intake-forms";
import { useNarrow, useTouch } from "../messages/phone";
import type { FirmBrand } from "../portal/firm-page";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, IconButton, Sheet } from "../ui";
import { askedIf, FormSheet, QuestionLook } from "./form-look";
import { FormMenu, OFFLINE } from "./form-menu";
import { FormTrail } from "./form-trail";
import { FormTry } from "./form-try";
import { AskEditor, QuestionEditor } from "./question-editor";
import { useFormSaves } from "./use-form-saves";
import { useQuestionDrag, type Carried } from "./use-question-drag";

/*
 * The builder (Phase 3): a form as clients see it, changed where it stands. Questions are dragged in from the side or
 * pressed, moved by their grip or with buttons, and opened by pressing them. What's changed is kept as it's typed; people
 * outside the firm go on getting the version published last until Publish is pressed.
 */

const ICON: Record<QuestionType, LucideIcon> = { one: CircleDot, many: SquareCheck, yesno: ToggleLeft, short: Minus, long: Text, date: Calendar, note: Info };
const KIND = Object.fromEntries(QUESTION_TYPES.map((t) => [t.id, t.label])) as Record<QuestionType, string>;
/** The question every form asks, opened to reword it. */
const ASK = "always-asked";

const newId = () => `q-${crypto.randomUUID().slice(0, 8)}`;

export function FormBuilder({ form, brand, timeZone, now }: { form: FormToEdit; brand: FirmBrand; timeZone: string; now: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const narrow = useNarrow();
  const touch = useTouch();
  const saves = useFormSaves(form.id, { name: form.name, draft: form.draft, seen: form.seen });
  const [name, setName] = useState(form.name);
  const [draft, setDraft] = useState<FormContent>(form.draft);
  const [open, setOpen] = useState<string | null>(null);
  /** Added just now: its words take the keyboard as it opens. */
  const [added, setAdded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [trying, setTrying] = useState(false);
  const [problems, setProblems] = useState<FormProblem[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const list = useRef<HTMLOListElement>(null);
  const { questions, ask } = draft;
  const full = !roomFor(questions);

  const put = (next: FormContent) => {
    setDraft(next);
    saves.change({ draft: next });
  };
  const rename = (to: string) => {
    setName(to);
    // An empty name is said so beside it, and the last one kept.
    if (to.trim()) saves.change({ name: to });
  };
  /** Changes the questions, and says which are asked of everybody because of it. */
  const change = ({ questions: next, freed }: Edited) => {
    put({ ...draft, questions: next });
    setProblems((all) => all.filter((p) => next.some((q) => q.id === p.question && q === questions.find((x) => x.id === q.id))));
    if (freed.length) notify(freed.length === 1 ? `Everybody is asked “${freed[0]!.label}” now` : `Everybody is asked ${freed.length} more questions now`);
  };
  const show = (id: string) =>
    requestAnimationFrame(() => {
      const page = list.current?.closest(".scroll-quiet");
      page?.querySelector(id === ASK ? "[data-ask]" : `[data-question="${id}"]`)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    });
  const reveal = (id: string, isNew: boolean) => {
    setOpen(id);
    setAdded(isNew ? id : null);
    show(id);
  };
  /** Closed with the keyboard: it stays on the question. */
  const refocus = (id: string) => requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-question="${id}"] button`)?.focus());
  const add = (type: QuestionType, at: number) => {
    if (full) return notify(`A form has at most ${FORM_QUESTIONS_MAX} questions. Delete one first.`, { tone: "danger" });
    const q = newQuestion(type, newId());
    put({ ...draft, questions: place(questions, q, at) });
    setAdding(false);
    reveal(q.id, true);
  };
  /** Pressed rather than dragged: after the question that's open, or at the end. */
  const press = (type: QuestionType) => {
    const at = questions.findIndex((q) => q.id === open);
    add(type, at < 0 ? questions.length : at + 1);
  };
  const { drag, grab } = useQuestionDrag(list, (what, spot) => {
    if ("add" in what) return add(what.add, spot);
    change(moveTo(questions, what.move, spot));
    show(what.move);
  });
  const remove = (q: Question) => {
    const before = draft;
    const { questions: next, freed } = without(questions, q.id);
    const after = { ...draft, questions: next };
    put(after);
    setOpen(null);
    setProblems((all) => all.filter((p) => p.question !== q.id));
    notify(`${q.type === "note" ? "Note" : "Question"} deleted${freed.length ? `, and everybody is asked ${freed.length === 1 ? "the one" : "the ones"} that depended on it` : ""}`, {
      undo: {
        run: async () => {
          const is = saves.latest().draft;
          if (is !== after && !roomFor(is.questions)) return false;
          // Changed since: it goes back where it was, and the rest stays as it is now.
          put(is === after ? before : { ...is, questions: settle(place(is.questions, q, Math.min(before.questions.indexOf(q), is.questions.length))).questions });
          return true;
        },
        done: "Question put back",
      },
    });
  };

  const go = () =>
    startTransition(async () => {
      setFailed(null);
      if (!name.trim()) return setFailed("Give the form a name, then publish.");
      if (!(await saves.flush())) return;
      const r = await publish(form.id, saves.seen()).catch(() => OFFLINE);
      if (!r.ok) {
        const wrong = "problems" in r ? (r.problems ?? []) : [];
        setProblems(wrong);
        setFailed(wrong.length ? null : r.message);
        const first = wrong[0];
        if (first) reveal(first.question ?? ASK, false);
        return;
      }
      setProblems([]);
      saves.published(r.seen);
      notify(form.live ? "Changes published" : "Form published");
      router.refresh();
    });

  const { state } = saves;
  const unpublished = !form.live || form.changed || saves.touched;
  const status =
    state.at === "saving"
      ? "Saving…"
      : !form.live
        ? saves.touched
          ? "Saved. Only your firm sees it."
          : "Only your firm sees it."
        : unpublished
          ? "Saved. People still get the version you published."
          : form.publishedAt
            ? `Published ${yearDate(new Date(form.publishedAt), new Date(now), timeZone)}`
            : "";
  const nameWrong = !name.trim() ? "Give the form a name" : state.at === "failed" && state.field === "name" ? state.message : null;
  const nameNote = useId();

  /** Pressed anywhere that isn't the open question or something else to press: done with it. */
  const away = (e: React.MouseEvent<HTMLElement>) => {
    const on = e.target as HTMLElement;
    // A list opened from the question is drawn elsewhere, though its presses come through here.
    if (open && e.currentTarget.contains(on) && !on.closest("button, a, input, textarea, label, [data-open]")) setOpen(null);
  };

  const editor = (q: Question) => {
    const at = questions.indexOf(q);
    return (
      <QuestionEditor
        key={q.id}
        question={q}
        questions={questions}
        problems={problems.filter((p) => p.question === q.id).map((p) => p.message)}
        onChange={change}
        autoFocus={added === q.id && !(touch && !narrow)}
        moves={{
          up: at > 0 ? () => (change(moveTo(questions, q.id, at - 1)), show(q.id)) : null,
          down: at < questions.length - 1 ? () => (change(moveTo(questions, q.id, at + 2)), show(q.id)) : null,
          copy: full
            ? null
            : () => {
                const copy = newId();
                put({ ...draft, questions: copyAfter(questions, q.id, copy) });
                reveal(copy, false);
              },
          remove: () => remove(q),
        }}
      />
    );
  };
  const askWrong = problems.some((p) => p.question === null);
  const askEditor = <AskEditor ask={ask} wrong={askWrong} onChange={(next) => put({ ...draft, ask: next })} />;
  const opened = questions.find((q) => q.id === open);

  return (
    <>
      <FormTrail name={name.trim() || form.name} />
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 md:px-6">
        <h1 className="sr-only">{name.trim() || form.name}</h1>
        <input
          aria-label="Form name"
          value={name}
          maxLength={FORM_NAME_MAX}
          autoComplete="off"
          aria-invalid={nameWrong ? true : undefined}
          aria-describedby={nameWrong ? nameNote : undefined}
          onChange={(e) => rename(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-9 max-w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-xl font-semibold text-ink outline-none field-sizing-content hover:bg-surface focus:border-cta focus:bg-paper focus:shadow-focus aria-invalid:border-danger -ml-2 max-md:w-[calc(100%+1rem)] max-md:max-w-none md:min-w-40"
        />
        <Badge tone={form.live ? "ok" : "neutral"}>{form.live ? "Live" : "Draft"}</Badge>
        {/* What went wrong with a save, said once and beside the way to try again; otherwise how it stands. */}
        {nameWrong ? (
          <p id={nameNote} role="alert" className="text-sm text-danger">
            {nameWrong}
          </p>
        ) : state.at === "failed" ? (
          <p role="alert" className="flex flex-wrap items-center gap-x-2 text-sm text-danger">
            {state.message}
            <Button variant="link" size="sm" onClick={() => (state.changed ? window.location.reload() : void saves.flush())}>
              {state.changed ? "Reload" : "Try again"}
            </Button>
          </p>
        ) : (
          <p role="status" className="text-sm text-muted">
            {status}
          </p>
        )}
        <div className="ml-auto flex items-center gap-2">
          <FormMenu form={form} onGone={() => router.push("/clients/forms")}>
            <IconButton label={`More for ${form.name}`}>
              <Ellipsis />
            </IconButton>
          </FormMenu>
          <Button onClick={() => setTrying(true)}>Preview</Button>
          {unpublished ? (
            <Button variant="primary" loading={busy} onClick={go}>
              {form.live ? "Publish changes" : "Publish"}
            </Button>
          ) : null}
        </div>
      </header>

      <div className="@container/builder flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1">
          <aside aria-label="Add a question" className="scroll-quiet hidden w-56 shrink-0 overflow-y-auto border-r border-line px-3 py-4 @3xl/builder:block">
            <h2 className="px-1.5 text-sm font-semibold text-ink">Add a question</h2>
            <p className="px-1.5 pb-3 text-sm text-muted">Drag it in, or press it.</p>
            <Kinds onPress={press} onGrab={(what, e) => grab(what, e)} carried={drag?.what} />
          </aside>
          <div className="scroll-quiet min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface px-3 py-5 max-md:pb-24 md:px-6 md:py-7" onClick={away}>
            <div className="mx-auto flex max-w-[700px] flex-col gap-4">
              {failed ? <Callout tone="danger">{failed}</Callout> : null}
              {form.live && !form.address ? (
                <Callout tone="warn" title="Nobody can open it yet">
                  Your forms get their link when your firm&apos;s brand is published.{" "}
                  <Link href="/settings/brand" className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
                    Go to Brand
                  </Link>
                </Callout>
              ) : null}
              <FormSheet brand={brand} title={<p>Tell us what&apos;s going on</p>} foot={<Always ask={ask} open={open === ASK} onOpen={() => setOpen(ASK)} onClose={() => setOpen(null)} editor={narrow ? null : askEditor} />}>
                <ol ref={list} aria-label="Questions" className="flex flex-col px-2 py-3 sm:px-3">
                  {questions.map((q, i) => (
                    <li key={q.id} data-question={q.id} className="relative py-1">
                      {drag?.spot === i ? <Landing className="top-0 -translate-y-1/2" /> : null}
                      <div className={clsx("flex items-start gap-1 rounded-md py-2.5 pr-3 pl-1", open === q.id && !narrow && "outline-2 outline-cta", drag && "move" in drag.what && drag.what.move === q.id && "opacity-40", problems.some((p) => p.question === q.id) && open !== q.id && "outline-2 outline-danger")}>
                        <span
                          title="Drag to move"
                          aria-hidden
                          onPointerDown={(e) => grab({ move: q.id }, e)}
                          className="relative z-10 inline-flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-[#8a93a3] select-none hover:bg-[#f1f3f6] hover:text-[#545d6e] active:cursor-grabbing max-md:-my-1.5 max-md:size-10"
                        >
                          <GripVertical className="size-4" />
                        </span>
                        <div className="relative min-w-0 flex-1">
                          {open === q.id && !narrow ? (
                            <div
                              data-open
                              onKeyDown={(e) => {
                                if (e.key !== "Escape" || !e.currentTarget.contains(e.target as Node)) return;
                                setOpen(null);
                                refocus(q.id);
                              }}
                            >
                              {editor(q)}
                            </div>
                          ) : (
                            <>
                              {q.when ? <p className="mb-0.5 text-sm text-pretty break-words text-cta-ink">{askedIf(questions, i)?.replace(/^If/, "Only if")}</p> : null}
                              <QuestionLook question={q.label.trim() ? q : { ...q, label: q.type === "note" ? "A note with no words yet" : "A question with no words yet" }} />
                              <button type="button" aria-label={`Change ${q.label.trim() ? `“${q.label}”` : "the question with no words yet"}`} onClick={() => reveal(q.id, false)} className="absolute -inset-1 cursor-pointer rounded-md outline-offset-1 outline-cta focus-visible:outline-2" />
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                  {drag?.spot === questions.length && questions.length ? (
                    <li aria-hidden className="relative">
                      <Landing className="bottom-0 translate-y-1/2" />
                    </li>
                  ) : null}
                  {questions.length ? null : (
                    <li className={clsx("m-3 rounded-md border-2 border-dashed px-6 py-8 text-center text-pretty", drag?.spot === 0 ? "border-cta bg-cta-soft text-cta-ink" : "border-[#cfd4dc] text-[#545d6e]")}>
                      <span className="hidden @3xl/builder:inline">Drag a question here</span>
                      <span className="@3xl/builder:hidden">No questions of your own yet</span>
                    </li>
                  )}
                </ol>
              </FormSheet>
              {form.live ? null : <p className="px-1 text-sm text-pretty text-ink-2">Check that the questions fit your practice and your state before you publish.</p>}
            </div>
          </div>
        </div>
        <div className="border-t border-line bg-paper px-4 py-3 @3xl/builder:hidden">
          <Button className="h-11 w-full" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add a question
          </Button>
        </div>
      </div>

      <Sheet open={adding} onOpenChange={setAdding} title="Add a question" onCloseAutoFocus={(e) => e.preventDefault()}>
        <Kinds onPress={press} large />
      </Sheet>
      {narrow ? (
        <Sheet
          open={Boolean(opened) || open === ASK}
          onOpenChange={(on) => !on && setOpen(null)}
          title={opened ? KIND[opened.type] : "What it's about"}
          onCloseAutoFocus={(e) => e.preventDefault()}
          footer={
            <Button variant="primary" onClick={() => setOpen(null)}>
              Done
            </Button>
          }
        >
          {opened ? editor(opened) : open === ASK ? askEditor : null}
        </Sheet>
      ) : null}
      {trying ? <FormTry brand={brand} form={draft} onClose={() => setTrying(false)} /> : null}
      {drag ? <Ghost x={drag.x} y={drag.y} says={"add" in drag.what ? KIND[drag.what.add] : questions.find((q) => "move" in drag.what && q.id === drag.what.move)?.label.trim() || "A question with no words yet"} /> : null}
    </>
  );
}

/** Where what's being dragged would land. */
const Landing = ({ className }: { className: string }) => <span aria-hidden data-landing className={clsx("pointer-events-none absolute inset-x-2 z-20 h-1 rounded-full bg-cta", className)} />;

/** What's being dragged, under the pointer. */
const Ghost = ({ x, y, says }: { x: number; y: number; says: string }) => (
  <div aria-hidden style={{ transform: `translate(${x + 10}px, ${y - 18}px)` }} className="pointer-events-none fixed top-0 left-0 z-[var(--z-float)] max-w-64 truncate rounded-md bg-paper px-3.5 py-2 text-sm font-medium text-ink shadow-float">
    {says}
  </div>
);

function Kinds({ onPress, onGrab, carried, large = false }: { onPress: (type: QuestionType) => void; onGrab?: (what: Carried, e: React.PointerEvent<HTMLElement>) => void; carried?: Carried; large?: boolean }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {QUESTION_TYPES.map(({ id, label }) => {
        const Icon = ICON[id];
        const held = carried && "add" in carried && carried.add === id;
        return (
          <li key={id}>
            <button
              type="button"
              onPointerDown={onGrab ? (e) => onGrab({ add: id }, e) : undefined}
              onClick={() => onPress(id)}
              className={clsx(
                "flex w-full items-center gap-2.5 rounded-md border px-2.5 text-left text-sm font-medium text-ink outline-none select-none hover:border-line-strong hover:bg-surface focus-visible:shadow-focus",
                large ? "min-h-12" : "min-h-10",
                onGrab && "cursor-grab touch-none active:cursor-grabbing",
                held ? "border-cta bg-cta-soft" : "border-line bg-paper",
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0 text-icon" />
              <span className="flex-1">{label}</span>
              {onGrab ? <GripVertical aria-hidden className="size-4 shrink-0 text-faint" /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What every form asks, whatever the firm adds: only the first can be reworded. */
function Always({ ask, open, onOpen, onClose, editor }: { ask: FormContent["ask"]; open: boolean; onOpen: () => void; onClose: () => void; editor: React.ReactNode }) {
  return (
    <div>
      <p className="flex items-center gap-2 font-semibold text-[#161a24]">
        <Lock aria-hidden className="size-4 shrink-0 text-[#545d6e]" />
        Always asked
      </p>
      <p className="mt-0.5 text-pretty">The conflict check needs these, so they stay. You can change the wording of the first.</p>
      <ul className="mt-3">
        <li data-ask className="border-t border-[#e8eaee] py-2">
          {open && editor ? (
            <div data-open className="flex flex-col gap-3 rounded-md bg-white p-3 outline-2 outline-cta">
              {editor}
              <Button size="sm" className="self-end" onClick={onClose}>
                Done
              </Button>
            </div>
          ) : (
            <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-md py-0.5 text-left outline-offset-2 outline-cta focus-visible:outline-2">
              <span className="font-semibold break-words text-[#161a24]">{ask.label.trim() || "A question with no words yet"}</span>
              <span className="text-cta-ink">Change the wording</span>
            </button>
          )}
        </li>
        {[
          ["Who else is involved?", "Each person or business"],
          ["How can we reach you?", "Name, email and phone"],
        ].map(([label, what]) => (
          <li key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-t border-[#e8eaee] py-2.5">
            <span className="font-semibold text-[#161a24]">{label}</span>
            <span>{what}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
