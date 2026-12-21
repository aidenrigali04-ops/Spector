"use server";

import { parseBrandKit, type BrandKit, type BrandKitField } from "@spector/core";
import type { Queryable } from "@spector/db";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { checkLogo } from "@/lib/brand-logo";
import { BRAND_COLUMNS, BRAND_FIELDS, brandKitIn, firmDefaults, isFirmWorkspace, kitChanges, kitOf } from "@/server/brand-kit";
import { asViewer, pgCode, row } from "@/server/sql";
import { CONSULT_MINUTES, saveIntakeSettings, type ConsultMinutes } from "@/server/intake";
import { administers, type Viewer } from "@/server/viewer";

/*
 * Settings → Brand's actions (Phase 1, Slice 2): save the draft, upload a logo into it, publish it. Row-level
 * security is the gate (owners and admins write); the role check up front only words the refusal sooner.
 */

export type BrandRefusal =
  | { ok: false; reason: "invalid"; message: string; errors?: Partial<Record<BrandKitField, string>> }
  | { ok: false; reason: "taken"; message: string; errors: { portalAddress: string } }
  | { ok: false; reason: "forbidden" | "failed"; message: string };
export type BrandDraftSaved = { ok: true; kit: BrandKit } | BrandRefusal;
export type BrandLogoUploaded = { ok: true; id: string; kit: BrandKit } | BrandRefusal;
export type BrandPublished = { ok: true; changed: boolean; kit: BrandKit } | BrandRefusal;

const CHECK = "Check the fields marked below.";
const FORBIDDEN: BrandRefusal = { ok: false, reason: "forbidden", message: "Only owners and admins can change the brand." };
const NOT_A_FIRM: BrandRefusal = { ok: false, reason: "forbidden", message: "Only a firm has a brand. Switch to your firm to change it." };
const TAKEN: BrandRefusal = {
  ok: false,
  reason: "taken",
  message: CHECK,
  errors: { portalAddress: "That portal address is taken. Try another." },
};
const invalid = (errors: Partial<Record<BrandKitField, string>>): BrandRefusal => ({ ok: false, reason: "invalid", message: CHECK, errors });

/** A refusal decided inside the transaction; throwing it rolls the transaction back. */
class Refused extends Error {
  constructor(readonly refusal: BrandRefusal) {
    super(refusal.message);
  }
}

async function run<T>(
  fn: (q: Queryable, viewer: Viewer) => Promise<T>,
  failure: string,
): Promise<{ ok: true; value: T } | BrandRefusal> {
  try {
    const value = await asViewer(async (q, viewer) => {
      if (!administers(viewer.role)) throw new Refused(FORBIDDEN);
      if (!(await isFirmWorkspace(q, viewer.firm.id))) throw new Refused(NOT_A_FIRM);
      return fn(q, viewer);
    });
    return { ok: true, value };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof Refused) return err.refusal;
    const code = pgCode(err);
    if (code === "42501") return FORBIDDEN;
    if (code === "23514" && /only a firm has a brand kit/.test(String((err as Error).message))) return NOT_A_FIRM;
    if (code === "23505" && /portal address taken/.test(String((err as Error).message))) return TAKEN;
    if (code === "23503") return invalid({ logoLight: "Upload the logo again", logoDark: "Upload the logo again" });
    console.error(`[spector] ${failure}`, err);
    return { ok: false, reason: "failed", message: failure };
  }
}

/** The draft as stored, else the published kit, else the firm's defaults; and whether a draft row exists. */
async function draftBase(q: Queryable, viewer: Viewer): Promise<{ stored: boolean; base: BrandKit }> {
  const draft = await brandKitIn(q, viewer.firm.id, "draft");
  if (draft) return { stored: true, base: kitOf(draft) };
  const published = await brandKitIn(q, viewer.firm.id, "published");
  return { stored: false, base: kitOf(published ?? (await firmDefaults(q, viewer))) };
}

/**
 * Writes the fields of `kit` that differ from `seen` (what the page showed) into the draft, so two admins
 * editing different fields keep both. Without a readable `seen`, every field that differs from the draft.
 * `ensureRow` writes the draft row even when nothing changed.
 */
async function writeDraft(
  q: Queryable,
  viewer: Viewer,
  kit: BrandKit,
  seen: unknown,
  ensureRow = false,
): Promise<{ kit: BrandKit; wrote: boolean }> {
  const { stored, base } = await draftBase(q, viewer);
  const shown = parseBrandKit(seen);
  const changed = kitChanges(shown.ok ? shown.kit : base, kit);
  if (changed.length === 0 && (stored || !ensureRow)) return { kit: base, wrote: false };
  const values: BrandKit = { ...base };
  for (const f of changed) (values as unknown as Record<string, unknown>)[f] = kit[f];
  const columns = BRAND_FIELDS.map((f) => BRAND_COLUMNS[f]);
  const onConflict = changed.length
    ? `update set ${changed.map((f) => `${BRAND_COLUMNS[f]} = excluded.${BRAND_COLUMNS[f]}`).join(", ")}`
    : "nothing";
  await q.query(
    `insert into public.brand_kits (workspace_id, stage, ${columns.join(", ")})
     values ($1, 'draft', ${columns.map((_, i) => `$${i + 2}`).join(", ")})
     on conflict (workspace_id, stage) do ${onConflict}`,
    [viewer.firm.id, ...BRAND_FIELDS.map((f) => values[f])],
  );
  const after = await brandKitIn(q, viewer.firm.id, "draft");
  return { kit: kitOf(after!), wrote: true };
}

/** Saves the draft: only the fields changed against `seen`. Nothing outside Settings sees a draft. */
export async function saveBrandDraft(input: { kit: unknown; seen: unknown }): Promise<BrandDraftSaved> {
  const parsed = parseBrandKit(input.kit);
  if (!parsed.ok) return invalid(parsed.errors);
  const r = await run((q, viewer) => writeDraft(q, viewer, parsed.kit, input.seen), "Couldn't save the brand. Try again.");
  if (!r.ok) return r;
  if (r.value.wrote) refresh();
  return { ok: true, kit: r.value.kit };
}

/** Stores an uploaded logo (form fields `variant`: light or dark, and `file`) and points the draft at it. */
export async function uploadBrandLogo(form: FormData): Promise<BrandLogoUploaded> {
  const variant = form.get("variant");
  if (variant !== "light" && variant !== "dark") return { ok: false, reason: "invalid", message: "Choose the light or the dark logo." };
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, reason: "invalid", message: "Choose a file to upload." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkLogo(bytes);
  if (!check.ok) return { ok: false, reason: "invalid", message: check.message };
  const r = await run(async (q, viewer) => {
    const stored = await row<{ id: string }>(
      q,
      "insert into public.brand_assets (workspace_id, content_type, bytes, width, height) values ($1, $2, $3, $4, $5) returning id",
      [viewer.firm.id, check.contentType, bytes, check.width, check.height],
    );
    const id = stored!.id;
    const { base } = await draftBase(q, viewer);
    const field = variant === "light" ? "logoLight" : "logoDark";
    const { kit } = await writeDraft(q, viewer, { ...base, [field]: id }, base);
    return { id, kit };
  }, "Couldn't upload the logo. Try again.");
  if (!r.ok) return r;
  refresh();
  return { ok: true, id: r.value.id, kit: r.value.kit };
}

/**
 * Publishes the draft: the kit clients will see. With `input`, saves those changes to the draft first, in the
 * same transaction. Before any draft exists, publishes the firm's defaults. An unchanged publish writes nothing.
 */
export async function publishBrandKit(input?: { kit: unknown; seen: unknown }): Promise<BrandPublished> {
  let kit: BrandKit | null = null;
  if (input) {
    const parsed = parseBrandKit(input.kit);
    if (!parsed.ok) return invalid(parsed.errors);
    kit = parsed.kit;
  }
  const r = await run(async (q, viewer) => {
    const draft = kit
      ? (await writeDraft(q, viewer, kit, input!.seen, true)).kit
      : (await writeDraft(q, viewer, (await draftBase(q, viewer)).base, null, true)).kit;
    const published = await brandKitIn(q, viewer.firm.id, "published");
    if (published && kitChanges(kitOf(published), draft).length === 0) return { changed: false, kit: draft };
    const columns = BRAND_FIELDS.map((f) => BRAND_COLUMNS[f]);
    await q.query(
      `insert into public.brand_kits (workspace_id, stage, ${columns.join(", ")})
       select workspace_id, 'published', ${columns.join(", ")} from public.brand_kits where workspace_id = $1 and stage = 'draft'
       on conflict (workspace_id, stage) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}`,
      [viewer.firm.id],
    );
    return { changed: true, kit: draft };
  }, "Couldn't publish the brand. Try again.");
  if (!r.ok) return r;
  if (r.value.changed || kit) refresh();
  return { ok: true, changed: r.value.changed, kit: r.value.kit };
}

export type ConsultationsSaved = { ok: true } | { ok: false; message: string };

const CONSULT_ERROR = {
  forbidden: "Only owners and admins can change who takes consultations.",
  not_member: "Consultations are taken by someone at the firm.",
  unavailable: "The change couldn't be saved. Try again.",
} as const;

/** Who takes consultations booked from the intake form, and for how long (Phase 3, Slice 2). null: the owner. */
export async function saveConsultations(consultWith: unknown, minutes: unknown): Promise<ConsultationsSaved> {
  const who = consultWith === null ? null : typeof consultWith === "string" && /^[0-9a-f-]{36}$/i.test(consultWith) ? consultWith : undefined;
  if (who === undefined || !CONSULT_MINUTES.includes(minutes as ConsultMinutes)) return { ok: false, message: CONSULT_ERROR.unavailable };
  const saved = await saveIntakeSettings(who, minutes as ConsultMinutes);
  if (!saved.ok) return { ok: false, message: CONSULT_ERROR[saved.error] };
  refresh();
  return { ok: true };
}
