/*
 * The firm profile (Phase 1, Slice 1): who the firm is, where it practices and how it bills. The plan's guided
 * setup starts here, and the profile drives every recommendation (the template gallery, the new-matter form).
 * The lists are fixed: the database checks the same ids (supabase/migrations/20261224000600_firm_profile.sql),
 * and packages/db/test/firm-profile.test.ts tries every id here against it, so the two can't drift.
 */

export const FIRM_SIZES = [
  { id: "solo", label: "Just me" },
  { id: "2_10", label: "2 to 10 people" },
  { id: "11_50", label: "11 to 50" },
  { id: "51_200", label: "51 to 200" },
  { id: "201_plus", label: "More than 200" },
] as const;
export type FirmSize = (typeof FIRM_SIZES)[number]["id"];

/** The 50 states, the District of Columbia and the five inhabited territories, sorted by name. */
export const US_STATES: readonly { code: string; name: string }[] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AS", "American Samoa"], ["AZ", "Arizona"], ["AR", "Arkansas"],
  ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"],
  ["FL", "Florida"], ["GA", "Georgia"], ["GU", "Guam"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"],
  ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"],
  ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"],
  ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"],
  ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"],
  ["MP", "Northern Mariana Islands"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"],
  ["PR", "Puerto Rico"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["VI", "U.S. Virgin Islands"], ["UT", "Utah"], ["VT", "Vermont"],
  ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
].map(([code, name]) => ({ code: code!, name: name! })).sort((a, b) => a.name.localeCompare(b.name));

export const PRACTICE_AREAS = [
  { id: "bankruptcy", label: "Bankruptcy" },
  { id: "business", label: "Business law" },
  { id: "criminal_defense", label: "Criminal defense" },
  { id: "employment", label: "Employment" },
  { id: "estate_planning", label: "Estate planning" },
  { id: "family", label: "Family law" },
  { id: "immigration", label: "Immigration" },
  { id: "intellectual_property", label: "Intellectual property" },
  { id: "litigation", label: "Litigation" },
  { id: "personal_injury", label: "Personal injury" },
  { id: "real_estate", label: "Real estate" },
  { id: "tax", label: "Tax" },
] as const;
export type PracticeAreaId = (typeof PRACTICE_AREAS)[number]["id"];

export const FEE_MODELS = [
  { id: "hourly", label: "Hourly" },
  { id: "flat", label: "Flat fee" },
  { id: "contingency", label: "Contingency" },
  { id: "retainer", label: "Retainer" },
  { id: "subscription", label: "Subscription" },
] as const;
export type FeeModelId = (typeof FEE_MODELS)[number]["id"];

/** Who sees a new matter, as the firm chooses it. Walled is a choice for one matter, never a firm's default. */
export const NEW_MATTER_ACCESS = ["open", "team"] as const;
export type NewMatterAccess = (typeof NEW_MATTER_ACCESS)[number];

export interface FirmProfile {
  name: string;
  timezone: string;
  size: FirmSize | null;
  /** State codes, in US_STATES order. */
  states: string[];
  practiceAreas: PracticeAreaId[];
  feeModels: FeeModelId[];
  newMatterAccess: NewMatterAccess;
}
export type FirmProfileField = keyof FirmProfile;

export const FIRM_NAME_MAX = 200;

/** The database's shape for a time zone name (20261209000100_firm_groundwork.sql). */
const TZ_SHAPE = /^[A-Za-z]+(\/[A-Za-z0-9_+-]+){0,2}$/;
let zoneList: string[] | null = null;
let zoneSet: Set<string> | null = null;

/**
 * The time zones a firm can choose: UTC, then every IANA name this runtime knows that the database accepts. The server
 * hands this list to the form, so a browser with a newer or older zone list never offers what the server refuses.
 */
export function firmTimeZones(): string[] {
  zoneList ??= ["UTC", ...Intl.supportedValuesOf("timeZone").filter((tz) => tz !== "UTC" && TZ_SHAPE.test(tz))];
  return zoneList;
}

/**
 * True for a time zone the firm may use: one of firmTimeZones(). An older alias the runtime still knows (US/Eastern)
 * also passes when it has the database's shape, so a firm saved before this list isn't stuck.
 */
export function isTimeZone(tz: string): boolean {
  zoneSet ??= new Set(firmTimeZones());
  if (zoneSet.has(tz)) return true;
  if (!TZ_SHAPE.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Every value of `raw` on `list`, each once, in the list's order; null when `raw` isn't such a list. */
function pick(raw: unknown, list: readonly string[]): string[] | null {
  if (!Array.isArray(raw) || !raw.every((v) => typeof v === "string" && list.includes(v))) return null;
  return list.filter((v) => raw.includes(v));
}

const SIZE_IDS: readonly string[] = FIRM_SIZES.map((s) => s.id);
const STATE_CODES: readonly string[] = US_STATES.map((s) => s.code);
const PRACTICE_IDS: readonly string[] = PRACTICE_AREAS.map((p) => p.id);
const FEE_IDS: readonly string[] = FEE_MODELS.map((f) => f.id);

/** Checks a profile from a form, field by field, and reports every problem at once. */
export function parseFirmProfile(
  raw: unknown,
): { ok: true; profile: FirmProfile } | { ok: false; errors: Partial<Record<FirmProfileField, string>> } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: Partial<Record<FirmProfileField, string>> = {};

  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) errors.name = "Add the firm's name";
  else if ([...name].length > FIRM_NAME_MAX) errors.name = `Keep the name to ${FIRM_NAME_MAX} characters`;

  const timezone = typeof r.timezone === "string" ? r.timezone : "";
  if (!isTimeZone(timezone)) errors.timezone = "Choose a time zone from the list";

  const size = r.size ?? null;
  if (size !== null && !(typeof size === "string" && SIZE_IDS.includes(size))) errors.size = "Choose a size from the list";

  const states = pick(r.states, STATE_CODES);
  if (!states) errors.states = "Choose states from the list";
  const practiceAreas = pick(r.practiceAreas, PRACTICE_IDS);
  if (!practiceAreas) errors.practiceAreas = "Choose practice areas from the list";
  const feeModels = pick(r.feeModels, FEE_IDS);
  if (!feeModels) errors.feeModels = "Choose fee models from the list";

  const access = r.newMatterAccess;
  if (!(NEW_MATTER_ACCESS as readonly unknown[]).includes(access)) errors.newMatterAccess = "Choose who sees new matters";

  if (Object.keys(errors).length > 0 || !raw || typeof raw !== "object") {
    return { ok: false, errors };
  }
  return {
    ok: true,
    profile: {
      name,
      timezone,
      size: size as FirmSize | null,
      states: states!,
      practiceAreas: practiceAreas as PracticeAreaId[],
      feeModels: feeModels as FeeModelId[],
      newMatterAccess: access as NewMatterAccess,
    },
  };
}

/**
 * The practice areas a client or matter can be given: those already on the firm's records, plus the profile's,
 * alphabetically. Every spelling in use stays, so no record's own value leaves its list; a profile area is added
 * only when no record already spells it some way.
 */
export function practiceChoices(inUse: readonly string[], profile: readonly PracticeAreaId[]): string[] {
  const choices = new Set(inUse);
  const taken = new Set(inUse.map((p) => p.toLowerCase()));
  for (const a of PRACTICE_AREAS) {
    if (profile.includes(a.id) && !taken.has(a.label.toLowerCase())) choices.add(a.label);
  }
  return [...choices].sort((a, b) => a.localeCompare(b));
}

export const STREET_MAX = 160;
/** A phone number as people write one: "(212) 555-0142", "+1 212 555 0142 x12". The database holds the same rule. */
export const isPhone = (s: string) => /^[0-9+() .x/-]{7,40}$/.test(s) && s.replace(/\D/g, "").length >= 7;
