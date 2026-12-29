import type { Metadata } from "next";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PersonRecordView } from "@/components/crm/person-record";
import { RecordLoadError, RecordSkeleton } from "@/components/crm/record-frame";
import { canDraftFollowUp } from "@/server/ai/consent";
import { firmMembers, type Member } from "@/server/crm/members";
import { recordCustom, type RecordCustom } from "@/server/crm/record-custom";
import { getPersonRecord, isIndividualClient, toPersonLogChoices, type PersonRecord } from "@/server/crm/person-record";
import { viewOnly } from "@/server/crm/view-only";
import { getViewer } from "@/server/viewer";

/*
 * A person's name titles the tab from the record itself, as a client's does: metadata is replaced
 * on every refresh, so each save in the record would blank the tab for a moment.
 */
export async function generateMetadata({ params }: PageProps<"/clients/people/[id]">): Promise<Metadata> {
  const { id } = await params;
  try {
    const record = await getPersonRecord(id);
    return { title: record ? null : "Person not found" };
  } catch (error) {
    unstable_rethrow(error);
    return { title: "Person" };
  }
}

/**
 * A person's record. The frame is the same for everyone, so the page shows the record's shape at
 * once and only the record itself waits on the address.
 */
export default function PersonPage({ params }: PageProps<"/clients/people/[id]">) {
  return (
    <Suspense fallback={<RecordSkeleton tabs={2} />}>
      <PersonRecordLoader params={params} />
    </Suspense>
  );
}

async function PersonRecordLoader({ params }: Pick<PageProps<"/clients/people/[id]">, "params">) {
  const { id } = await params;
  let loaded: [PersonRecord | null, Awaited<ReturnType<typeof getViewer>>, Member[], RecordCustom];
  let individual = false;
  try {
    loaded = await Promise.all([getPersonRecord(id), getViewer(), firmMembers(), recordCustom("person", id)]);
    // An individual client is a client, not a contact: their record is the client's.
    if (!loaded[0]) individual = await isIndividualClient(id);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a person's record:", error);
    return <RecordLoadError what="person" />;
  }
  if (individual) redirect(`/clients/${id}`);
  const [record, viewer, members, custom] = loaded;
  if (!record) notFound();
  // Someone at no client, or at one that's deleted, has nothing to write from.
  const { client } = record;
  const followUps = client !== null && !client.deleted && canDraftFollowUp(client.aiConsent) && !(await viewOnly("client", client.id));
  return (
    <PersonRecordView
      record={record}
      custom={custom}
      members={members}
      logChoices={toPersonLogChoices(record, members, viewer.id)}
      followUps={followUps}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
    />
  );
}
