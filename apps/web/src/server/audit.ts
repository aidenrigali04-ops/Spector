import "server-only";
import type { Json } from "@spector/db";
import { headers } from "next/headers";
import { isIP } from "node:net";
import { createServiceSupabase } from "./supabase";

export interface AuditActor {
  id: string;
  label: string;
  email: string | null;
}

/** The caller's address and browser, as far as the request says. Locally there's no proxy in front. */
async function requestOrigin(): Promise<{ ip: string | null; user_agent: string | null }> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || null;
  return {
    ip: forwarded && isIP(forwarded) ? forwarded : null,
    user_agent: h.get("user-agent")?.slice(0, 500) ?? null,
  };
}

/**
 * Writes an event to the audit log of every firm the actor belongs to. For what happens outside any
 * one firm's data, like signing in. Firm data changes are audited by the database itself.
 */
export async function auditForActor(
  actor: AuditActor,
  event: { action: string; summary: string; details?: Json },
): Promise<void> {
  const service = createServiceSupabase();
  const firms = await service
    .from("workspace_members")
    .select("workspace_id, workspace:workspaces!inner(kind)")
    .eq("user_id", actor.id)
    .eq("workspace.kind", "org");
  if (firms.error) throw firms.error;
  if (firms.data.length === 0) return;

  const origin = await requestOrigin();
  const { error } = await service.from("audit_events").insert(
    firms.data.map((f) => ({
      workspace_id: f.workspace_id,
      actor_id: actor.id,
      actor_label: actor.label,
      actor_email: actor.email,
      action: event.action,
      summary: event.summary,
      target_type: "user",
      target_id: actor.id,
      details: event.details ?? {},
      ...origin,
    })),
  );
  if (error) throw error;
}

/** The actor for the person a Supabase session belongs to, named the way their profile names them. */
export async function actorFor(userId: string, fallbackEmail: string | null): Promise<AuditActor> {
  const { data } = await createServiceSupabase()
    .from("profiles")
    .select("display_name, email")
    .eq("id", userId)
    .maybeSingle();
  const email = data?.email ?? fallbackEmail;
  return { id: userId, label: data?.display_name || email || "Unknown user", email };
}
