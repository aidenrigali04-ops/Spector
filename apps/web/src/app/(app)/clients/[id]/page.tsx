import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ClientRecordLoadError, ClientRecordSkeleton, ClientRecordView } from "@/components/crm/client-record";
import { getClientRecord, type ClientRecord } from "@/server/crm/client-record";
import { getViewer } from "@/server/viewer";

export async function generateMetadata({ params }: PageProps<"/clients/[id]">): Promise<Metadata> {
  const { id } = await params;
  try {
    const record = await getClientRecord(id);
    return { title: record ? record.client.name : "Client not found" };
  } catch (error) {
    unstable_rethrow(error);
    return { title: "Client" };
  }
}

/**
 * A client's record. The frame is the same for every client, so the page shows the record's shape
 * at once and only the record itself waits on the address.
 */
export default function ClientPage({ params }: PageProps<"/clients/[id]">) {
  return (
    <Suspense fallback={<ClientRecordSkeleton />}>
      <ClientRecordLoader params={params} />
    </Suspense>
  );
}

async function ClientRecordLoader({ params }: Pick<PageProps<"/clients/[id]">, "params">) {
  const { id } = await params;
  let loaded: [ClientRecord | null, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([getClientRecord(id), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a client's record:", error);
    return <ClientRecordLoadError />;
  }
  const [record, viewer] = loaded;
  if (!record) notFound();
  return <ClientRecordView record={record} now={new Date().toISOString()} timeZone={viewer.firm.timezone} />;
}
