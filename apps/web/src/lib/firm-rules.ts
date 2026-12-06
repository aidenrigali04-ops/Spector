import type { FirmRole } from "@spector/db";

/**
 * Who may create clients and matters (plan ruling: owners, admins and attorneys). The database enforces
 * it; the screens use this only so they never offer a button that will always be refused.
 */
const CREATORS: readonly FirmRole[] = ["owner", "admin", "attorney"];

export function canCreateWork(role: FirmRole): boolean {
  return CREATORS.includes(role);
}
