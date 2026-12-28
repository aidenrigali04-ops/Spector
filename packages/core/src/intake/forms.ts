/*
 * A firm's own intake forms (Phase 3): the questions a form asks, which of them someone is asked given what they've said
 * so far, and what they answered. The builder, the public page and the server all check with these; the database checks
 * the shape again. What every form asks (what it's about in their own words, who else is involved, how to reach them)
 * isn't here: a form can only word the first.
 */

export const QUESTION_TYPES = [
  { id: "one", label: "Choose one" },
  { id: "many", label: "Choose any" },
  { id: "yesno", label: "Yes or no" },
  { id: "short", label: "Short answer" },
  { id: "long", label: "Long answer" },
  { id: "date", label: "Date" },
  { id: "note", label: "A note to read" },
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number]["id"];

export interface Question {
  /** The form's own, kept while the question is: an answer and a follow-up name it. */
  id: string;
  type: QuestionType;
  /** The question, or what a note says. */
  label: string;
  help?: string;
  /** What there is to choose from: "one" and "many" only. */
  options?: string[];
  required?: boolean;
  /** Asked only when an earlier question was answered this way. */
  when?: { question: string; is: string };
}

export interface FormContent {
  /** How the form asks what it's about, in their own words. Every form asks it. */
  ask: { label: string; help: string };
  questions: Question[];
}

export const FORM_NAME_MAX = 60;
export const FORM_QUESTIONS_MAX = 20;
export const QUESTION_LABEL_MAX = 200;
export const QUESTION_HELP_MAX = 300;
export const QUESTION_OPTIONS_MAX = 12;
export const QUESTION_OPTION_MAX = 80;
export const SHORT_ANSWER_MAX = 200;
export const LONG_ANSWER_MAX = 2000;

const ID = /^[a-z0-9-]{1,40}$/;
const TYPES: readonly string[] = QUESTION_TYPES.map((t) => t.id);
const YES_NO = ["Yes", "No"] as const;

const chars = (s: string) => [...s].length;
const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** What someone can pick, for a question that's picked from; empty for one that's written. */
export function choicesOf(q: Pick<Question, "type" | "options">): readonly string[] {
  return q.type === "yesno" ? YES_NO : q.type === "one" || q.type === "many" ? (q.options ?? []) : [];
}

/** Whether a later question can be asked only for one of this one's answers: there's one answer, picked. */
export const canLead = (q: Question): boolean => q.type === "one" || q.type === "yesno";

/** How many questions a form asks: its own, and what it's about. A note asks nothing. */
export const questionCount = (form: FormContent): number => form.questions.filter((q) => q.type !== "note").length + 1;

export interface FormProblem {
  /** The question it's about; null for the form itself. */
  question: string | null;
  message: string;
}

/** A form as the builder or a template has it, checked and tidied. Every problem at once, said as the builder shows it. */
export function parseForm(raw: unknown): { ok: true; form: FormContent } | { ok: false; problems: FormProblem[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as { ask?: unknown; questions?: unknown };
  const problems: FormProblem[] = [];
  const ask = (r.ask && typeof r.ask === "object" ? r.ask : {}) as Record<string, unknown>;
  const label = str(ask.label);
  const help = str(ask.help);
  if (!label) problems.push({ question: null, message: "Say how the form asks what it's about" });
  else if (chars(label) > QUESTION_LABEL_MAX || chars(help) > QUESTION_HELP_MAX) problems.push({ question: null, message: "Shorten how the form asks what it's about" });

  const given = Array.isArray(r.questions) ? r.questions : [];
  if (given.length > FORM_QUESTIONS_MAX) problems.push({ question: null, message: `Keep the form to ${FORM_QUESTIONS_MAX} questions` });
  const questions: Question[] = [];
  for (const item of given.slice(0, FORM_QUESTIONS_MAX)) {
    const q = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const id = typeof q.id === "string" ? q.id : "";
    // A broken id or type is the page's fault: nothing to point at.
    if (!ID.test(id) || typeof q.type !== "string" || !TYPES.includes(q.type) || questions.some((x) => x.id === id)) {
      problems.push({ question: null, message: "Something in this form isn't a question Spector knows. Reload the page and try again." });
      continue;
    }
    const type = q.type as QuestionType;
    const say = (message: string) => problems.push({ question: id, message });
    const out: Question = { id, type, label: str(q.label) };
    if (!out.label) say(type === "note" ? "Write the note" : "Write the question");
    else if (chars(out.label) > QUESTION_LABEL_MAX) say(`Keep it to ${QUESTION_LABEL_MAX} characters`);
    if (type !== "note") {
      const under = str(q.help);
      if (chars(under) > QUESTION_HELP_MAX) say(`Keep the help to ${QUESTION_HELP_MAX} characters`);
      if (under) out.help = under;
      if (q.required === true) out.required = true;
    }
    if (type === "one" || type === "many") {
      const options = (Array.isArray(q.options) ? q.options : []).map(str).filter(Boolean);
      if (options.length < 2) say("Give them at least two answers to choose from");
      else if (options.length > QUESTION_OPTIONS_MAX) say(`Keep it to ${QUESTION_OPTIONS_MAX} answers`);
      else if (new Set(options.map((o) => o.toLowerCase())).size < options.length) say("Two of the answers are the same");
      else if (options.some((o) => chars(o) > QUESTION_OPTION_MAX)) say(`Keep each answer to ${QUESTION_OPTION_MAX} characters`);
      out.options = options;
    }
    if (q.when && typeof q.when === "object") {
      const when = q.when as Record<string, unknown>;
      const is = str(when.is);
      const lead = questions.find((x) => x.id === when.question && canLead(x));
      if (!lead) say("The question this one depends on has to come before it");
      else if (!choicesOf(lead).includes(is)) say(`"${is}" isn't one of the answers to "${lead.label}" any more`);
      else out.when = { question: lead.id, is };
    }
    questions.push(out);
  }
  return problems.length ? { ok: false, problems } : { ok: true, form: { ask: { label, help }, questions } };
}

/** What someone has said so far, by question: one answer, or several for "many". */
export type Given = Record<string, string | string[] | undefined>;

/** The questions someone is asked, given what they've said so far. One whose lead isn't asked isn't either. */
export function questionsAsked(questions: readonly Question[], given: Given): Question[] {
  const asked: Question[] = [];
  for (const q of questions) {
    if (!q.when || (asked.some((x) => x.id === q.when!.question) && given[q.when.question] === q.when.is)) asked.push(q);
  }
  return asked;
}

/** An answer as it's kept: with the question as it was asked, so a form changed later doesn't change what they said. */
export interface FormAnswer {
  id: string;
  type: Exclude<QuestionType, "note">;
  question: string;
  answer: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: string) => {
  if (!DAY.test(s)) return false;
  const at = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === s && s >= "1900-01-01" && s <= "2200-12-31";
};

/** What they said, checked against the questions they were asked. An answer to one they weren't is left out. */
export function parseAnswers(questions: readonly Question[], raw: unknown): { ok: true; answers: FormAnswer[] } | { ok: false; errors: Record<string, string> } {
  const given: Given = {};
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  for (const q of questions) {
    const v = Object.hasOwn(source, q.id) ? source[q.id] : undefined;
    given[q.id] = Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => x.trim()) : typeof v === "string" ? v.trim() : undefined;
  }
  const errors: Record<string, string> = {};
  const answers: FormAnswer[] = [];
  for (const q of questionsAsked(questions, given)) {
    if (q.type === "note") continue;
    const said = [given[q.id] ?? []].flat().filter(Boolean);
    if (said.length === 0) {
      if (q.required) errors[q.id] = q.type === "one" || q.type === "many" || q.type === "yesno" ? "Choose an answer" : q.type === "date" ? "Add a date" : "Add an answer";
      continue;
    }
    const choices = choicesOf(q);
    if (choices.length) {
      const picked = choices.filter((c) => said.includes(c));
      if (picked.length !== new Set(said).size || (q.type !== "many" && picked.length > 1)) errors[q.id] = "Choose one of the answers";
      else answers.push({ id: q.id, type: q.type, question: q.label, answer: picked });
      continue;
    }
    const text = said[0]!;
    const max = q.type === "long" ? LONG_ANSWER_MAX : SHORT_ANSWER_MAX;
    if (q.type === "date" && !isDay(text)) errors[q.id] = "Enter a full date";
    else if (chars(text) > max) errors[q.id] = `Keep this to ${max} characters`;
    else answers.push({ id: q.id, type: q.type, question: q.label, answer: [text] });
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers };
}

export const PARTY_ROLE_MAX = 100;

/** Who each person someone named is to them, where they said: by the name as it's kept, a line each. */
export function rolesOf(raw: unknown, names: readonly string[]): Record<string, string> {
  const roles: Record<string, string> = {};
  for (const item of Array.isArray(raw) ? raw.slice(0, 50) : []) {
    const p = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const name = typeof p.name === "string" ? p.name.trim().toLowerCase() : "";
    const role = [...str(p.role)].slice(0, PARTY_ROLE_MAX).join("");
    const kept = names.find((n) => n.toLowerCase() === name);
    if (kept && role && !Object.hasOwn(roles, kept)) roles[kept] = role;
  }
  return roles;
}
