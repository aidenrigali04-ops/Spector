import type { MatterRow } from "@spector/db";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AccessLabel } from "./access-label";
import { ROW_LINK } from "./firm-body";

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
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-small text-muted-foreground">Each matter belongs to a client. Who can see it depends on its access.</p>
        {canCreate && matters.length > 0 ? <NewMatterButton /> : null}
      </div>
      {matters.length === 0 ? (
        <div className="flex flex-col items-start gap-4 py-8">
          <p className="text-body">No matters yet.</p>
          {canCreate ? <NewMatterButton /> : null}
        </div>
      ) : (
        <ul className="flex flex-col border-t border-border">
          {matters.map((m) => (
            <li key={m.id} className="border-b border-border">
              <Link href={`/matters/${m.id}`} className={ROW_LINK}>
                <span className="min-w-0 text-small font-medium break-words">{m.name}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                  <span className="min-w-0 break-words">{m.clientName}</span>
                  <span aria-hidden>·</span>
                  <AccessLabel access={m.access} />
                  <span aria-hidden>·</span>
                  <span>{`${m.teamSize} on the team`}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
