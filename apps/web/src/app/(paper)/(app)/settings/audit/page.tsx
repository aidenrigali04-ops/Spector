import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState, TBody, TD, TH, THead, Table } from "@/components/ui";
import { asViewer, rows } from "@/server/sql";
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
  // Members read their own entries and those about records they can read; owners and admins the firm's.
  const events = await asViewer((q) =>
    rows<{ id: number; at: string; actor_label: string | null; action: string; summary: string | null }>(
      q,
      `select id, at, actor_label, action, summary from public.audit_events
       where workspace_id = $1 order by at desc, id desc limit 200`,
      [viewer.firm.id],
    ),
  );

  return (
    <>
      <SettingsHeader title="Audit log">
        {admin
          ? "Who did what at the firm, and when: sign-ins, members and roles, clients and matters, walls, filed email. Nobody can edit or delete an entry."
          : "What you've done at the firm, and when. Nobody can edit or delete an entry."}
      </SettingsHeader>
      {events.length === 0 ? (
        <div className="rounded-lg border border-line bg-card">
          <EmptyState title="Nothing logged yet">Sign-ins and changes show up here as they happen.</EmptyState>
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-card">
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Who</TH>
                <TH>What happened</TH>
              </tr>
            </THead>
            <TBody>
              {events.map((e) => (
                <tr key={e.id}>
                  <TD className="whitespace-nowrap text-ink-2">{formatWhen(e.at, viewer.firm.timezone)}</TD>
                  <TD className="whitespace-nowrap">
                    {e.actor_label ?? "Former member"}
                  </TD>
                  <TD>
                    <span className="text-ink">{e.summary}</span>
                    <span className="ml-2 font-mono text-xs text-muted">{e.action}</span>
                  </TD>
                </tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
