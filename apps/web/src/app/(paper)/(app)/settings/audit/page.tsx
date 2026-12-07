import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState, TBody, TD, TH, THead, Table } from "@/components/ui";
import { createSupabase } from "@/server/supabase";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton, formatWhen } from "../settings-ui";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditLogPage() {
  return (
    <Suspense
      fallback={
        <>
          <SettingsHeader title="Audit log">Who did what at the firm, and when.</SettingsHeader>
          <TableSkeleton />
        </>
      }
    >
      <AuditLog />
    </Suspense>
  );
}

async function AuditLog() {
  const viewer = await getViewer();
  const admin = administers(viewer.role);
  const supabase = await createSupabase();
  const events = await supabase
    .from("audit_events")
    .select("id, created_at, actor_label, actor_email, action, summary, ip")
    .eq("workspace_id", viewer.firm.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (events.error) throw events.error;

  return (
    <>
      <SettingsHeader title="Audit log">
        {admin
          ? "Who did what at the firm, and when: sign-ins, members and roles, AI runs, filed email. Nobody can edit or delete an entry."
          : "What you've done at the firm, and when. Nobody can edit or delete an entry."}
      </SettingsHeader>
      {events.data.length === 0 ? (
        <div className="rounded-lg border border-line bg-card">
          <EmptyState title="Nothing logged yet">Sign-ins, changes and AI runs show up here as they happen.</EmptyState>
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-card">
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Who</TH>
                <TH>What happened</TH>
                <TH>From</TH>
              </tr>
            </THead>
            <TBody>
              {events.data.map((e) => (
                <tr key={e.id}>
                  <TD className="whitespace-nowrap text-ink-2">{formatWhen(e.created_at, viewer.firm.timezone)}</TD>
                  <TD className="whitespace-nowrap">
                    <span title={e.actor_email ?? undefined}>{e.actor_label}</span>
                  </TD>
                  <TD>
                    <span className="text-ink">{e.summary}</span>
                    <span className="ml-2 font-mono text-xs text-muted">{e.action}</span>
                  </TD>
                  <TD className="whitespace-nowrap text-ink-2">{typeof e.ip === "string" ? e.ip : "—"}</TD>
                </tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
