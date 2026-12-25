import "server-only";
import { EMPTY_FIRM_PAGE, type FirmPage } from "@spector/core";
import { firmAdStates, firmLogo, firmPageSlugs, firmRoster, publishedFirm, type FirmRosterRow, type PublishedFirm } from "@spector/db";
import { cache } from "react";
import { firmDbFromEnv } from "@/lib/db";
import { asViewer, row } from "@/server/sql";
import { administers } from "@/server/viewer";

/*
 * S11: the firm's public page. Visitors read it as the server, through one query that returns only public pages
 * (packages/db/src/repo/firm-pages.ts); the firm reads and writes its own as the signed-in person.
 */
export type { FirmRosterRow, PublishedFirm };

async function db() {
  const d = await firmDbFromEnv();
  if (!d) throw new Error("There is no database (set SPECTOR_DATABASE_URL, or run locally).");
  return d;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isSlug = (slug: string) => SLUG.test(slug) && slug.length <= 60;

/** The public page at an address, once per request (the page and its metadata both ask). */
export const firmAt = cache(async (slug: string): Promise<PublishedFirm | null> => (isSlug(slug) ? publishedFirm(await db(), slug) : null));

export async function publicFirmSlugs(): Promise<string[]> {
  return firmPageSlugs(await db());
}

export async function publicFirmLogo(slug: string) {
  return isSlug(slug) ? firmLogo(await db(), slug) : null;
}

export interface OwnFirmPage {
  page: FirmPage;
  /** Null until first saved. */
  slug: string | null;
  published: boolean;
  firm: string;
  canEdit: boolean;
  /** The firm's lawyers, and why anyone isn't on the page. Only for those who can edit it. */
  roster: FirmRosterRow[];
  /** Where the firm's lawyers are admitted: the states whose advertising rules the page answers to. Also only for those who can edit it. */
  states: string[];
}

/** The signed-in person's firm's page. */
export async function ownFirmPage(): Promise<OwnFirmPage> {
  const { saved, viewer } = await asViewer(async (q, viewer) => ({
    viewer,
    saved: await row<FirmPage & { slug: string; published: boolean }>(
      q,
      `select slug, published, coalesce(headline, '') as headline, coalesce(about, '') as about, founded, coalesce(phone, '') as phone,
         coalesce(website, '') as website, coalesce(street, '') as street, coalesce(city, '') as city, state
       from public.firm_pages where workspace_id = $1`,
      [viewer.firm.id],
    ),
  }));
  const canEdit = administers(viewer.role);
  const { slug, published, ...page } = saved ?? { ...EMPTY_FIRM_PAGE, slug: null, published: false };
  const [roster, states] = canEdit ? await Promise.all([firmRoster(await db(), viewer.firm.id), firmAdStates(await db(), viewer.firm.id)]) : [[], []];
  return { page, slug, published, firm: viewer.firm.name, canEdit, roster, states };
}
