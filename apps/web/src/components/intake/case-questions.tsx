"use client";

import { choicesOf, LONG_ANSWER_MAX, questionsAsked, SHORT_ANSWER_MAX, type Given, type Question } from "@spector/core/intake";
import { clsx } from "clsx";
import { CircleAlert } from "lucide-react";
import { useId } from "react";
import { FIELD, FirmField } from "../portal/firm-page";
import { PICK } from "./intake-frame";

/*
 * A firm's own questions, as someone outside it is asked them: one that hangs on another's answer comes in under it as
 * soon as they give that answer. What's to be read before they write anything is a note in the firm's tint.
 */

export function CaseQuestions({ questions, given, errors, onAnswer }: { questions: Question[]; given: Given; errors: Record<string, string>; onAnswer: (id: string, answer: string | string[]) => void }) {
  return questionsAsked(questions, given).map((q) => {
    const said = given[q.id];
    const text = typeof said === "string" ? said : "";
    if (q.type === "note")
      return (
        <p key={q.id} className="rounded-md bg-[var(--brand-soft)] px-5 py-4 font-medium text-pretty">
          {q.label}
        </p>
      );
    if (choicesOf(q).length) return <Choices key={q.id} question={q} picked={[said ?? []].flat()} error={errors[q.id]} onPick={(picked) => onAnswer(q.id, q.type === "many" ? picked : (picked[0] ?? ""))} />;
    return (
      <FirmField key={q.id} label={q.label} error={errors[q.id]} hint={q.help} optional={!q.required}>
        {(field) =>
          q.type === "long" ? (
            <textarea {...field} value={text} maxLength={LONG_ANSWER_MAX} rows={4} onChange={(e) => onAnswer(q.id, e.target.value)} className={clsx(FIELD, "resize-y py-3.5 leading-normal")} />
          ) : (
            <input
              {...field}
              type={q.type === "date" ? "date" : "text"}
              value={text}
              maxLength={q.type === "date" ? undefined : SHORT_ANSWER_MAX}
              autoComplete="off"
              onChange={(e) => onAnswer(q.id, e.target.value)}
              className={clsx(FIELD, "h-[54px]", q.type === "date" && "sm:max-w-[260px]")}
            />
          )
        }
      </FirmField>
    );
  });
}

function Choices({ question: q, picked, error, onPick }: { question: Question; picked: string[]; error?: string; onPick: (picked: string[]) => void }) {
  const note = useId();
  const any = q.type === "many";
  const choices = choicesOf(q);
  const help = [any ? "Choose any that apply." : null, q.help].filter(Boolean).join(" ");
  const about = error || help ? note : undefined;
  return (
    <fieldset role={any ? "group" : "radiogroup"} aria-describedby={about} {...(any ? null : { "aria-invalid": error ? true : undefined, "aria-required": q.required || undefined })}>
      <legend className="font-semibold">
        {q.label}
        {q.required ? null : <span className="ml-0.5 font-normal text-[#545d6e]"> Optional</span>}
      </legend>
      {help && !error ? (
        <p id={note} className="mt-0.5 text-[15px] leading-6 text-[#545d6e]">
          {help}
        </p>
      ) : null}
      <div className={clsx("mt-2.5 grid gap-3", choices.length > 2 ? "sm:grid-cols-2" : "grid-cols-2")}>
        {choices.map((choice) => (
          <label key={choice} className={clsx(PICK, "flex min-h-[54px] cursor-pointer items-center px-4 py-2.5 text-[17px] leading-snug", choices.length > 2 ? null : "justify-center text-center")}>
            <input
              type={any ? "checkbox" : "radio"}
              name={note}
              value={choice}
              checked={picked.includes(choice)}
              aria-invalid={any && error ? true : undefined}
              onChange={(e) => onPick(any ? (e.target.checked ? [...picked, choice] : picked.filter((p) => p !== choice)) : [choice])}
              className="sr-only"
            />
            {choice}
          </label>
        ))}
      </div>
      {error ? (
        <p id={note} className="mt-2 flex items-start gap-1.5 text-[15px] leading-6 text-[#a3172f]">
          <CircleAlert aria-hidden className="mt-1 size-4 shrink-0" />
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
