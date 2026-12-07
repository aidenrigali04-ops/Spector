import { describe, expect, it } from "vitest";
import { ASSIGNABLE_ROLES, FIRM_ROLES, ROLE_INFO, canManageFirm, isFirmRole } from "./roles";

describe("firm roles", () => {
  it("lists the plan's six roles, most powerful first", () => {
    expect(FIRM_ROLES).toEqual(["owner", "admin", "attorney", "paralegal", "staff", "billing"]);
    expect(Object.keys(ROLE_INFO)).toEqual([...FIRM_ROLES]);
  });

  it("never offers ownership from the members list", () => {
    expect(ASSIGNABLE_ROLES).not.toContain("owner");
    expect(ASSIGNABLE_ROLES).toHaveLength(5);
  });

  it("lets only owners and admins manage the firm", () => {
    expect(FIRM_ROLES.filter(canManageFirm)).toEqual(["owner", "admin"]);
  });

  it("recognizes roles and rejects anything else", () => {
    expect(isFirmRole("paralegal")).toBe(true);
    expect(isFirmRole("member")).toBe(false);
    expect(isFirmRole(undefined)).toBe(false);
  });
});
