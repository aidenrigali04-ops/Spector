import type { ClientKind, ClientRow } from "@spector/db";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ROW_LINK } from "./firm-body";

export const CLIENT_KIND_WORDS: Record<ClientKind, string> = { organization: "Organization", person: "Person" };

export function matterCount(n: number): string {
  return n === 1 ? "1 matter" : `${n} matters`;
}

export function NewClientButton() {
  return (
    <Button asChild variant="primary" size="lg" className="px-4 text-small">
      <Link href="/clients/new">
        <Plus aria-hidden />
        New client
      </Link>
    </Button>
  );
}

/** The firm's clients the member can read. `canCreate` only decides whether "New client" is offered. */
export function ClientList({ clients, canCreate }: { clients: readonly ClientRow[]; canCreate: boolean }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-small text-muted-foreground">People and organizations the firm works for.</p>
        {canCreate && clients.length > 0 ? <NewClientButton /> : null}
      </div>
      {clients.length === 0 ? (
        <div className="flex flex-col items-start gap-4 py-8">
          <p className="text-body">No clients yet.</p>
          {canCreate ? <NewClientButton /> : null}
        </div>
      ) : (
        <ul className="flex flex-col border-t border-border">
          {clients.map((c) => (
            <li key={c.id} className="border-b border-border">
              <Link href={`/clients/${c.id}`} className={ROW_LINK}>
                <span className="min-w-0 text-small font-medium break-words">{c.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                  <span>{CLIENT_KIND_WORDS[c.kind]}</span>
                  <span aria-hidden>·</span>
                  <span>{matterCount(c.matterCount)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
