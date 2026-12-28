"use client";

import { choicesOf, dropOption, leadsFor, QUESTION_HELP_MAX, QUESTION_LABEL_MAX, QUESTION_OPTION_MAX, QUESTION_OPTIONS_MAX, reword, rewordOption, type Edited, type Question } from "@spector/core/intake";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, CircleAlert, Copy, Plus, Trash2, X } from "lucide-react";
import { useId, useRef } from "react";
import { Button, Checkbox, Field, IconButton, Input, Select, Textarea } from "../ui";

/*
 * One question of a form, opened to change it: its words, the answers there are to choose from, who is asked it, and
 * whether they have to answer. Used in the form itself, and in a sheet on a phone.
 */

export interface QuestionMoves {
  up: (() => void) | null;
  down: (() => void) | null;
  copy: (() => void) | null;
  remove: () => void;
}

export function QuestionEditor({
  question: q,
  questions,
  problems,
  onChange,
  moves,
  autoFocus = false,
}: {
  question: Question;
  /** The whole form, in order: a question can hang on one before it. */
  questions: Question[];
  /** What stopped it being published. */
  problems: string[];
  onChange: (next: Edited) => void;
  moves: QuestionMoves;
  /** Newly added: its words come first. */
  autoFocus?: boolean;
}) {
  const answers = useRef<HTMLDivElement>(null);
  const note = useId();
  const must = useId();
  const put = (next: Question[]) => onChange({ questions: next, freed: [] });
  const say = (next: Parameters<typeof reword>[2]) => put(reword(questions, q.id, next));
  const lists = q.type === "one" || q.type === "many";
  const options = q.options ?? [];
  const toAnswer = (at: number) => requestAnimationFrame(() => answers.current?.querySelectorAll<HTMLInputElement>("input")[at]?.focus());
  const addAnswer = () => {
    if (options.length >= QUESTION_OPTIONS_MAX) return;
    say({ options: [...options, ""] });
    toAnswer(options.length);
  };
  const dropAnswer = (at: number) => {
    onChange(dropOption(questions, q.id, at));
    toAnswer(Math.max(0, at - 1));
  };
  const leads = leadsFor(questions, q.id);
  const lead = q.when ? questions.find((x) => x.id === q.when!.question) : undefined;
  const worded = (x: Question) => choicesOf(x).filter((c, i, all) => c.trim() && all.indexOf(c) === i);

  return (
    <div className="flex flex-col gap-3 font-sans text-sm text-ink">
      <Field label={q.type === "note" ? "Note" : "Question"}>
        {(ids) =>
          q.type === "note" ? (
            <Textarea id={ids.id} rows={3} autoFocus={autoFocus} maxLength={QUESTION_LABEL_MAX} value={q.label} placeholder="Something they should know before they write" onChange={(e) => say({ label: e.target.value })} aria-invalid={problems.length && !q.label.trim() ? true : undefined} aria-describedby={problems.length ? note : undefined} />
          ) : (
            <Input id={ids.id} autoFocus={autoFocus} maxLength={QUESTION_LABEL_MAX} value={q.label} placeholder="Type your question" autoComplete="off" onChange={(e) => say({ label: e.target.value })} aria-invalid={problems.length && !q.label.trim() ? true : undefined} aria-describedby={problems.length ? note : undefined} className="font-medium" />
          )
        }
      </Field>
      {q.type === "note" ? null : (
        <Field label="Help under it" optional>
          {(ids) => <Input id={ids.id} maxLength={QUESTION_HELP_MAX} value={q.help ?? ""} autoComplete="off" onChange={(e) => say({ help: e.target.value || undefined })} />}
        </Field>
      )}

      {lists ? (
        <div role="group" aria-label="Answers they can choose" className="flex flex-col gap-1.5">
          <p aria-hidden className="font-medium">
            Answers they can choose
          </p>
          <div ref={answers} className="flex flex-col gap-1.5">
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-1">
                <Input
                  aria-label={`Answer ${i + 1}`}
                  value={o}
                  maxLength={QUESTION_OPTION_MAX}
                  autoComplete="off"
                  onChange={(e) => put(rewordOption(questions, q.id, i, e.target.value))}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (i < options.length - 1) toAnswer(i + 1);
                      else if (o.trim()) addAnswer();
                    } else if (e.key === "Backspace" && !o && options.length > 2) {
                      e.preventDefault();
                      dropAnswer(i);
                    }
                  }}
                  className="min-w-0 flex-1"
                />
                <IconButton label={`Remove ${o.trim() || `answer ${i + 1}`}`} disabled={options.length <= 2} onClick={() => dropAnswer(i)}>
                  <X />
                </IconButton>
              </div>
            ))}
          </div>
          {options.length < QUESTION_OPTIONS_MAX ? (
            <Button variant="ghost" size="sm" className="self-start text-cta-ink" onClick={addAnswer}>
              <Plus aria-hidden />
              Add an answer
            </Button>
          ) : null}
        </div>
      ) : null}

      {q.when && lead ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface px-3 py-2.5">
          <span className="font-medium">Ask only if</span>
          <Select
            aria-label="Which question"
            className="min-w-0 flex-[2_1_160px]"
            value={lead.id}
            onValueChange={(id) => {
              const next = questions.find((x) => x.id === id);
              if (next && next !== lead) say({ when: { question: id, is: worded(next)[0]! } });
            }}
            options={(leads.includes(lead) ? leads : [lead, ...leads]).map((x) => ({ value: x.id, label: x.label.trim() || "A question with no words yet" }))}
          />
          <span>is</span>
          <Select aria-label="Which answer" className="min-w-0 flex-[1_1_110px]" value={q.when.is} onValueChange={(is) => say({ when: { question: lead.id, is } })} options={worded(lead).map((c) => ({ value: c, label: c }))} />
          <IconButton label="Ask everybody" onClick={() => say({ when: undefined })}>
            <X />
          </IconButton>
        </div>
      ) : null}

      {problems.length ? (
        <p id={note} className="flex items-start gap-1.5 text-danger">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {problems.map((p) => `${p}.`).join(" ")}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3">
        {q.type === "note" ? null : (
          <label htmlFor={must} className="inline-flex min-h-8 cursor-pointer items-center gap-2">
            <Checkbox id={must} checked={Boolean(q.required)} onCheckedChange={(on) => say({ required: on === true || undefined })} />
            They have to answer
          </label>
        )}
        {!q.when && leads.length ? (
          <Button variant="ghost" size="sm" className="-ml-2 text-cta-ink" onClick={() => say({ when: { question: leads.at(-1)!.id, is: worded(leads.at(-1)!)[0]! } })}>
            Ask only if…
          </Button>
        ) : null}
        <div className={clsx("ml-auto flex gap-0.5")}>
          <IconButton label="Move up" disabled={!moves.up} onClick={() => moves.up?.()}>
            <ArrowUp />
          </IconButton>
          <IconButton label="Move down" disabled={!moves.down} onClick={() => moves.down?.()}>
            <ArrowDown />
          </IconButton>
          <IconButton label="Make a copy" disabled={!moves.copy} onClick={() => moves.copy?.()}>
            <Copy />
          </IconButton>
          <IconButton label={q.type === "note" ? "Delete note" : "Delete question"} onClick={moves.remove}>
            <Trash2 />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

/** How the form asks what it's about: every form does, so it can be reworded and nothing more. */
export function AskEditor({ ask, wrong, onChange }: { ask: { label: string; help: string }; wrong: boolean; onChange: (ask: { label: string; help: string }) => void }) {
  return (
    <div className="flex flex-col gap-3 font-sans text-sm text-ink">
      <Field label="Question" error={wrong && !ask.label.trim() ? "Say how the form asks what it's about" : undefined}>
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} aria-invalid={ids.invalid || undefined} maxLength={QUESTION_LABEL_MAX} value={ask.label} placeholder="What do you need help with?" autoComplete="off" onChange={(e) => onChange({ ...ask, label: e.target.value })} className="font-medium" />}
      </Field>
      <Field label="Help under it" optional>
        {(ids) => <Input id={ids.id} maxLength={QUESTION_HELP_MAX} value={ask.help} autoComplete="off" onChange={(e) => onChange({ ...ask, help: e.target.value })} />}
      </Field>
    </div>
  );
}
