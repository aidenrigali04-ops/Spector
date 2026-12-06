import "server-only";
import { getClient, listClients, listMatters } from "@spector/db";
import { Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageScreen, PageFrame } from "@/components/shell/page-frame";
import { Button } from "@/components/ui/button";
import { navFeatures } from "@/lib/checks-server";
import { firmContext, tryLoad } from "@/lib/firm";
import { canCreateWork } from "@/lib/firm-rules";
import { AccessLabel } from "./access-label";
import { CLIENT_KIND_WORDS, ClientList } from "./client-list";
import { ClientForm } from "./client-form";
import { FirmBody, FirmLoadError, FirmLoading, FrameFallback, ROW_LINK, SectionHeading } from "./firm-body";

/**
 * The Clients screens, for the pages under app/clients (a page file may export only what Next allows).
 * Each reads as the signed-in member; a client the member can't read is not found, exactly like a
 * missing one.
 */

const nav = () => navFeatures(process.env);

export async function ClientsScreen() {
  const { db, member } = await firmContext();
  const clients = await tryLoad(() => listClients(db, member));
  return (
    <PageFrame title="Clients" nav={nav()}>
      {clients.ok ? (
        <FirmBody>
          <ClientList clients={clients.value} canCreate={canCreateWork(member.role)} />
        </FirmBody>
      ) : (
        <FirmLoadError line="Couldn't load clients." />
      )}
    </PageFrame>
  );
}

export function ClientsLoading() {
  return (
    <FrameFallback>
      <PageFrame title="Clients" nav={nav()}>
        <FirmLoading line="Loading clients" />
      </PageFrame>
    </FrameFallback>
  );
}

export async function NewClientScreen() {
  const { member } = await firmContext();
  if (!canCreateWork(member.role)) notFound();
  return (
    <PageFrame title="New client" nav={nav()}>
      <FirmBody>
        <ClientForm />
      </FirmBody>
    </PageFrame>
  );
}

export async function ClientScreen({ id }: { id: string }) {
  const { db, member } = await firmContext();
  const loaded = await tryLoad(async () => {
    const client = await getClient(db, member, id);
    return client ? { client, matters: await listMatters(db, member, { clientId: client.id }) } : null;
  });
  if (!loaded.ok) return <ClientLoadError />;
  // Walled, missing or a bad id: the same not-found.
  if (!loaded.value) notFound();
  const { client, matters } = loaded.value;
  const canCreate = canCreateWork(member.role);
  return (
    <PageFrame title={client.name} nav={nav()}>
      <FirmBody>
        <p className="text-small text-muted-foreground">{CLIENT_KIND_WORDS[client.kind]}</p>
        <section aria-labelledby="client-matters" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <SectionHeading id="client-matters">Matters</SectionHeading>
            {canCreate ? (
              <Button asChild variant="outline" size="lg" className="px-4 text-small">
                <Link href={`/matters/new?client=${client.id}`}>
                  <Plus aria-hidden />
                  New matter for this client
                </Link>
              </Button>
            ) : null}
          </div>
          {matters.length === 0 ? (
            <p className="text-body">No matters yet.</p>
          ) : (
            <ul className="flex flex-col border-t border-border">
              {matters.map((m) => (
                <li key={m.id} className="border-b border-border">
                  <Link href={`/matters/${m.id}`} className={ROW_LINK}>
                    <span className="min-w-0 text-small font-medium break-words">{m.name}</span>
                    <span>
                      <AccessLabel access={m.access} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </FirmBody>
    </PageFrame>
  );
}

/** A client page whose read failed. The title never names the client. */
export function ClientLoadError() {
  return (
    <PageFrame title="Client" nav={nav()}>
      <FirmLoadError line="Couldn't load this client." />
    </PageFrame>
  );
}

export function ClientLoading() {
  return (
    <FrameFallback>
      <PageFrame title="Client" nav={nav()}>
        <FirmLoading line="Loading client" />
      </PageFrame>
    </FrameFallback>
  );
}

/** Unknown, unreadable and walled clients all land here, with the same words. */
export function ClientNotFound() {
  return (
    <MessageScreen
      title="This client wasn't found"
      line="Find it in Clients."
      nav={nav()}
      actions={
        <Button asChild variant="primary" size="lg" className="px-4 text-small">
          <Link href="/clients">Clients</Link>
        </Button>
      }
    />
  );
}
