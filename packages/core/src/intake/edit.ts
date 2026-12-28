import { canLead, choicesOf, FORM_QUESTIONS_MAX, LONG_ANSWER_MAX, QUESTION_TYPES, type FormContent, type Question, type QuestionType } from "./forms";

/*
 * Changing a form as the builder does (Phase 3): a question added, moved, copied, removed or reworded. A follow-up keeps
 * hanging on its question's answer as that's reworded; it's asked of everybody once the question no longer comes before it,
 * or no longer has that answer. `freed` names those, so whoever moved something is told.
 */

export interface Edited {
  questions: Question[];
  /** Asked of everybody now, and weren't before. */
  freed: Question[];
}

/** Lets go of follow-ups that have nothing to hang on any more. */
export function settle(questions: readonly Question[]): Edited {
  const freed: Question[] = [];
  const out: Question[] = [];
  for (const q of questions) {
    const lead = q.when && out.find((x) => x.id === q.when!.question);
    if (!q.when || (lead && canLead(lead) && choicesOf(lead).includes(q.when.is))) out.push(q);
    else {
      const { when: _, ...rest } = q;
      freed.push(rest);
      out.push(rest);
    }
  }
  return { questions: out, freed };
}

/** A new question, for its words to be written. */
export function newQuestion(type: QuestionType, id: string): Question {
  return { id, type, label: "", ...(type === "one" || type === "many" ? { options: ["", ""] } : null) };
}

export const roomFor = (questions: readonly Question[]): boolean => questions.length < FORM_QUESTIONS_MAX;

/** Puts one in before the question now at `at`; at the end past the last. */
export function place(questions: readonly Question[], q: Question, at: number): Question[] {
  return [...questions.slice(0, at), q, ...questions.slice(at)];
}

/** Moves one to before the question now at `to`, as the list stands with it still in its place. */
export function moveTo(questions: readonly Question[], id: string, to: number): Edited {
  const from = questions.findIndex((q) => q.id === id);
  if (from < 0) return { questions: [...questions], freed: [] };
  const rest = questions.filter((q) => q.id !== id);
  return settle(place(rest, questions[from]!, to > from ? to - 1 : to));
}

/** A copy, right after it. Follow-ups stay with the first. */
export function copyAfter(questions: readonly Question[], id: string, copy: string): Question[] {
  const at = questions.findIndex((q) => q.id === id);
  return at < 0 ? [...questions] : place(questions, { ...structuredClone(questions[at]!), id: copy }, at + 1);
}

export const without = (questions: readonly Question[], id: string): Edited => settle(questions.filter((q) => q.id !== id));

/** Changes one question's own words or rules. */
export const reword = (questions: readonly Question[], id: string, next: Partial<Omit<Question, "id" | "type">>): Question[] =>
  questions.map((q) => (q.id === id ? { ...q, ...next } : q));

/** Rewords one of its answers, and with it what its follow-ups wait for. */
export function rewordOption(questions: readonly Question[], id: string, at: number, text: string): Question[] {
  const was = questions.find((q) => q.id === id)?.options;
  if (!was || at >= was.length) return [...questions];
  // Two answers that read the same: the follow-ups are the first one's.
  const theirs = was.indexOf(was[at]!) === at;
  return questions.map((q) => {
    if (q.id === id) return { ...q, options: was.map((o, i) => (i === at ? text : o)) };
    return theirs && q.when?.question === id && q.when.is === was[at] ? { ...q, when: { question: id, is: text } } : q;
  });
}

/** Takes one of its answers away; what was asked only after it is asked of everybody. */
export function dropOption(questions: readonly Question[], id: string, at: number): Edited {
  return settle(questions.map((q) => (q.id === id ? { ...q, options: (q.options ?? []).filter((_, i) => i !== at) } : q)));
}

/** The questions one can hang on: earlier ones with a single answer, already worded. */
export function leadsFor(questions: readonly Question[], id: string): Question[] {
  const at = questions.findIndex((q) => q.id === id);
  return questions.slice(0, Math.max(at, 0)).filter((q) => canLead(q) && q.label.trim() !== "" && choicesOf(q).some((c) => c.trim() !== ""));
}

const TYPES: readonly string[] = QUESTION_TYPES.map((t) => t.id);
const ID = /^[a-z0-9-]{1,40}$/;

/**
 * A form as it's being written, for keeping: known questions with whatever is half done left as it is. Null when it isn't
 * a form at all. parseForm says what's still missing, when it's published.
 */
export function draftOf(raw: unknown): FormContent | null {
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, LONG_ANSWER_MAX) : "");
  const r = raw as { ask?: { label?: unknown; help?: unknown }; questions?: unknown } | null;
  if (!r || typeof r !== "object" || !r.ask || typeof r.ask !== "object" || !Array.isArray(r.questions) || r.questions.length > FORM_QUESTIONS_MAX) return null;
  const questions: Question[] = [];
  for (const item of r.questions as unknown[]) {
    const q = item as Partial<Record<keyof Question, unknown>> | null;
    if (!q || typeof q !== "object" || typeof q.id !== "string" || !ID.test(q.id) || !TYPES.includes(q.type as string) || questions.some((x) => x.id === q.id)) return null;
    const out: Question = { id: q.id, type: q.type as QuestionType, label: text(q.label) };
    if (text(q.help)) out.help = text(q.help);
    if (out.type === "one" || out.type === "many") out.options = (Array.isArray(q.options) ? q.options : []).slice(0, 40).map(text);
    if (q.required === true && out.type !== "note") out.required = true;
    const when = q.when as { question?: unknown; is?: unknown } | undefined;
    if (when && typeof when === "object" && typeof when.question === "string") out.when = { question: when.question, is: text(when.is) };
    questions.push(out);
  }
  return { ask: { label: text(r.ask.label), help: text(r.ask.help) }, questions };
}
