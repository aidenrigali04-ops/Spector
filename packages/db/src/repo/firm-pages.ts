import type { SpectorDb } from "../types";
import { ENTRY, FROM, firmIsPublic, LISTED, type DirectoryEntry } from "./directory";

/*
 * S11: a firm's public page, read as the server because a visitor has no account. Nothing comes back unless the page is
 * published and one of the firm's lawyers is in the directory, and the lawyers shown are exactly those.
 */
export interface PublishedFirm {
  slug: string;
  name: string;
  headline: string | null;
  about: string | null;
  founded: number | null;
  phone: string | null;
  website: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  /** From the firm's published brand kit. */
  color: string | null;
  /** The logo's id, which changes when the logo does. */
  logo: string | null;
  lawyers: DirectoryEntry[];
}

export async function publishedFirm(db: SpectorDb, slug: string): Promise<PublishedFirm | null> {
  return db.asServer(async (q) => {
    const found = await q.query<Omit<PublishedFirm, "lawyers"> & { id: string }>(
      `select f.workspace_id::text as id, f.slug, w.name, f.headline, f.about, f.founded, f.phone, f.website, f.street, f.city, f.state,
         k.color, k.logo_light::text as logo
       from public.firm_pages f join public.workspaces w on w.id = f.workspace_id
         left join public.brand_kits k on k.workspace_id = f.workspace_id and k.stage = 'published'
       where f.slug = $1 and ${firmIsPublic("f")}`,
      [slug],
    );
    const firm = found.rows[0];
    if (!firm) return null;
    const { id, ...page } = firm;
    const lawyers = await q.query<DirectoryEntry>(
      `select ${ENTRY} ${FROM} where ${LISTED} and v.content ->> 'kind' = 'lawyer' and v.workspace_id = $1::uuid
       order by m.open_to_requests desc, lower(v.content ->> 'name'), v.slug limit 200`,
      [id],
    );
    return { ...page, lawyers: lawyers.rows };
  });
}

/** Every public firm page's address, for the sitemap. */
export async function firmPageSlugs(db: SpectorDb): Promise<string[]> {
  const r = await db.asServer((q) => q.query<{ slug: string }>(`select f.slug from public.firm_pages f where ${firmIsPublic("f")} order by f.slug limit 45000`));
  return r.rows.map((x) => x.slug);
}

/** The logo on a public firm page, by the page's address. */
export async function firmLogo(db: SpectorDb, slug: string): Promise<{ type: string; data: string } | null> {
  const r = await db.asServer((q) =>
    q.query<{ type: string; data: string }>(
      `select a.content_type as type, encode(a.bytes, 'base64') as data
       from public.firm_pages f join public.brand_kits k on k.workspace_id = f.workspace_id and k.stage = 'published'
         join public.brand_assets a on a.id = k.logo_light
       where f.slug = $1 and ${firmIsPublic("f")}`,
      [slug],
    ),
  );
  return r.rows[0] ?? null;
}

/** The states whose rules on advertising a firm's page answers to: wherever anyone there is admitted, or says they are. */
export async function firmAdStates(db: SpectorDb, workspaceId: string): Promise<string[]> {
  const r = await db.asServer((q) =>
    q.query<{ state: string }>(
      `select distinct b.state from public.bar_admissions b join public.workspace_members wm on wm.user_id = b.user_id
       where wm.workspace_id = $1::uuid and b.status <> 'rejected' order by b.state`,
      [workspaceId],
    ),
  );
  return r.rows.map((x) => x.state);
}

/** Someone at the firm who could be on its page, and what's between them and it. */
export interface FirmRosterRow {
  userId: string;
  name: string;
  state: "listed" | "unchecked" | "unpublished";
}

/** The firm's lawyers, for its owners and admins (the caller checks that): who's on the page, and why anyone isn't. */
export async function firmRoster(db: SpectorDb, workspaceId: string): Promise<FirmRosterRow[]> {
  const r = await db.asServer((q) =>
    q.query<FirmRosterRow>(
      `select wm.user_id::text as "userId", coalesce(nullif(p.display_name, ''), p.email, '') as name,
         case when live.listed then 'listed' when live.listed is not null then 'unchecked' else 'unpublished' end as state
       from public.workspace_members wm
         join public.profiles p on p.id = wm.user_id
         left join public.member_profiles mp on mp.user_id = wm.user_id
         left join lateral (select (${LISTED}) as listed from public.member_profile_versions v
           where v.user_id = wm.user_id and v.workspace_id = wm.workspace_id and v.status = 'published' and v.visibility = 'public'
             and v.content ->> 'kind' = 'lawyer' limit 1) live on true
       where wm.workspace_id = $1::uuid and (wm.role = 'attorney' or mp.practicing_lawyer) and not coalesce(mp.law_student, false)
       order by (live.listed is true) desc, lower(coalesce(nullif(p.display_name, ''), p.email, '')) limit 200`,
      [workspaceId],
    ),
  );
  return r.rows;
}
