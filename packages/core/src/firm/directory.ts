import { INQUIRY_NAME_MAX, INQUIRY_PARTIES_MAX, splitParties } from "../intake/intake";
import { COMMON_LANGUAGES, MEETS, readLegalNeed, type LegalNeed, type MeetId } from "./legal-needs";
import { FEE_MODELS, PRACTICE_AREAS, US_STATES, type FeeModelId } from "./profile";

/*
 * S4: the lawyer directory and student profiles (docs/phases/s-site-and-directory.md). The lists and checks shared by
 * the forms and the server. The database holds the same limits (20261224011290_lawyer_directory).
 */

export const SCHOOL_YEARS = [
  { id: "1l", label: "First year (1L)", short: "First-year law student" },
  { id: "2l", label: "Second year (2L)", short: "Second-year law student" },
  { id: "3l", label: "Third year (3L)", short: "Third-year law student" },
  { id: "part_time", label: "Part-time or evening", short: "Part-time law student" },
  { id: "llm", label: "LL.M.", short: "LL.M. student" },
  { id: "graduate", label: "Recent graduate", short: "Law graduate" },
] as const;
export type SchoolYear = (typeof SCHOOL_YEARS)[number]["id"];

export const SCHOOL_MAX = 120;
export const SKILLS_MAX = 10;
export const SKILL_MAX = 40;

const TERM = /^(spring|summer|fall)-(20\d{2})$/;
export const isTerm = (v: unknown): v is string => typeof v === "string" && TERM.test(v);

/** "Summer 2027" from "summer-2027". */
export function termLabel(term: string): string {
  const m = TERM.exec(term);
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}` : term;
}

/** The next six terms a student can start in, from the one under way. */
export function upcomingTerms(now: Date): { id: string; label: string }[] {
  const names = ["spring", "summer", "fall"];
  const month = now.getUTCMonth();
  const from = month < 4 ? 0 : month < 8 ? 1 : 2;
  return Array.from({ length: 6 }, (_, i) => {
    const id = `${names[(from + i) % 3]}-${now.getUTCFullYear() + Math.floor((from + i) / 3)}`;
    return { id, label: termLabel(id) };
  });
}

/** "Second-year law student at Kingsbridge Law School". */
export function studentLine(school?: string | null, year?: string | null): string {
  const what = SCHOOL_YEARS.find((y) => y.id === year)?.short ?? "Law student";
  return school ? `${what}${year === "graduate" ? "," : " at"} ${school}` : what;
}

// ───────────────────────────── search ─────────────────────────────

export const DIRECTORY_PAGE = 20;

export interface DirectoryQuery {
  /** The words typed, each matched somewhere on the page. */
  words: string[];
  /** The words as typed, for the box. */
  q: string;
  area: string | null;
  state: string | null;
  /** Students only. */
  term: string | null;
  /** Lawyers only: a language they work in, how they meet, how they charge, and a free first consultation. */
  language: string | null;
  meets: MeetId | null;
  fee: FeeModelId | null;
  free: boolean;
  /** Lawyers only: what the words were read as, unless every area was asked for. Never set over a choice made. */
  read: LegalNeed | null;
  /** Asked for the exact words, whatever they might mean. */
  everyArea: boolean;
  page: number;
}

/** Words that say who you're looking for, not which one. */
const FILLER = new Set(["a", "an", "and", "the", "in", "near", "who", "speaks", "for", "lawyer", "lawyers", "attorney", "attorneys", "law", "intern", "interns", "student", "students"]);

/** A directory search from the address: anything that isn't on a list is ignored. */
export function parseDirectoryQuery(raw: Record<string, string | string[] | undefined>, kind: "lawyer" | "student" = "student"): DirectoryQuery {
  const one = (k: string) => {
    const v = raw[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const q = one("q").replace(/\s+/g, " ").slice(0, 100);
  const page = Number(one("page"));
  const read = kind === "lawyer" && q && one("area") !== "all" ? readLegalNeed(q) : null;
  const understood = read && (read.area || read.state || read.language) ? read : null;
  return {
    q,
    words: [...new Set((understood ? understood.rest : q.toLowerCase()).split(/[\s,;.!?]+/).filter((w) => w && !FILLER.has(w)))].slice(0, 8),
    language: COMMON_LANGUAGES.find((l) => l.toLowerCase() === one("language").toLowerCase()) ?? null,
    meets: MEETS.find((m) => m.id === one("meets"))?.id ?? null,
    fee: FEE_MODELS.find((f) => f.id === one("fee"))?.id ?? null,
    free: one("free") === "1",
    read: understood,
    everyArea: one("area") === "all",
    area: PRACTICE_AREAS.find((p) => p.id === one("area"))?.id ?? null,
    state: US_STATES.find((s) => s.code === one("state").toUpperCase())?.code ?? null,
    term: isTerm(one("term")) ? one("term") : null,
    page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
  };
}

// ───────────────────────────── forms ─────────────────────────────

type Checked<T, F extends string> = { ok: true; value: T } | { ok: false; errors: Partial<Record<F, string>> };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const line = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const body = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const size = (s: string) => [...s].length;
const answer = <T, F extends string>(errors: Partial<Record<F, string>>, value: T): Checked<T, F> =>
  Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };

export const MESSAGE_MAX = 2000;

export interface ConsultationAsk {
  name: string;
  email: string;
  phone: string | null;
  message: string;
  /** Everyone else involved, for the lawyer's conflict check. */
  others: string[];
}
export function parseConsultation(raw: Record<string, unknown>): Checked<ConsultationAsk, keyof ConsultationAsk> {
  const errors: Partial<Record<keyof ConsultationAsk, string>> = {};
  const name = line(raw.name);
  const email = line(raw.email).toLowerCase();
  const phone = line(raw.phone);
  const message = body(raw.message);
  const others = splitParties(typeof raw.others === "string" ? raw.others : "");
  if (!name) errors.name = "Add your name";
  else if (size(name) > 120) errors.name = "Keep your name to 120 characters";
  if (!EMAIL.test(email) || email.length > 254) errors.email = "Add an email address they can reply to";
  if (phone && !/^[+()\d\s.x-]{3,40}$/i.test(phone)) errors.phone = "Check the phone number";
  if (!message) errors.message = "Say what it's about, in a line or two";
  else if (size(message) > MESSAGE_MAX) errors.message = `Keep it to ${MESSAGE_MAX} characters`;
  if (others.length > INQUIRY_PARTIES_MAX) errors.others = `List up to ${INQUIRY_PARTIES_MAX} people or businesses`;
  else if (others.some((o) => size(o) > INQUIRY_NAME_MAX)) errors.others = `Keep each name to ${INQUIRY_NAME_MAX} characters`;
  return answer(errors, { name, email, phone: phone || null, message, others });
}

export interface InterviewAsk {
  message: string;
  /** ISO instants, soonest first. */
  times: string[];
}
export function parseInterview(raw: Record<string, unknown>, now: Date): Checked<InterviewAsk, keyof InterviewAsk> {
  const errors: Partial<Record<keyof InterviewAsk, string>> = {};
  const message = body(raw.message);
  if (!message) errors.message = "Write a short message";
  else if (size(message) > MESSAGE_MAX) errors.message = `Keep it to ${MESSAGE_MAX} characters`;
  const stamps = (Array.isArray(raw.times) ? raw.times : []).filter((t) => typeof t === "string" && t !== "").map((t) => Date.parse(t as string));
  const times = [...new Set(stamps)].sort((a, b) => a - b);
  if (times.length === 0) errors.times = "Offer at least one time";
  else if (times.some((t) => Number.isNaN(t))) errors.times = "Check the times";
  else if (times.length > 3) errors.times = "Offer up to three times";
  else if (times.some((t) => t <= now.getTime())) errors.times = "Offer times that haven't passed";
  return answer(errors, { message, times: errors.times ? [] : times.map((t) => new Date(t).toISOString()) });
}

export interface BarAdmissionInput {
  state: string;
  barNumber: string;
  admittedYear: number | null;
}
export function parseBarAdmission(raw: Record<string, unknown>, now: Date): Checked<BarAdmissionInput, keyof BarAdmissionInput> {
  const errors: Partial<Record<keyof BarAdmissionInput, string>> = {};
  const state = US_STATES.find((s) => s.code === raw.state)?.code;
  if (!state) errors.state = "Choose a state";
  const barNumber = line(raw.barNumber);
  if (!/[0-9A-Za-z]/.test(barNumber) || size(barNumber) > 40) errors.barNumber = "Add your bar number";
  const yearText = line(String(raw.admittedYear ?? ""));
  const year = yearText ? Number(yearText) : null;
  if (year !== null && !(Number.isInteger(year) && year >= 1940 && year <= now.getUTCFullYear())) errors.admittedYear = "Check the year";
  return answer(errors, { state: state ?? "", barNumber, admittedYear: year });
}
