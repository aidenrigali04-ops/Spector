import "server-only";
import type { Enums } from "@specter/db";
import { redirect } from "next/navigation";
import { cache } from "react";
import { isSignedIn } from "@/lib/dev-sign-in";
import { createSupabase } from "./supabase";

export type FirmRole = Enums<"member_role">;

/** The signed-in person and the firm they're working in: what every signed-in screen may show. */
export interface Viewer {
  id: string;
  name: string;
  email: string;
  title: string | null;
  firm: { id: string; name: string; timezone: string };
  role: FirmRole;
  /** The role as the screen says it: Owner, Attorney… */
  roleLabel: string;
  /** Their other workspaces, for the switcher. */
  otherWorkspaces: { id: string; name: string }[];
}

/** What each firm role is called on screen. */
export const ROLE_LABELS: Record<FirmRole, string> = {
  owner: "Owner",
  admin: "Admin",
  attorney: "Attorney",
  paralegal: "Paralegal",
  staff: "Staff",
  billing: "Billing",
};

/** Owners and admins run the firm's settings and read its whole audit and AI work logs. */
export const administers = (role: FirmRole) => role === "owner" || role === "admin";

/**
 * The signed-in person, checked: a verified session at the second factor (aal2), and a firm to
 * work in. Anyone else goes to sign-in. One read per request, however many components ask.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  const supabase = await createSupabase();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  // Both factors, or the first alone when local development skips signing in (lib/dev-sign-in.ts).
  if (error || !claims || !isSignedIn(claims.aal)) redirect("/sign-in");
  const userId = claims.sub;

  const [profile, memberships] = await Promise.all([
    supabase.from("profiles").select("display_name, email, title").eq("id", userId).maybeSingle(),
    supabase
      .from("workspace_members")
      .select("role, created_at, workspace:workspaces!inner(id, name, kind, timezone)")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
  ]);
  if (profile.error) throw profile.error;
  if (memberships.error) throw memberships.error;

  // The oldest firm membership is the current firm until the switcher can change it (Phase 1).
  const firm = memberships.data.find((m) => m.workspace.kind === "org");
  if (!firm) redirect("/no-firm");

  const email = profile.data?.email ?? (typeof claims.email === "string" ? claims.email : "");
  return {
    id: userId,
    name: profile.data?.display_name || email,
    email,
    title: profile.data?.title ?? null,
    firm: { id: firm.workspace.id, name: firm.workspace.name, timezone: firm.workspace.timezone },
    role: firm.role,
    roleLabel: ROLE_LABELS[firm.role],
    otherWorkspaces: memberships.data
      .filter((m) => m.workspace.id !== firm.workspace.id)
      .map((m) => ({ id: m.workspace.id, name: m.workspace.kind === "personal" ? "Personal workspace" : m.workspace.name })),
  };
});
