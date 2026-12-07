import "server-only";
import { getClient, listClients, listMatters } from "@spector/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBody } from "@/components/shell/page-body";
import { MessageScreen, PageFrame } from "@/components/shell/page-frame";
import { Button } from "@/components/ui-classic/button";
import { navFeatures } from "@/lib/checks-server";
import { firmContext, tryLoad } from "@/lib/firm";
import { canCreateWork } from "@/lib/firm-rules";
import { ClientList, ClientView } from "./client-list";
import { ClientForm } from "./client-form";
import { FirmLoadError, FirmLoading, FrameFallback } from "./firm-body";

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
        <ClientList clients={clients.value} canCreate={canCreateWork(member.role)} />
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
      <PageBody>
        <ClientForm />
      </PageBody>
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
  return (
    <PageFrame title={client.name} nav={nav()}>
      <ClientView client={client} matters={matters} canCreate={canCreateWork(member.role)} />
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
