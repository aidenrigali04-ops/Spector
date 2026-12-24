import { isTerm, SCHOOL_MAX, SCHOOL_YEARS, SKILL_MAX, SKILLS_MAX, type SchoolYear } from "./directory";
import { CONSULT_FEE_MAX, CONSULT_LENGTHS, MEETS, type MeetId } from "./legal-needs";
import { FEE_MODELS, isPhone, PRACTICE_AREAS, STREET_MAX, US_STATES, type FeeModelId, type PracticeAreaId } from "./profile";

/*
 * S3: a person's profile inside the firm (docs/phases/s-site-and-directory.md). One list of choices and one check,
 * shared by the editor (live preview included) and the server. The database holds the same limits
 * (20261224011190_member_profiles).
 */

export const PROFILE_VISIBILITIES = [
  { id: "firm", label: "Firm only", hint: "Your colleagues see it. Nothing is published." },
  { id: "link", label: "Link only", hint: "Anyone with its link can open it. Search engines are kept out." },
  { id: "public", label: "Public", hint: "Listed in Spector's lawyer directory once your bar admission is verified." },
] as const;
/** The same three levels, as a law student reads them: their listing is for firms, not the open web. */
export const STUDENT_VISIBILITIES = [
  { id: "firm", label: "Only you", hint: "Nothing is published. Colleagues, if you have any here, still see it." },
  { id: "link", label: "Link only", hint: "Anyone with its link can open it. Search engines are kept out." },
  { id: "public", label: "Firms on Spector", hint: "Listed for people signed in at a firm. Anyone with the link can open it too." },
] as const satisfies readonly { id: ProfileVisibility; label: string; hint: string }[];
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number]["id"];

/** Fields a person can leave out of what they publish. Colleagues inside the firm still see them. */
export const PROFILE_HIDEABLE = [
  { id: "photo", label: "Photo" },
  { id: "headline", label: "Headline" },
  { id: "bio", label: "About" },
  { id: "practice_areas", label: "Practice areas" },
  { id: "languages", label: "Languages" },
  { id: "location", label: "Location" },
  { id: "email", label: "Email" },
] as const;
export type ProfileHideable = (typeof PROFILE_HIDEABLE)[number]["id"];

export const HEADLINE_MAX = 120;
export const BIO_MAX = 2000;
export const LANGUAGE_MAX = 40;
export const LANGUAGES_MAX = 10;
export const CITY_MAX = 80;

/** One thing on a page's "Experience": a job, a case, a clinic, an article. */
export interface Experience {
  title: string;
  place?: string;
  /** As typed: "2019 to now". */
  years?: string;
  detail?: string;
}
/** The database holds the same limits (20261224011790_experience_and_trial). */
export const EXPERIENCE_MAX = 6;
export const EXPERIENCE_LIMITS = { title: 100, place: 100, years: 30, detail: 300 } as const satisfies Record<keyof Experience, number>;

/** Tidies typed entries: empty ones are left out. An entry that says something but has no title, or runs long, is an error. */
export function parseExperience(raw: unknown): { ok: true; value: Experience[] } | { ok: false; error: string } {
  const out: Experience[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const entry = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const said = (Object.keys(EXPERIENCE_LIMITS) as (keyof Experience)[]).map((k) => [k, tidy(entry[k])] as const).filter(([, v]) => v);
    if (said.length === 0) continue;
    const long = said.find(([k, v]) => chars(v) > EXPERIENCE_LIMITS[k]);
    if (long) return { ok: false, error: `Keep each ${long[0]} to ${EXPERIENCE_LIMITS[long[0]]} characters` };
    const value = Object.fromEntries(said) as Partial<Experience>;
    if (!value.title) return { ok: false, error: "Give each one a title" };
    out.push(value as Experience);
  }
  return out.length > EXPERIENCE_MAX ? { ok: false, error: `List up to ${EXPERIENCE_MAX}` } : { ok: true, value: out };
}

/** A certificate an organization gave a lawyer: "Civil trial law, certified by the National Board of Trial Advocacy". */
export interface Certification {
  field: string;
  by: string;
  year?: number;
  /** Who stands behind the organization: the American Bar Association, a state's court or bar, or no one the lawyer knows of. */
  approved: "aba" | "state" | "none";
}
export const CERTIFICATION_APPROVALS = [
  { id: "aba", label: "The American Bar Association" },
  { id: "state", label: "A state’s court or bar" },
  { id: "none", label: "Neither, or I’m not sure" },
] as const satisfies readonly { id: Certification["approved"]; label: string }[];
/** The database holds the same limits (20261224012090_advertising_rules). */
export const CERTIFICATIONS_MAX = 4;
export const CERTIFICATION_LIMITS = { field: 80, by: 120 } as const;

/** Tidies typed certificates: empty ones are left out; one that doesn't say what and who is an error. */
export function parseCertifications(raw: unknown, now: Date = new Date()): { ok: true; value: Certification[] } | { ok: false; error: string } {
  const out: Certification[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const c = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const [field, by] = [tidy(c.field), tidy(c.by)];
    const year = c.year === undefined || c.year === null || c.year === "" ? null : Number(c.year);
    if (!field && !by && year === null) continue;
    if (!field || !by) return { ok: false, error: "Say what each certificate is in, and who gave it" };
    if (chars(field) > CERTIFICATION_LIMITS.field || chars(by) > CERTIFICATION_LIMITS.by) return { ok: false, error: "Keep each one shorter" };
    if (year !== null && !(Number.isInteger(year) && year >= 1950 && year <= now.getUTCFullYear())) return { ok: false, error: "Check the year" };
    out.push({ field, by, ...(year === null ? {} : { year }), approved: CERTIFICATION_APPROVALS.find((a) => a.id === c.approved)?.id ?? "none" });
  }
  return out.length > CERTIFICATIONS_MAX ? { ok: false, error: `List up to ${CERTIFICATIONS_MAX}` } : { ok: true, value: out };
}

/** Who pays the costs of a case taken on a contingent fee and lost. */
export const CONTINGENCY_COSTS = [
  { id: "client", label: "The client pays them" },
  { id: "firm", label: "The firm pays them" },
  { id: "depends", label: "It depends on the case" },
] as const;
export type ContingencyCosts = (typeof CONTINGENCY_COSTS)[number]["id"];
/** Whether the share is worked out before or after the costs come off. */
export const CONTINGENCY_BASES = [
  { id: "before", label: "Before costs come off" },
  { id: "after", label: "After costs come off" },
] as const;
export type ContingencyBase = (typeof CONTINGENCY_BASES)[number]["id"];

/** A person's profile as they edit it. */
export interface MemberProfile {
  practicingLawyer: boolean;
  /** A law student or recent graduate looking for work. Never both. */
  lawStudent: boolean;
  school: string;
  schoolYear: SchoolYear | null;
  /** When they want to start ("summer-2027"); null is any time. */
  internTerm: string | null;
  skills: string[];
  /** Taking new clients, or open to offers. */
  openToRequests: boolean;
  headline: string;
  bio: string;
  experience: Experience[];
  practiceAreas: PracticeAreaId[];
  /** What a first consultation costs, in dollars: 0 is free, null isn't said. */
  consultFee: number | null;
  consultMinutes: number | null;
  feeModels: FeeModelId[];
  /** Only with a contingent fee: null isn't said. */
  contingencyCosts: ContingencyCosts | null;
  contingencyBase: ContingencyBase | null;
  certifications: Certification[];
  /** Where clients reach them: a phone number, and their office's street address. */
  phone: string;
  street: string;
  /** How they meet clients. */
  meets: MeetId[];
  languages: string[];
  city: string;
  state: string | null;
  visibility: ProfileVisibility;
  hidden: ProfileHideable[];
}

export type MemberProfileField = keyof MemberProfile;

export const EMPTY_MEMBER_PROFILE: MemberProfile = {
  practicingLawyer: false,
  lawStudent: false,
  school: "",
  schoolYear: null,
  internTerm: null,
  skills: [],
  openToRequests: true,
  headline: "",
  bio: "",
  experience: [],
  practiceAreas: [],
  consultFee: null,
  consultMinutes: null,
  feeModels: [],
  contingencyCosts: null,
  contingencyBase: null,
  certifications: [],
  phone: "",
  street: "",
  meets: [],
  languages: [],
  city: "",
  state: null,
  visibility: "firm",
  hidden: ["email"],
};

const PRACTICE_IDS: readonly string[] = PRACTICE_AREAS.map((p) => p.id);
const HIDEABLE_IDS: readonly string[] = PROFILE_HIDEABLE.map((h) => h.id);
const STATE_CODES: readonly string[] = US_STATES.map((s) => s.code);

const tidy = (v: unknown) => (typeof v === "string" ? v.trim().replace(/[ \t]+/g, " ") : "");
const chars = (s: string) => [...s].length;

/** Languages, or a student's skills, from a typed list ("English, Spanish"), tidied and each once (case ignored), in the order typed. */
export function splitLanguages(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]/)) {
    const l = tidy(part);
    if (l && !seen.has(l.toLowerCase())) {
      seen.add(l.toLowerCase());
      out.push(l);
    }
  }
  return out;
}

/** Checks a profile from the editor, field by field, and reports every problem at once. */
export function parseMemberProfile(
  raw: unknown,
): { ok: true; profile: MemberProfile } | { ok: false; errors: Partial<Record<MemberProfileField, string>> } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: Partial<Record<MemberProfileField, string>> = {};

  const practicingLawyer = r.practicingLawyer === true;
  const lawStudent = r.lawStudent === true && !practicingLawyer;
  const school = tidy(r.school);
  if (chars(school) > SCHOOL_MAX) errors.school = `Keep the school to ${SCHOOL_MAX} characters`;
  const schoolYear = SCHOOL_YEARS.find((y) => y.id === r.schoolYear)?.id ?? null;
  if (r.schoolYear && !schoolYear) errors.schoolYear = "Choose a year from the list";
  const internTerm = isTerm(r.internTerm) ? r.internTerm : null;
  if (r.internTerm && !internTerm) errors.internTerm = "Choose a time from the list";
  const skills = Array.isArray(r.skills) ? r.skills.map(tidy).filter(Boolean) : [];
  if (skills.length > SKILLS_MAX) errors.skills = `List up to ${SKILLS_MAX} skills`;
  else if (skills.some((s) => chars(s) > SKILL_MAX)) errors.skills = `Keep each skill to ${SKILL_MAX} characters`;

  const headline = tidy(r.headline);
  if (chars(headline) > HEADLINE_MAX) errors.headline = `Keep the headline to ${HEADLINE_MAX} characters`;
  // The bio keeps its line breaks; only the ends are trimmed.
  const bio = typeof r.bio === "string" ? r.bio.trim() : "";
  if (chars(bio) > BIO_MAX) errors.bio = `Keep it to ${BIO_MAX} characters`;

  const experience = parseExperience(r.experience);
  if (!experience.ok) errors.experience = experience.error;

  const areas = Array.isArray(r.practiceAreas) ? r.practiceAreas : null;
  if (!areas || !areas.every((a) => typeof a === "string" && PRACTICE_IDS.includes(a))) errors.practiceAreas = "Choose practice areas from the list";

  const consultFee = practicingLawyer && r.consultFee !== null && r.consultFee !== undefined ? Number(r.consultFee) : null;
  if (consultFee !== null && !(Number.isInteger(consultFee) && consultFee >= 0 && consultFee <= CONSULT_FEE_MAX)) errors.consultFee = `Enter whole dollars, up to $${CONSULT_FEE_MAX.toLocaleString("en-US")}`;
  const consultMinutes = consultFee === null ? null : (CONSULT_LENGTHS.find((m) => m === r.consultMinutes) ?? null);
  const chosen = <T extends { id: string }>(list: readonly T[], raw: unknown): T["id"][] =>
    practicingLawyer && Array.isArray(raw) ? list.map((x) => x.id).filter((id) => raw.includes(id)) : [];

  const feeModels = chosen(FEE_MODELS, r.feeModels);
  const contingent = feeModels.includes("contingency");
  const certifications = parseCertifications(practicingLawyer ? r.certifications : []);
  if (!certifications.ok) errors.certifications = certifications.error;
  const phone = practicingLawyer ? tidy(r.phone) : "";
  if (phone && !isPhone(phone)) errors.phone = "Enter a phone number, such as (212) 555-0142";
  const street = practicingLawyer ? tidy(r.street) : "";
  if (chars(street) > STREET_MAX) errors.street = `Keep the address to ${STREET_MAX} characters`;

  const languages = Array.isArray(r.languages) ? r.languages.map(tidy).filter(Boolean) : [];
  if (languages.length > LANGUAGES_MAX) errors.languages = `List up to ${LANGUAGES_MAX} languages`;
  else if (languages.some((l) => chars(l) > LANGUAGE_MAX)) errors.languages = `Keep each language to ${LANGUAGE_MAX} characters`;

  const city = tidy(r.city);
  if (chars(city) > CITY_MAX) errors.city = `Keep the city to ${CITY_MAX} characters`;
  const state = r.state === null || r.state === "" || r.state === undefined ? null : r.state;
  if (state !== null && !(typeof state === "string" && STATE_CODES.includes(state))) errors.state = "Choose a state from the list";

  const visibility = PROFILE_VISIBILITIES.find((v) => v.id === r.visibility)?.id;
  if (!visibility) errors.visibility = "Choose who can see your profile";
  else if (visibility !== "firm" && !practicingLawyer && !lawStudent) errors.visibility = "Only a lawyer's or a law student's profile can be published";
  else if (visibility !== "firm" && lawStudent && !school && !errors.school) errors.school = "Add your school before you publish";

  const hidden = Array.isArray(r.hidden) ? r.hidden : null;
  if (!hidden || !hidden.every((h) => typeof h === "string" && HIDEABLE_IDS.includes(h))) errors.hidden = "Choose fields from the list";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    profile: {
      practicingLawyer,
      lawStudent,
      school,
      schoolYear,
      internTerm,
      skills: splitLanguages(skills.join(",")),
      openToRequests: r.openToRequests !== false,
      headline,
      bio,
      experience: experience.ok ? experience.value : [],
      practiceAreas: PRACTICE_IDS.filter((id) => areas!.includes(id)) as PracticeAreaId[],
      consultFee,
      consultMinutes,
      feeModels,
      contingencyCosts: contingent ? (CONTINGENCY_COSTS.find((x) => x.id === r.contingencyCosts)?.id ?? null) : null,
      contingencyBase: contingent ? (CONTINGENCY_BASES.find((x) => x.id === r.contingencyBase)?.id ?? null) : null,
      certifications: certifications.ok ? certifications.value : [],
      phone,
      street,
      meets: chosen(MEETS, r.meets),
      languages: splitLanguages(languages.join(",")),
      city,
      state: state as string | null,
      visibility: visibility!,
      hidden: HIDEABLE_IDS.filter((id) => hidden!.includes(id)) as ProfileHideable[],
    },
  };
}

/** What a published copy shows: the same shape the database saves (member_profile_copy), for the live preview. */
export interface ProfileCopy {
  kind: "lawyer" | "student";
  name: string;
  title?: string;
  /** A lawyer's firm. A student's copy names their school instead. */
  firm?: string;
  school?: string;
  schoolYear?: string;
  term?: string;
  skills?: string[];
  /** The photo's id (member_photos). */
  photo?: string;
  headline?: string;
  bio?: string;
  experience?: Experience[];
  practiceAreas?: string[];
  consultFee?: number;
  consultMinutes?: number;
  feeModels?: string[];
  contingencyCosts?: ContingencyCosts;
  contingencyBase?: ContingencyBase;
  certifications?: Certification[];
  phone?: string;
  street?: string;
  meets?: string[];
  languages?: string[];
  city?: string;
  state?: string;
  email?: string;
}

export function profileCopy(
  p: MemberProfile,
  person: { name: string; title: string | null; email: string; photo?: string | null },
  firm: string,
): ProfileCopy {
  const shown = (field: ProfileHideable) => !p.hidden.includes(field);
  const copy: ProfileCopy = { kind: p.lawStudent ? "student" : "lawyer", name: person.name };
  if (p.lawStudent) {
    if (p.school) copy.school = p.school;
    if (p.schoolYear) copy.schoolYear = p.schoolYear;
    if (p.internTerm) copy.term = p.internTerm;
    if (p.skills.length > 0) copy.skills = p.skills;
  } else {
    copy.firm = firm;
    if (person.title) copy.title = person.title;
    if (p.consultFee !== null) copy.consultFee = p.consultFee;
    if (p.consultFee !== null && p.consultMinutes !== null) copy.consultMinutes = p.consultMinutes;
    if (p.feeModels.length > 0) copy.feeModels = p.feeModels;
    if (p.contingencyCosts) copy.contingencyCosts = p.contingencyCosts;
    if (p.contingencyBase) copy.contingencyBase = p.contingencyBase;
    if (p.certifications.length > 0) copy.certifications = p.certifications;
    if (p.phone) copy.phone = p.phone;
    if (p.meets.length > 0) copy.meets = p.meets;
  }
  if (shown("photo") && person.photo) copy.photo = person.photo;
  if (shown("headline") && p.headline) copy.headline = p.headline;
  if (shown("bio") && p.bio) copy.bio = p.bio;
  if (p.experience.length > 0) copy.experience = p.experience;
  if (shown("practice_areas") && p.practiceAreas.length > 0) copy.practiceAreas = p.practiceAreas;
  if (shown("languages") && p.languages.length > 0) copy.languages = p.languages;
  if (shown("location")) {
    if (!p.lawStudent && p.street) copy.street = p.street;
    if (p.city) copy.city = p.city;
    if (p.state) copy.state = p.state;
  }
  if (shown("email") && person.email) copy.email = person.email;
  return copy;
}

/** "Newark, New Jersey", "New Jersey", "Newark" or "". */
export function placeLine(city?: string | null, state?: string | null): string {
  const stateName = state ? (US_STATES.find((s) => s.code === state)?.name ?? state) : "";
  return [city, stateName].filter(Boolean).join(", ");
}

/** A practice area's label from its id. */
export function practiceLabel(id: string): string {
  return PRACTICE_AREAS.find((p) => p.id === id)?.label ?? id;
}
