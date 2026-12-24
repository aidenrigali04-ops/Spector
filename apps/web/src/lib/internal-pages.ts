import "server-only";
import type { Member } from "./member";
import { isProductionDeployment } from "./checks-server";
import { hostedDbAsked } from "./env";

type Env = Record<string, string | undefined>;

/**
 * The design gallery (/internal/design) is for the team: open outside a production deployment, and in
 * production only to a firm's owner or admin. Anyone else gets the same not-found as a missing page.
 */
export function designGalleryOpen(env: Env, member: Pick<Member, "role"> | null): boolean {
  if (!isProductionDeployment(env)) return true;
  return member?.role === "owner" || member?.role === "admin";
}

/**
 * Spector's own staff pages (site requests now, the bar-verification queue with the directory): open to anyone only
 * where the data is this computer's own. In production, and on a preview that reads the hosted database, only to a
 * signed-in person whose email is in SPECTOR_STAFF_EMAILS (comma-separated). A firm's owner is not Spector staff.
 */
export function staffPagesOpen(env: Env, member: Pick<Member, "email"> | null): boolean {
  if (!isProductionDeployment(env) && !hostedDbAsked(env)) return true;
  if (!member) return false;
  const staff = (env.SPECTOR_STAFF_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return staff.includes(member.email.trim().toLowerCase());
}
