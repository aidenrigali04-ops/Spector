import "server-only";
import type { Member } from "./member";
import { isProductionDeployment } from "./checks-server";

type Env = Record<string, string | undefined>;

/**
 * The design gallery (/internal/design) is for the team: open outside a production deployment, and in
 * production only to a firm's owner or admin. Anyone else gets the same not-found as a missing page.
 */
export function designGalleryOpen(env: Env, member: Pick<Member, "role"> | null): boolean {
  if (!isProductionDeployment(env)) return true;
  return member?.role === "owner" || member?.role === "admin";
}
