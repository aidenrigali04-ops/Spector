"use server";

import { parseFirmPage, type FirmPage, type FirmPageField } from "@spector/core";
import { refresh } from "next/cache";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings, Firm, Public page (S11). Runs as the signed-in person; the database decides who may write it (owners and
 * admins, 20261224005690_firm_pages) and this explains a refusal in words.
 */
export type FirmPageSaved =
  | { ok: true; page: FirmPage; slug: string; published: boolean }
  | { ok: false; message: string; errors?: Partial<Record<FirmPageField, string>> };

/** Saves the page, published or not. What's saved while it's published is public at once. */
export async function saveFirmPage(input: { page: unknown; published: boolean }): Promise<FirmPageSaved> {
  const parsed = parseFirmPage(input?.page, new Date());
  if (!parsed.ok) return { ok: false, message: "Check the fields marked below.", errors: parsed.errors };
  const p = parsed.page;
  const published = input.published === true;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const values = [viewer.firm.id, p.headline || null, p.about || null, p.founded, p.phone || null, p.website || null, p.street || null, p.city || null, p.state, published];
    const changed = await q.query<{ slug: string }>(
      `update public.firm_pages set headline = $2, about = $3, founded = $4, phone = $5, website = $6, street = $7, city = $8, state = $9, published = $10
       where workspace_id = $1 returning slug`,
      values,
    );
    if (changed.rows[0]) return changed.rows[0].slug;
    const made = await q.query<{ slug: string }>(
      `insert into public.firm_pages (workspace_id, headline, about, founded, phone, website, street, city, state, published)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning slug`,
      values,
    );
    return made.rows[0]!.slug;
  });
  // A member's update matches no row and their insert is refused; for a page that exists, the key refuses it first.
  if (error?.code === "42501" || error?.code === "23505") return { ok: false, message: "Only owners and admins can change the firm's page." };
  if (error || !data) {
    console.error("[spector] Couldn't save the firm's page", error);
    return { ok: false, message: "Couldn't save the page. Try again." };
  }
  refresh();
  return { ok: true, page: p, slug: data, published };
}
