import "server-only";
import { DEFAULT_BRAND_COLOR, DEFAULT_BRAND_FONT, suggestPortalAddress, type BrandKit, type BrandKitField } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { portalDomain } from "@/lib/env";
import { asViewer, row } from "@/server/sql";
import { administers, type Viewer } from "@/server/viewer";

/*
 * The brand kit (Phase 1, Slice 2): the draft owners and admins edit and the kit they last published
 * (20261224000700_brand_kit). Everyone at the firm reads both; clients will see only the published one.
 */

export type BrandStage = "draft" | "published";
export interface PublishedKit extends BrandKit {
  /** When it was last published, ISO. */
  at: string;
  /** Who published it, or null when they have left. */
  by: string | null;
}
export interface BrandKitView {
  /** What Settings → Brand edits: the saved draft, else the published kit, else the firm's defaults. */
  draft: BrandKit;
  /** True once a draft row exists. */
  draftSaved: boolean;
  published: PublishedKit | null;
  canEdit: boolean;
  roleLabel: string;
  firmName: string;
  /** The firm's time zone, for dates. */
  timeZone: string;
  /** False in a personal workspace, which has no brand. */
  isFirm: boolean;
  /** The host the portal address sits under, e.g. `localhost:3000`. */
  portalDomain: string;
}

/** Each kit field's column, in the kit's order. */
export const BRAND_COLUMNS: Record<BrandKitField, string> = {
  color: "color",
  font: "font",
  portalAddress: "portal_address",
  senderName: "sender_name",
  replyTo: "reply_to",
  footerContact: "footer_contact",
  privacyUrl: "privacy_url",
  logoLight: "logo_light",
  logoDark: "logo_dark",
};
export const BRAND_FIELDS = Object.keys(BRAND_COLUMNS) as BrandKitField[];

const SELECT = `select k.color, k.font, k.portal_address as "portalAddress", k.sender_name as "senderName",
                       k.reply_to as "replyTo", k.footer_contact as "footerContact", k.privacy_url as "privacyUrl",
                       k.logo_light as "logoLight", k.logo_dark as "logoDark", k.updated_at as "at",
                       coalesce(nullif(p.display_name, ''), p.email) as "by"
                from public.brand_kits k left join public.profiles p on p.id = k.updated_by
                where k.workspace_id = $1 and k.stage = $2`;

/** A firm's kit at `stage` as stored, with when and by whom it was last written; null when there is none. */
export async function brandKitIn(q: Queryable, firmId: string, stage: BrandStage): Promise<PublishedKit | null> {
  return row<PublishedKit>(q, SELECT, [firmId, stage]);
}

/** The kit as a firm sees it before anyone sets it: its own name, Spector blue, Spector's typeface, no logos. */
export function defaultBrandKit(firmName: string): BrandKit {
  return {
    color: DEFAULT_BRAND_COLOR,
    font: DEFAULT_BRAND_FONT,
    portalAddress: suggestPortalAddress(firmName),
    senderName: [...firmName.trim()].slice(0, 80).join("").trim(),
    replyTo: "",
    footerContact: "",
    privacyUrl: "",
    logoLight: null,
    logoDark: null,
  };
}

/** The firm's defaults, with the nearest portal address no other firm holds (`smith-2` when `smith` is taken). */
export async function firmDefaults(q: Queryable, viewer: Viewer): Promise<BrandKit> {
  const kit = defaultBrandKit(viewer.firm.name);
  const free = await row<{ address: string }>(q, "select private.free_portal_address($1, $2) as address", [viewer.firm.id, kit.portalAddress]);
  return { ...kit, portalAddress: free!.address };
}

/** Whether the workspace is a firm's: only a firm has a brand. */
export async function isFirmWorkspace(q: Queryable, workspaceId: string): Promise<boolean> {
  const ws = await row<{ kind: string }>(q, "select kind::text as kind from public.workspaces where id = $1", [workspaceId]);
  return ws?.kind === "org";
}

/** Only the kit's own fields of a stored row. */
export function kitOf(stored: BrandKit): BrandKit {
  return Object.fromEntries(BRAND_FIELDS.map((f) => [f, stored[f]])) as unknown as BrandKit;
}

/** The fields where `a` and `b` differ, in the kit's order. */
export function kitChanges(a: BrandKit, b: BrandKit): BrandKitField[] {
  return BRAND_FIELDS.filter((f) => a[f] !== b[f]);
}

/** The signed-in person's brand kit, and whether they may change it. One read per request. */
export const brandKit = cache(
  async (): Promise<BrandKitView> =>
    asViewer(async (q, viewer) => {
      const isFirm = await isFirmWorkspace(q, viewer.firm.id);
      const draft = await brandKitIn(q, viewer.firm.id, "draft");
      const published = await brandKitIn(q, viewer.firm.id, "published");
      return {
        draft: kitOf(draft ?? published ?? (isFirm ? await firmDefaults(q, viewer) : defaultBrandKit(viewer.firm.name))),
        draftSaved: draft !== null,
        published,
        canEdit: administers(viewer.role),
        roleLabel: viewer.roleLabel,
        firmName: viewer.firm.name,
        timeZone: viewer.firm.timezone,
        isFirm,
        portalDomain: portalDomain(process.env),
      };
    }),
);
