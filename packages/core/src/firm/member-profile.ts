import { PRACTICE_AREAS, US_STATES, type PracticeAreaId } from "./profile";

/*
 * S3: a person's profile inside the firm (docs/phases/s-site-and-directory.md). One list of choices and one check,
 * shared by the editor (live preview included) and the server. The database holds the same limits
 * (20261224005190_member_profiles).
 */

export const PROFILE_VISIBILITIES = [
  { id: "firm", label: "Firm only", hint: "Your colleagues see it. Nothing is published." },
  { id: "link", label: "Link only", hint: "Anyone with its link can open it. Search engines are kept out." },
  { id: "public", label: "Public", hint: "Listed in Spector's lawyer directory once your bar admission is verified." },
] as const;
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

/** A person's profile as they edit it. */
export interface MemberProfile {
  practicingLawyer: boolean;
  headline: string;
  bio: string;
  practiceAreas: PracticeAreaId[];
  languages: string[];
  city: string;
  state: string | null;
  visibility: ProfileVisibility;
  hidden: ProfileHideable[];
}

export type MemberProfileField = keyof MemberProfile;

export const EMPTY_MEMBER_PROFILE: MemberProfile = {
  practicingLawyer: false,
  headline: "",
  bio: "",
  practiceAreas: [],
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

/** Languages from a typed list ("English, Spanish"), tidied and each once (case ignored), in the order typed. */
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
  const headline = tidy(r.headline);
  if (chars(headline) > HEADLINE_MAX) errors.headline = `Keep the headline to ${HEADLINE_MAX} characters`;
  // The bio keeps its line breaks; only the ends are trimmed.
  const bio = typeof r.bio === "string" ? r.bio.trim() : "";
  if (chars(bio) > BIO_MAX) errors.bio = `Keep it to ${BIO_MAX} characters`;

  const areas = Array.isArray(r.practiceAreas) ? r.practiceAreas : null;
  if (!areas || !areas.every((a) => typeof a === "string" && PRACTICE_IDS.includes(a))) errors.practiceAreas = "Choose practice areas from the list";

  const languages = Array.isArray(r.languages) ? r.languages.map(tidy).filter(Boolean) : [];
  if (languages.length > LANGUAGES_MAX) errors.languages = `List up to ${LANGUAGES_MAX} languages`;
  else if (languages.some((l) => chars(l) > LANGUAGE_MAX)) errors.languages = `Keep each language to ${LANGUAGE_MAX} characters`;

  const city = tidy(r.city);
  if (chars(city) > CITY_MAX) errors.city = `Keep the city to ${CITY_MAX} characters`;
  const state = r.state === null || r.state === "" || r.state === undefined ? null : r.state;
  if (state !== null && !(typeof state === "string" && STATE_CODES.includes(state))) errors.state = "Choose a state from the list";

  const visibility = PROFILE_VISIBILITIES.find((v) => v.id === r.visibility)?.id;
  if (!visibility) errors.visibility = "Choose who can see your profile";
  else if (visibility !== "firm" && !practicingLawyer) errors.visibility = "Only a practicing lawyer's profile can leave the firm";

  const hidden = Array.isArray(r.hidden) ? r.hidden : null;
  if (!hidden || !hidden.every((h) => typeof h === "string" && HIDEABLE_IDS.includes(h))) errors.hidden = "Choose fields from the list";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    profile: {
      practicingLawyer,
      headline,
      bio,
      practiceAreas: PRACTICE_IDS.filter((id) => areas!.includes(id)) as PracticeAreaId[],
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
  name: string;
  title?: string;
  firm: string;
  /** The photo's id (member_photos). */
  photo?: string;
  headline?: string;
  bio?: string;
  practiceAreas?: string[];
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
  const copy: ProfileCopy = { name: person.name, firm };
  if (person.title) copy.title = person.title;
  if (shown("photo") && person.photo) copy.photo = person.photo;
  if (shown("headline") && p.headline) copy.headline = p.headline;
  if (shown("bio") && p.bio) copy.bio = p.bio;
  if (shown("practice_areas") && p.practiceAreas.length > 0) copy.practiceAreas = p.practiceAreas;
  if (shown("languages") && p.languages.length > 0) copy.languages = p.languages;
  if (shown("location")) {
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
