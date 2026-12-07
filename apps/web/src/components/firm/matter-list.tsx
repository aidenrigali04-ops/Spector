import type { MatterRow } from "@spector/db";
import { Briefcase, Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui-classic/button";
import { AccessLabel } from "./access-label";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { ROW_ITEM, ROW_LINK_WITH_ICON, RowCard, RowIcon } from "./firm-body";

function NewMatterButton() {
  return (
    <Button asChild variant="primary" size="lg" className="px-4 text-small">
      <Link href="/matters/new">
        <Plus aria-hidden />
        New matter
      </Link>
    </Button>
  );
}

/** The firm's matters the member can read. `canCreate` only decides whether "New matter" is offered. */
export function MatterList({ matters, canCreate }: { matters: readonly MatterRow[]; canCreate: boolean }) {
  return (
    <PageBody>
      <PageIntro description="Each matter belongs to a client. Who can see it depends on its access." action={canCreate ? <NewMatterButton /> : undefined} />
      {matters.length === 0 ? (
        <p className="text-body">No matters yet.</p>
      ) : (
        <RowCard>
          {matters.map((m) => (
            <li key={m.id} className={ROW_ITEM}>
              <Link href={`/matters/${m.id}`} className={ROW_LINK_WITH_ICON}>
                <RowIcon icon={Briefcase} />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="min-w-0 text-small font-medium break-words">{m.name}</span>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                    <span className="min-w-0 break-words">{m.clientName}</span>
                    <span aria-hidden>·</span>
                    <AccessLabel access={m.access} />
                    <span aria-hidden>·</span>
                    <span>{`${m.teamSize} on the team`}</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </RowCard>
      )}
    </PageBody>
  );
}
