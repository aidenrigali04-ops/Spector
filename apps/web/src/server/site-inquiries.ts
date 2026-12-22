import "server-only";
import { firmDbFromEnv } from "@/lib/db";

/** A "Talk to us" request from the public site's plans (S1). */
export interface SiteInquiry {
  plan: "Practice" | "Firm";
  name: string;
  email: string;
  firm: string | null;
  teamSize: "1" | "2-5" | "6-20" | "21-100" | "100+" | null;
  message: string | null;
}

export interface SiteInquiryRow extends SiteInquiry {
  id: string;
  createdAt: string;
}

async function db() {
  const d = await firmDbFromEnv();
  if (!d) throw new Error("There is no database (set SPECTOR_DATABASE_URL, or run locally).");
  return d;
}

/** Saves a request. The database drops a flood from one address quietly, so this never says whether it was kept. */
export async function saveSiteInquiry(i: SiteInquiry): Promise<void> {
  await (await db()).asServer((q) =>
    q.query("select public.submit_site_inquiry($1, $2, $3, $4, $5, $6)", [i.plan, i.name, i.email, i.firm, i.teamSize, i.message]),
  );
}

/** The newest requests, for Spector's staff. */
export async function recentSiteInquiries(limit = 200): Promise<SiteInquiryRow[]> {
  const r = await (await db()).asServer((q) =>
    q.query<{
      id: string;
      plan: SiteInquiry["plan"];
      name: string;
      email: string;
      firm: string | null;
      team_size: SiteInquiry["teamSize"];
      message: string | null;
      created_at: string | Date;
    }>("select * from public.site_inquiries_recent($1)", [limit]),
  );
  return r.rows.map((row) => ({
    id: row.id,
    plan: row.plan,
    name: row.name,
    email: row.email,
    firm: row.firm,
    teamSize: row.team_size,
    message: row.message,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}
