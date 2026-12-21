/*
 * Review tables' words and shapes, shared by the server and the screens (phase 5, slice 1). The database checks
 * every answer against its question's type; these say the same thing on screen.
 */

export const ANSWER_TYPES = ["text", "yes_no", "date", "number", "choice"] as const;
export type AnswerType = (typeof ANSWER_TYPES)[number];

/** What each answer type is called on screen. */
export const ANSWER_TYPE_LABELS: Record<AnswerType, string> = {
  text: "Text",
  yes_no: "Yes or no",
  date: "Date",
  number: "Number",
  choice: "Choice",
};

const NUMBER = /^-?\d{1,15}(\.\d{1,6})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Why an answer doesn't fit its question, before it is sent; null when it fits (or is empty, which clears it). */
export function answerProblem(type: AnswerType, answer: string, choices: string[] | null): string | null {
  const a = answer.trim();
  if (!a) return null;
  if (a.length > 5000) return "An answer is up to 5000 characters.";
  if (type === "yes_no" && !["yes", "no"].includes(a.toLowerCase())) return "Answer yes or no.";
  if (type === "number" && !NUMBER.test(a)) return "Enter a number, like 1200 or 12.5, without commas.";
  if (type === "date") {
    const d = new Date(`${a}T00:00:00Z`);
    if (!DAY.test(a) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== a) return "Enter a date.";
  }
  if (type === "choice" && !(choices ?? []).includes(a)) return "Choose one of the question's choices.";
  return null;
}

/** An answer as the grid shows it: Yes or No, a date in words, the rest as written. */
export function formatAnswer(type: AnswerType, answer: string): string {
  if (type === "yes_no") return answer === "yes" ? "Yes" : answer === "no" ? "No" : answer;
  if (type === "date" && DAY.test(answer)) {
    const d = new Date(`${answer}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()))
      return d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  }
  return answer;
}

/** A day in the firm's time zone: "Dec 20, 2026". */
export function formatDay(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" });
}

/** A moment in the firm's time zone: "Dec 20, 2026, 3:04 PM". */
export function formatMoment(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
