import { BIO_MAX, CITY_MAX, HEADLINE_MAX } from "./member-profile";
import { US_STATES } from "./profile";

/*
 * S11: a firm's public page (docs/phases/s-site-and-directory.md). What its owners and admins write; the lawyers, areas
 * and languages on the page come from the lawyers' own published profiles. The database holds the same limits
 * (firm_pages).
 */
export interface FirmPage {
  headline: string;
  about: string;
  founded: number | null;
  phone: string;
  website: string;
  street: string;
  city: string;
  state: string | null;
}
export type FirmPageField = keyof FirmPage;
export const EMPTY_FIRM_PAGE: FirmPage = { headline: "", about: "", founded: null, phone: "", website: "", street: "", city: "", state: null };
export const STREET_MAX = 160;

const tidy = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const chars = (s: string) => [...s].length;

/** "hale-ortiz.com/team" as a full address, or null when it isn't one. */
export function webAddress(raw: string): string | null {
  const typed = raw.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || !/^[^.]+(\.[^.]+)+$/.test(url.hostname)) return null;
    const full = url.pathname === "/" && !url.search && !url.hash ? url.origin : url.toString();
    return full.length <= 300 ? full : null;
  } catch {
    return null;
  }
}

/** Checks a page from the editor, field by field, and reports every problem at once. */
export function parseFirmPage(raw: unknown, now: Date): { ok: true; page: FirmPage } | { ok: false; errors: Partial<Record<FirmPageField, string>> } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: Partial<Record<FirmPageField, string>> = {};
  const headline = tidy(r.headline);
  if (chars(headline) > HEADLINE_MAX) errors.headline = `Keep it to ${HEADLINE_MAX} characters`;
  const about = typeof r.about === "string" ? r.about.trim() : "";
  if (chars(about) > BIO_MAX) errors.about = `Keep it to ${BIO_MAX.toLocaleString("en-US")} characters`;
  const founded = r.founded === null || r.founded === undefined || r.founded === "" ? null : Number(r.founded);
  if (founded !== null && !(Number.isInteger(founded) && founded >= 1700 && founded <= now.getUTCFullYear())) errors.founded = "Enter a year, such as 2009";
  const phone = tidy(r.phone);
  if (phone && (!/^[0-9+() .x/-]{7,40}$/.test(phone) || phone.replace(/\D/g, "").length < 7)) errors.phone = "Enter a phone number, such as (212) 555-0142";
  const typedSite = tidy(r.website);
  const website = typedSite ? webAddress(typedSite) : "";
  if (website === null) errors.website = "Enter a web address, such as hale-ortiz.com";
  const street = tidy(r.street);
  if (chars(street) > STREET_MAX) errors.street = `Keep the street to ${STREET_MAX} characters`;
  const city = tidy(r.city);
  if (chars(city) > CITY_MAX) errors.city = `Keep the city to ${CITY_MAX} characters`;
  const state = r.state === null || r.state === undefined || r.state === "" ? null : (US_STATES.find((s) => s.code === r.state)?.code ?? undefined);
  if (state === undefined) errors.state = "Choose a state from the list";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, page: { headline, about, founded, phone, website: website!, street, city, state: state ?? null } };
}
