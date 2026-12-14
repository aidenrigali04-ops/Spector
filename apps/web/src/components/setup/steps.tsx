import Link from "next/link";
import { InviteButton, type RoleOption } from "@/app/(paper)/(app)/settings/members/team-table";
import { ImportButton } from "@/components/crm/import-sheet";
import { ACCESS_USES, ACCESS_WORDS } from "@/components/firm/access-label";
import { Badge } from "@/components/ui";

/*
 * The two steps that host more than a form (Phase 1, Slice 3). Data: the CSV import Clients already has, and what
 * the firm holds so far. Team: who is at the firm, the invite Settings → Team already has, and who sees new matters.
 */

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function DataStep({ clients, people, done }: { clients: number; people: number; done: boolean }) {
  return (
    <section aria-labelledby="setup-data-held" className="flex flex-col gap-5">
      <div className="rounded-lg border border-line bg-paper p-5">
        <h2 id="setup-data-held" className="text-sm font-semibold text-ink">
          {clients === 0 && people === 0
            ? "No clients or people yet"
            : `The firm has ${count(clients, "client", "clients")} and ${count(people, "person", "people")}`}
        </h2>
        <p className="mt-1 max-w-[60ch] text-sm text-muted">
          Upload a CSV from your spreadsheet or practice tool. You match its columns to Spector&apos;s fields and see
          every row&apos;s outcome before anything is added. An import can be undone once.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ImportButton object="client" label="Import clients" variant={done ? "secondary" : "primary"} />
          <ImportButton object="person" label="Import people" />
          <Link href="/clients/imports" className="ml-1 text-sm text-cta-ink underline-offset-[3px] hover:underline">
            Import history
          </Link>
        </div>
      </div>
    </section>
  );
}

export interface SetupTeammate {
  userId: string;
  name: string;
  email: string;
  roleLabel: string;
  invited: boolean;
}

export function TeamStep({
  team,
  roles,
  access,
}: {
  team: SetupTeammate[];
  roles: RoleOption[];
  access: "open" | "team";
}) {
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="setup-team" className="rounded-lg border border-line bg-paper">
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
          <h2 id="setup-team" className="text-sm font-semibold text-ink">
            {count(team.length, "person", "people")} at the firm
          </h2>
          <InviteButton roles={roles} />
        </div>
        <ul className="divide-y divide-line">
          {team.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 px-5 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <span className="text-ink">{m.name || m.email}</span>
                {m.name && m.email ? <span className="ml-2 text-muted">{m.email}</span> : null}
              </span>
              {m.invited ? <Badge>Invited</Badge> : null}
              <span className="w-20 shrink-0 text-right text-muted">{m.roleLabel}</span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="setup-matters" className="rounded-lg border border-line bg-paper p-5">
        <h2 id="setup-matters" className="text-sm font-semibold text-ink">
          New matters: {ACCESS_WORDS[access]}
        </h2>
        <p className="mt-1 max-w-[60ch] text-sm text-muted">
          {ACCESS_USES[access]} A matter&apos;s team can change it for that matter.{" "}
          <Link href="/setup/profile" className="text-cta-ink underline decoration-1 underline-offset-[3px]">
            Change it in the firm profile
          </Link>
        </p>
      </section>
    </div>
  );
}
