import { choicesOf, type FormContent, type Question } from "@spector/core/intake";
import { clsx } from "clsx";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { FirmTheme, type FirmBrand } from "../portal/firm-page";

/*
 * An intake form as the firm looks it over: every question on one page in the firm's colour, including those asked only
 * after a certain answer. Nothing here can be answered; the people it's for get it a step at a time, larger, at the
 * firm's intake address (components/intake).
 */

/** When a question is asked, for one that hangs on another's answer; null for one everybody is asked. */
export function askedIf(questions: readonly Question[], at: number): string | null {
  const when = questions[at]?.when;
  if (!when) return null;
  // Right under the question it hangs on, or under others that hang on it, the answer alone says enough.
  let i = at - 1;
  while (i >= 0 && questions[i]!.when?.question === when.question) i--;
  if (questions[i]?.id === when.question) return `If they answer “${when.is}”`;
  const lead = questions.find((q) => q.id === when.question);
  return `If they answer “${when.is}” to “${lead?.label ?? ""}”`;
}

const BOX = "rounded-md border-[1.5px] border-[#aab1bd] bg-white px-3 py-2 text-[#646d7c]";
const HELP = "text-[15px] leading-6 text-pretty break-words text-[#545d6e]";

/** One question, as it's asked. */
export function QuestionLook({ question: q }: { question: Question }) {
  if (q.type === "note") return <p className="rounded-md bg-[var(--brand-soft)] px-4 py-3 text-base font-medium text-pretty break-words">{q.label}</p>;
  const choices = choicesOf(q);
  return (
    <>
      <p className="text-base font-semibold text-pretty break-words">
        {q.label}
        {q.required ? null : <span className="font-normal text-[#545d6e]"> Optional</span>}
      </p>
      {/* Where a client reads it: over what they choose from, and under what they type in. */}
      {q.help && choices.length ? <p className={clsx(HELP, "mt-0.5")}>{q.help}</p> : null}
      {choices.length ? (
        <ul className="mt-2.5 flex flex-wrap gap-2">
          {choices.map((c, i) => (
            <li key={i} className="max-w-full rounded-md border-[1.5px] border-[#cfd4dc] bg-white px-3.5 py-1.5 text-[15px] leading-6 font-medium break-words">
              {c}
            </li>
          ))}
        </ul>
      ) : (
        <div aria-hidden className={clsx(BOX, "mt-2.5 text-[15px] leading-6", q.type === "long" ? "h-[84px]" : "h-[42px]")}>
          {q.type === "date" ? "Month, day, year" : null}
        </div>
      )}
      {q.help && !choices.length ? <p className={clsx(HELP, "mt-1.5")}>{q.help}</p> : null}
    </>
  );
}

/** The sheet a form is drawn on: the firm, the form's name on its colour, and what's under. */
export function FormSheet({ brand, title, foot, children }: { brand: FirmBrand; title: ReactNode; foot: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-white">
      <FirmTheme brand={brand}>
        <div className="bg-[var(--brand)] px-5 py-4 text-[var(--brand-on)] sm:px-7">
          <p className="font-semibold break-words">{brand.firm}</p>
          <div className="mt-2 text-2xl leading-tight font-semibold tracking-[-0.01em] text-balance break-words">{title}</div>
        </div>
        {children}
        <div className="border-t border-[#e8eaee] bg-[#fafbfc] px-5 py-3.5 text-[15px] leading-6 text-[#545d6e] sm:px-7">{foot}</div>
      </FirmTheme>
    </div>
  );
}

/** A whole form, to look over before using or publishing it. */
export function FormLook({ brand, name, form }: { brand: FirmBrand; name: string; form: FormContent }) {
  const questions: Question[] = [...form.questions, { id: "ask", type: "long", label: form.ask.label, help: form.ask.help, required: true }];
  return (
    <FormSheet
      brand={brand}
      title={<h2>{name}</h2>}
      foot={
        <p className="flex gap-2.5">
          <Lock aria-hidden className="mt-1 size-4 shrink-0" />
          <span>Then who else is involved, and how to reach them. Every form asks these, for the conflict check.</span>
        </p>
      }
    >
      <ol className="flex flex-col gap-6 px-5 py-6 sm:px-7">
        {questions.map((q, i) => {
          const only = askedIf(questions, i);
          return (
            <li key={q.id} className={only ? "border-l-[3px] border-[#cbd6e6] pl-4" : undefined}>
              {only ? <p className="mb-0.5 text-sm text-pretty break-words text-[#545d6e]">{only}</p> : null}
              <QuestionLook question={q} />
            </li>
          );
        })}
      </ol>
    </FormSheet>
  );
}
