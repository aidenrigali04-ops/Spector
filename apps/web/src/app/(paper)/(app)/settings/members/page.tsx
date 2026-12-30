import { ASSIGNABLE_ROLES } from "@spector/db";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PeopleDirectory } from "@/components/profile/people-directory";
import { firmPeople } from "@/server/member-profiles";
import { asViewer, rows } from "@/server/sql";
import { administers, getViewer, ROLE_LABELS, type FirmRole } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";
import { InviteButton, TeamTable, type RoleOption } from "./team-table";

export const metadata: Metadata = { title: "Team" };

const INTRO = "Everyone at the firm: what they practice, and the role that decides what they can do.";

export default function TeamPage({ searchParams }: PageProps<"/settings/members">) {
  return (
    <>
      <Suspense fallback={<SettingsHeader title="Team">{INTRO}</SettingsHeader>}>
        <TeamHeader />
      </Suspense>
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <TeamView searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** People (the directory, S3) or Roles (who can do what); each is its own address. */
async function TeamView({ searchParams }: Pick<PageProps<"/settings/members">, "searchParams">) {
  const { view } = await searchParams;
  const roles = view === "roles";
  return (
    <>
      <nav aria-label="Team views" className="mb-5 border-b border-line">
        <ul className="-mb-px flex gap-5">
          {[
            { href: "/settings/members", label: "People", on: !roles },
            { href: "/settings/members?view=roles", label: "Roles", on: roles },
          ].map((t) => (
            <li key={t.label}>
              <Link
                href={t.href}
                scroll={false}
                aria-current={t.on ? "page" : undefined}
                className={`inline-flex h-10 items-center border-b-2 text-sm font-medium transition-colors duration-[var(--dur-fast)] ${t.on ? "border-cta text-ink" : "border-transparent text-muted hover:text-ink"}`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {roles ? <Team /> : <People />}
    </>
  );
}

async function People() {
  const { people } = await firmPeople();
  return <PeopleDirectory people={people} />;
}

/** The roles `viewer` may give: an owner's include Owner. */
function rolesFor(role: FirmRole): RoleOption[] {
  return ASSIGNABLE_ROLES.filter((r) => r !== "owner" || role === "owner").map((r) => ({ value: r, label: ROLE_LABELS[r] }));
}

async function TeamHeader() {
  const viewer = await getViewer();
  return (
    <SettingsHeader title="Team" action={administers(viewer.role) ? <InviteButton roles={rolesFor(viewer.role)} /> : undefined}>
      {INTRO}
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
        ended: m.ended,
      }))}
      viewerId={viewer.id}
      viewerIsOwner={viewer.role === "owner"}
      canManage={administers(viewer.role)}
      roles={rolesFor(viewer.role)}
    />
  );
}
