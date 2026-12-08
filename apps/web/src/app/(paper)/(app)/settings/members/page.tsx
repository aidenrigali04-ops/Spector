import { ASSIGNABLE_ROLES } from "@spector/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { asViewer, rows } from "@/server/sql";
import { administers, getViewer, ROLE_LABELS, type FirmRole } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";
import { InviteButton, TeamTable, type RoleOption } from "./team-table";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage() {
  return (
    <>
      <Suspense fallback={<SettingsHeader title="Team">Everyone at the firm and their role. A role decides what someone can do.</SettingsHeader>}>
        <TeamHeader />
      </Suspense>
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Team />
      </Suspense>
    </>
  );
}

/** The roles `viewer` may give: an owner's include Owner. */
function rolesFor(role: FirmRole): RoleOption[] {
  return ASSIGNABLE_ROLES.filter((r) => r !== "owner" || role === "owner").map((r) => ({ value: r, label: ROLE_LABELS[r] }));
}

async function TeamHeader() {
  const viewer = await getViewer();
  return (
    <SettingsHeader title="Team" action={administers(viewer.role) ? <InviteButton roles={rolesFor(viewer.role)} /> : undefined}>
      Everyone at the firm and their role. A role decides what someone can do.
    </SettingsHeader>
  );
}

async function Team() {
  const viewer = await getViewer();
  const members = await asViewer((q) =>
    rows<{ user_id: string; role: FirmRole; name: string; email: string; title: string | null; invited: boolean }>(
      q,
      "select user_id, role, name, email, title, invited from public.firm_team($1)",
      [viewer.firm.id],
    ),
  );
  return (
    <TeamTable
      members={members.map((m) => ({
        userId: m.user_id,
        name: m.name,
        email: m.email,
        title: m.title,
        role: m.role,
        roleLabel: ROLE_LABELS[m.role] ?? m.role,
        invited: m.invited,
      }))}
      viewerId={viewer.id}
      viewerIsOwner={viewer.role === "owner"}
      canManage={administers(viewer.role)}
      roles={rolesFor(viewer.role)}
    />
  );
}
