import type { ClientKind, ClientRow, MatterRow } from "@spector/db";
import { Briefcase, Building2, Plus, User, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { AccessLabel } from "./access-label";
import { ROW_ITEM, ROW_LINK_WITH_ICON, RowCard, RowIcon, SectionHeading } from "./firm-body";

export const CLIENT_KIND_WORDS: Record<ClientKind, string> = {
  organization: "Organization",
  person: "Person",
};

/** Each kind's row mark; the kind's word is on the row too, so the icon is never alone. */
const CLIENT_KIND_ICONS: Record<ClientKind, LucideIcon> = { organization: Building2, person: User };

export function matterCount(n: number): string {
  return n === 1 ? "1 matter" : `${n} matters`;
}

export function NewClientButton() {
  return (
    <Button asChild variant="primary" size="lg" className="px-4 text-sm">
      <Link href="/clients/new">
        <Plus aria-hidden />
        New client
      </Link>
    </Button>
  );
}

/** The firm's clients the member can read. `canCreate` only decides whether "New client" is offered. */
export function ClientList({
  clients,
  canCreate,
}: {
  clients: readonly ClientRow[];
  canCreate: boolean;
}) {
  return (
    <PageBody>
      <PageIntro
        description="People and organizations the firm works for."
        action={canCreate ? <NewClientButton /> : undefined}
      />
      {clients.length === 0 ? (
        <p className="text-base">No clients yet.</p>
      ) : (
        <RowCard>
          {clients.map((c) => (
            <li key={c.id} className={ROW_ITEM}>
              <Link href={`/clients/${c.id}`} className={ROW_LINK_WITH_ICON}>
                <RowIcon icon={CLIENT_KIND_ICONS[c.kind]} />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="min-w-0 text-sm font-medium break-words">{c.name}</span>
                  <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                    <span>{CLIENT_KIND_WORDS[c.kind]}</span>
                    <span aria-hidden>·</span>
                    <span>{matterCount(c.matterCount)}</span>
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

/** One client: its type, and its matters with their access. `canCreate` only decides "New matter for this client". */
export function ClientView({
  client,
  matters,
  canCreate,
}: {
  client: ClientRow;
  matters: readonly MatterRow[];
  canCreate: boolean;
}) {
  return (
    <PageBody>
      <PageIntro
        description={CLIENT_KIND_WORDS[client.kind]}
        action={
          canCreate ? (
            <Button asChild variant="primary" size="lg" className="px-4 text-sm">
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
          <p className="text-base">No matters yet.</p>
        ) : (
          <RowCard>
            {matters.map((m) => (
              <li key={m.id} className={ROW_ITEM}>
                <Link href={`/matters/${m.id}`} className={ROW_LINK_WITH_ICON}>
                  <RowIcon icon={Briefcase} />
                  <span className="flex min-w-0 flex-col items-start gap-1">
                    <span className="min-w-0 text-sm font-medium break-words">{m.name}</span>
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
