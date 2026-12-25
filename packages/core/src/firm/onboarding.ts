import { isTerm, parseBarAdmission, SCHOOL_MAX, SCHOOL_YEARS, SKILL_MAX, SKILLS_MAX, type BarAdmissionInput, type SchoolYear } from "./directory";
import { CONSULT_FEE_MAX, CONSULT_LENGTHS, MEETS, type MeetId } from "./legal-needs";
import { BIO_MAX, HEADLINE_MAX, parseCertifications, parseExperience, splitLanguages, type Certification, type Experience } from "./member-profile";
import { FIRM_NAME_MAX, FIRM_SIZES, isTimeZone, PRACTICE_AREAS, US_STATES, type PracticeAreaId } from "./profile";

/*
 * S2: the onboarding a new person goes through after sign-up (docs/phases/s-site-and-directory.md). One list of
 * choices and one check, shared by the form (to show the choices) and the server (to refuse anything else).
 */

/** Who is signing up. A lawyer's title says "Attorney"; staff pick their own word; a student has no firm title. */
export const ONBOARDING_ROLES = [
  { id: "attorney", label: "Lawyer", title: "Attorney", persona: "lawyer" },
  { id: "paralegal", label: "Paralegal", title: "Paralegal", persona: "lawyer" },
  { id: "staff", label: "Other legal staff", title: "Legal staff", persona: "lawyer" },
  { id: "student", label: "Law student", title: null, persona: "student" },
] as const;
export type OnboardingRole = (typeof ONBOARDING_ROLES)[number]["id"];

/**
 * Who the workspace is for. "joining" makes nothing: the person's firm is already on Spector, and its owner or an
 * admin adds them (Settings → Team), so no list of firms is ever shown to a stranger.
 */
export const ONBOARDING_SETUPS = [
  { id: "solo", label: "Just me", hint: "A workspace for your own practice." },
  { id: "firm", label: "My firm", hint: "You'll be its owner and can add your team." },
  { id: "joining", label: "My firm already uses Spector", hint: "Your firm's owner or an admin adds you." },
] as const;
export type OnboardingSetup = (typeof ONBOARDING_SETUPS)[number]["id"];

export const ANSWER_LENGTHS = [
  { id: "short", label: "Short", hint: "The answer first, in a few lines." },
  { id: "standard", label: "Thorough", hint: "The answer, then the reasoning behind it." },
] as const;

export const CITATION_STYLES = [
  { id: "bluebook", label: "Bluebook", hint: "Brown v. Bd. of Educ., 347 U.S. 483 (1954)" },
  { id: "plain", label: "Plain", hint: "Brown v. Board of Education (1954)" },
] as const;

export const PERSON_NAME_MAX = 120;

/** What onboarding saves, checked. */
export interface Onboarding {
  name: string;
  role: OnboardingRole;
  title: string | null;
  persona: "lawyer" | "student";
  /** A lawyer starts as a practicing lawyer on their profile (S3); anyone else's profile stays inside the firm. */
  practicingLawyer: boolean;
  /** A law student's school and year start their profile (S4); null for anyone else. */
  school: string | null;
  schoolYear: SchoolYear | null;
  /** When a student wants to start; null is any time. */
  internTerm: string | null;
  firmName: string;
  size: string;
  states: string[];
  practiceAreas: string[];
  answerLength: "short" | "standard";
  citationStyle: "bluebook" | "plain";
  jurisdiction: string | null;
  timezone: string | null;
  /** A lawyer's bar admissions, when they came to claim a page (S5): checked by Spector's staff before it is listed. */
  bars: BarAdmissionInput[];
  /** What a lawyer's or a student's page says: one line, a few more, and what they've done. */
  headline: string | null;
  bio: string | null;
  experience: Experience[];
  /** Who certified a lawyer, asked only when what they wrote says someone did (S7). */
  certifications: Certification[];
  /** A student's, from a typed list. */
  skills: string[];
  /** What clients ask first, for a lawyer's page: the first consultation, how they meet. */
  consultFee: number | null;
  consultMinutes: number | null;
  meets: MeetId[];
}

/** The most admissions onboarding takes; the rest go in Settings → Your profile. */
export const ONBOARDING_BARS_MAX = 5;

export type BarRow = { state: string; barNumber: string; admittedYear: string };
export type BarRowErrors = Partial<Record<keyof BarRow, string>>;

/**
 * Checks the bar step's rows. A row with no number and no year was never filled in, so it is left out; `required` asks
 * for at least one. `errors` has one entry per row given.
 */
export function parseBarRows(rows: readonly BarRow[], now: Date, required = false): { bars: BarAdmissionInput[]; errors: BarRowErrors[]; ok: boolean } {
  const filled = rows.map((r) => Boolean(text(r.barNumber) || text(r.admittedYear)));
  const bars: BarAdmissionInput[] = [];
  const errors = rows.map((r, i): BarRowErrors => {
    if (!filled[i] && !(required && i === 0 && !filled.includes(true))) return {};
    const checked = parseBarAdmission(r, now);
    if (!checked.ok) return checked.errors;
    if (bars.some((b) => b.state === checked.value.state)) return { state: "You already added this state" };
    bars.push(checked.value);
    return {};
  });
  return { bars, errors, ok: errors.every((e) => Object.keys(e).length === 0) };
}

/** The rows in what a form sent; anything that isn't a row is dropped. */
function barRows(raw: unknown): BarRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, ONBOARDING_BARS_MAX).map((r) => {
    const row = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    return { state: text(row.state), barNumber: text(row.barNumber), admittedYear: text(row.admittedYear) };
  });
}

export type OnboardingField = "name" | "role" | "school" | "setup" | "firmName" | "size" | "states" | "practiceAreas" | "bars" | "headline" | "bio" | "experience" | "certifications" | "skills" | "consultFee" | "answerLength" | "citationStyle";

const STATE_CODES: readonly string[] = US_STATES.map((s) => s.code);
const PRACTICE_IDS: readonly string[] = PRACTICE_AREAS.map((p) => p.id);
/** A firm's sizes, without "Just me" (that is the solo setup). */
export const TEAM_SIZES = FIRM_SIZES.filter((s) => s.id !== "solo");
const TEAM_SIZE_IDS: readonly string[] = TEAM_SIZES.map((s) => s.id);

const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
/** Every value of `raw` that is on `list`, once each, in the list's order; null when anything else is there. */
function pick(raw: unknown, list: readonly string[]): string[] | null {
  if (!Array.isArray(raw) || !raw.every((v) => typeof v === "string" && list.includes(v))) return null;
  return list.filter((v) => raw.includes(v));
}

/** A firm name to start from: "Dana Okafor Law" for a solo lawyer, empty for a firm (they type its real name). */
export function suggestedFirmName(name: string, setup: OnboardingSetup, role?: OnboardingRole | null): string {
  const n = text(name);
  // A student isn't a law practice, so their workspace never sounds like one.
  if (role === "student") return setup === "solo" && n ? `${n}'s workspace`.slice(0, FIRM_NAME_MAX) : "";
  return setup === "solo" && n ? `${n} Law`.slice(0, FIRM_NAME_MAX) : "";
}

/** What each area helps with, as a client would say it, to finish "I help people with ...". */
const HELPS_WITH: Record<PracticeAreaId, string> = {
  bankruptcy: "debt they can't pay",
  business: "their businesses",
  criminal_defense: "criminal charges",
  employment: "problems at work",
  estate_planning: "wills and trusts",
  family: "divorce and custody",
  immigration: "visas and citizenship",
  intellectual_property: "protecting their ideas",
  litigation: "lawsuits",
  personal_injury: "injury claims",
  real_estate: "homes and leases",
  tax: "tax trouble",
};

/** A headline to start from, by the first three areas: "I help people with wills and trusts, and divorce and custody." Empty with no areas. */
export function suggestedHeadline(areas: readonly PracticeAreaId[]): string {
  const helps = areas.slice(0, 3).map((a) => HELPS_WITH[a]);
  if (helps.length === 0) return "";
  // A comma before the last "and", since most of these have an "and" of their own.
  return `I help people with ${helps.length === 1 ? helps[0] : `${helps.slice(0, -1).join(", ")}, and ${helps.at(-1)}`}.`;
}

/** The state a new person's research starts in: the first state they practice in, by its full name. */
export function jurisdictionFor(states: readonly string[]): string | null {
  const first = states[0];
  return first ? (US_STATES.find((s) => s.code === first)?.name ?? null) : null;
}

/**
 * Checks onboarding's answers, field by field, and reports every problem at once. "joining" is never saved (it makes
 * nothing), so it is refused here too. A solo workspace is size "solo"; a firm picks a team size.
 */
export function parseOnboarding(
  raw: unknown,
  now: Date = new Date(),
): { ok: true; value: Onboarding } | { ok: false; errors: Partial<Record<OnboardingField, string>> } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: Partial<Record<OnboardingField, string>> = {};

  const name = text(r.name);
  if (!name) errors.name = "Add your name";
  else if ([...name].length > PERSON_NAME_MAX) errors.name = `Keep your name to ${PERSON_NAME_MAX} characters`;

  const role = ONBOARDING_ROLES.find((x) => x.id === r.role);
  if (!role) errors.role = "Choose what you do";

  const student = role?.id === "student";
  const school = student ? text(r.school) : "";
  if (student && !school) errors.school = "Add your school";
  else if ([...school].length > SCHOOL_MAX) errors.school = `Keep the school to ${SCHOOL_MAX} characters`;
  const schoolYear = student ? (SCHOOL_YEARS.find((y) => y.id === r.schoolYear)?.id ?? null) : null;

  const setup = r.setup;
  if (setup !== "solo" && setup !== "firm") errors.setup = "Choose who the workspace is for";

  const firmName = text(r.firmName);
  if (!firmName) errors.firmName = setup === "solo" ? "Add a name for your practice" : "Add your firm's name";
  else if ([...firmName].length > FIRM_NAME_MAX) errors.firmName = `Keep the name to ${FIRM_NAME_MAX} characters`;

  let size = "solo";
  if (setup === "firm") {
    if (typeof r.size === "string" && TEAM_SIZE_IDS.includes(r.size)) size = r.size;
    else errors.size = "Choose how many people work there";
  }

  const states = pick(r.states, STATE_CODES);
  if (!states || states.length === 0) errors.states = "Choose at least one state";
  const practiceAreas = pick(r.practiceAreas, PRACTICE_IDS);
  if (!practiceAreas || practiceAreas.length === 0) errors.practiceAreas = "Choose at least one practice area";

  // Only a lawyer has admissions to check.
  const bar = parseBarRows(role?.id === "attorney" ? barRows(r.bars) : [], now);
  if (!bar.ok) errors.bars = "Check your bar admissions";

  // Only a lawyer or a student has a page, and only a lawyer's has clients to tell. All of it is optional.
  const lawyer = role?.id === "attorney";
  const headline = lawyer || student ? text(r.headline) : "";
  if ([...headline].length > HEADLINE_MAX) errors.headline = `Keep the headline to ${HEADLINE_MAX} characters`;
  // The bio keeps its line breaks.
  const bio = (lawyer || student) && typeof r.bio === "string" ? r.bio.trim() : "";
  if ([...bio].length > BIO_MAX) errors.bio = `Keep it to ${BIO_MAX.toLocaleString("en-US")} characters`;
  const experience = parseExperience(lawyer || student ? r.experience : []);
  if (!experience.ok) errors.experience = experience.error;
  const certifications = parseCertifications(lawyer ? r.certifications : [], now);
  if (!certifications.ok) errors.certifications = certifications.error;
  const skills = student && typeof r.skills === "string" ? splitLanguages(r.skills) : [];
  if (skills.length > SKILLS_MAX) errors.skills = `List up to ${SKILLS_MAX} skills`;
  else if (skills.some((s) => [...s].length > SKILL_MAX)) errors.skills = `Keep each skill to ${SKILL_MAX} characters`;
  const fee = lawyer ? text(r.consultFee) : "";
  const consultFee = fee === "" ? null : Number(fee);
  if (consultFee !== null && !(Number.isInteger(consultFee) && consultFee >= 0 && consultFee <= CONSULT_FEE_MAX)) errors.consultFee = `Enter whole dollars, up to $${CONSULT_FEE_MAX.toLocaleString("en-US")}`;
  const consultMinutes = consultFee === null ? null : (CONSULT_LENGTHS.find((m) => String(m) === r.consultMinutes) ?? null);
  const sentMeets: unknown[] = lawyer && Array.isArray(r.meets) ? r.meets : [];
  const meets = MEETS.map((m) => m.id).filter((id) => sentMeets.includes(id));

  const answerLength = r.answerLength === "short" || r.answerLength === "standard" ? r.answerLength : null;
  if (!answerLength) errors.answerLength = "Choose how long answers should be";
  const citationStyle = r.citationStyle === "bluebook" || r.citationStyle === "plain" ? r.citationStyle : null;
  if (!citationStyle) errors.citationStyle = "Choose a citation style";

  const timezone = typeof r.timezone === "string" && isTimeZone(r.timezone) ? r.timezone : null;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      role: role!.id,
      title: role!.title,
      persona: role!.persona,
      practicingLawyer: role!.id === "attorney",
      school: school || null,
      schoolYear,
      internTerm: student && isTerm(r.internTerm) ? r.internTerm : null,
      firmName,
      size,
      states: states!,
      practiceAreas: practiceAreas!,
      answerLength: answerLength!,
      citationStyle: citationStyle!,
      // The state research starts in: the one they chose among their states, or the first of them.
      jurisdiction: jurisdictionFor(typeof r.jurisdiction === "string" && states!.includes(r.jurisdiction) ? [r.jurisdiction] : states!),
      timezone,
      bars: bar.bars,
      headline: headline || null,
      bio: bio || null,
      experience: experience.ok ? experience.value : [],
      certifications: certifications.ok ? certifications.value : [],
      skills,
      consultFee,
      consultMinutes,
      meets,
    },
  };
}
