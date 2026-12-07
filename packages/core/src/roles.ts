/**
 * Firm roles (Product Development Plan: Access control). A role decides what someone can do in the
 * firm. Which clients and matters they can see is decided per matter (Phase 1). Browser-safe.
 */
export const FIRM_ROLES = ["owner", "admin", "attorney", "paralegal", "staff", "billing"] as const;
export type FirmRole = (typeof FIRM_ROLES)[number];

export const ROLE_INFO: Readonly<Record<FirmRole, { label: string; summary: string }>> = {
  owner: { label: "Owner", summary: "Everything, including billing, security and closing the account." },
  admin: { label: "Admin", summary: "People, roles, templates and firm settings." },
  attorney: { label: "Attorney", summary: "Opens matters and approves documents, signatures and invoices." },
  paralegal: { label: "Paralegal", summary: "Drafts and prepares in their matters. An attorney approves what's sent." },
  staff: { label: "Staff", summary: "Supports the matters they're on. An attorney approves what's sent." },
  billing: { label: "Billing", summary: "Time, invoices and payments." },
};

/** Ownership is never handed out from the members list; it moves only by an owner transfer. */
export const ASSIGNABLE_ROLES: readonly FirmRole[] = FIRM_ROLES.filter((r) => r !== "owner");

export function isFirmRole(value: unknown): value is FirmRole {
  return typeof value === "string" && (FIRM_ROLES as readonly string[]).includes(value);
}

/** Owners and admins manage the firm's people and settings, and read its audit log and AI work log. */
export function canManageFirm(role: FirmRole): boolean {
  return role === "owner" || role === "admin";
}
