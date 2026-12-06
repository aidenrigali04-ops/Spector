import type { ClientKind, ClientRow, MatterRow } from "@spector/db";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { AccessLabel } from "./access-label";
import { ROW_ITEM, ROW_LINK, RowCard, SectionHeading } from "./firm-body";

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
    <PageBody>
      <PageIntro description="People and organizations the firm works for." action={canCreate ? <NewClientButton /> : undefined} />
      {clients.length === 0 ? (
        <p className="text-body">No clients yet.</p>
      ) : (
        <RowCard>
          {clients.map((c) => (
            <li key={c.id} className={ROW_ITEM}>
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
        </RowCard>
      )}
    </PageBody>
  );
}

/** One client: its type, and its matters with their access. `canCreate` only decides "New matter for this client". */
export function ClientView({ client, matters, canCreate }: { client: ClientRow; matters: readonly MatterRow[]; canCreate: boolean }) {
  return (
    <PageBody>
      <PageIntro
        description={CLIENT_KIND_WORDS[client.kind]}
        action={
          canCreate ? (
            <Button asChild variant="primary" size="lg" className="px-4 text-small">
              <Link href={`/matters/new?client=${client.id}`}>
                <Plus aria-hidden />
                New matter for this client
              </Link>
            </Button>
          ) : undefined
        }
      />
      <section aria-labelledby="client-matters" className="flex flex-col gap-3">
        <SectionHeading id="client-matters">Matters</SectionHeading>
        {matters.length === 0 ? (
          <p className="text-body">No matters yet.</p>
        ) : (
          <RowCard>
            {matters.map((m) => (
              <li key={m.id} className={ROW_ITEM}>
                <Link href={`/matters/${m.id}`} className={ROW_LINK}>
                  <span className="min-w-0 text-small font-medium break-words">{m.name}</span>
                  <span>
                    <AccessLabel access={m.access} />
                  </span>
                </Link>
              </li>
            ))}
          </RowCard>
        )}
      </section>
    </PageBody>
  );
}
