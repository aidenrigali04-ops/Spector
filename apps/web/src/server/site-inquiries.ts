import "server-only";
import type { LetterTopic } from "@/components/site/contact/topics";
import { firmDbFromEnv } from "@/lib/db";

interface Sender {
  name: string;
  email: string;
  firm: string | null;
  teamSize: "1" | "2-5" | "6-20" | "21-100" | "100+" | null;
  message: string | null;
}

/** A "Talk to us" request from the public site's plans (S1). */
export interface SiteInquiry extends Sender {
  plan: "Practice" | "Firm";
}

/** A letter from the Contact page (S15), or someone asking to hear when sign-up opens. */
export interface SiteLetter extends Sender {
  topic: LetterTopic;
}

/** Either one, as Spector's staff read them: a request has a plan, a letter has a topic. */
export interface SiteInquiryRow extends Sender {
  id: string;
  plan: SiteInquiry["plan"] | null;
  topic: LetterTopic | null;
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

/** Saves a letter, the same way. Throws when far more arrive at once than people could be writing. */
export async function saveSiteLetter(l: SiteLetter): Promise<void> {
  await (await db()).asServer((q) =>
    q.query("select public.submit_site_letter($1, $2, $3, $4, $5, $6)", [l.topic, l.name, l.email, l.firm, l.teamSize, l.message]),
  );
}

/** The newest requests and letters, for Spector's staff. */
export async function recentSiteInquiries(limit = 200): Promise<SiteInquiryRow[]> {
  const r = await (await db()).asServer((q) =>
    q.query<{
      id: string;
      plan: SiteInquiry["plan"] | null;
      topic: LetterTopic | null;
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
    topic: row.topic,
    name: row.name,
    email: row.email,
    firm: row.firm,
    teamSize: row.team_size,
    message: row.message,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}
