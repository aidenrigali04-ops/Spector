import type { Metadata } from "next";
import { Suspense } from "react";
import { Avatar, Badge, TBody, TD, TH, THead, Table } from "@/components/ui";
import { createSupabase } from "@/server/supabase";
import { ROLE_LABELS, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";

export const metadata: Metadata = { title: "Members" };

export default function MembersPage() {
  return (
    <>
      <SettingsHeader title="Members">Everyone at the firm and their role. A role decides what someone can do.</SettingsHeader>
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Members />
      </Suspense>
    </>
  );
}

async function Members() {
  const viewer = await getViewer();
  const supabase = await createSupabase();
  const members = await supabase
    .from("workspace_members")
    .select("user_id, role, created_at")
    .eq("workspace_id", viewer.firm.id)
    .order("created_at", { ascending: true });
  if (members.error) throw members.error;
  const profiles = await supabase
    .from("profiles")
    .select("id, display_name, email, title")
    .in(
      "id",
      members.data.map((m) => m.user_id),
    );
  if (profiles.error) throw profiles.error;
  const byId = new Map(profiles.data.map((p) => [p.id, p]));

  return (
    <div className="rounded-lg border border-line bg-card">
      <Table>
        <THead>
          <tr>
            <TH>Name</TH>
            <TH>Title</TH>
            <TH>Role</TH>
          </tr>
        </THead>
        <TBody>
          {members.data.map((m) => {
            const p = byId.get(m.user_id);
            const name = p?.display_name || p?.email || "Former member";
            return (
              <tr key={m.user_id}>
                <TD>
                  <span className="flex items-center gap-2.5">
                    <Avatar name={name} size="sm" />
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="truncate font-medium text-ink">
                        {name}
                        {m.user_id === viewer.id ? <span className="ml-1.5 font-normal text-muted">(you)</span> : null}
                      </span>
                      <span className="truncate text-xs text-muted">{p?.email}</span>
                    </span>
                  </span>
                </TD>
                <TD className="text-ink-2">{p?.title ?? "—"}</TD>
                <TD>
                  <Badge tone={m.role === "owner" || m.role === "admin" ? "blue" : "neutral"}>{ROLE_LABELS[m.role]}</Badge>
                </TD>
              </tr>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
