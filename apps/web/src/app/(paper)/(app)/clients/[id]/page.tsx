import { practiceChoices, type PracticeAreaId } from "@spector/core";
import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ClientRecordView } from "@/components/crm/client-record";
import { RecordLoadError, RecordSkeleton } from "@/components/crm/record-frame";
import { aiFeatureOn } from "@/lib/ai-features";
import { canDraftFollowUp } from "@/server/ai/consent";
import { eventsForRecord, type RecordEvents } from "@/server/calendar/search";
import { getClientRecord, toLogChoices, type ClientRecord } from "@/server/crm/client-record";
import { clientFacets } from "@/server/crm/clients";
import { firmMembers, type Member } from "@/server/crm/members";
import { recordCustom, type RecordCustom } from "@/server/crm/record-custom";
import { viewOnly, type ViewOnly } from "@/server/crm/view-only";
import { profileAreas } from "@/server/firm-profile";
import { inquiriesForClient, type InquiryView } from "@/server/intake";
import { getViewer } from "@/server/viewer";

/*
 * A client's name titles the tab from the record itself (see Identity), not from here: metadata is
 * replaced on every refresh, so each save in the record would blank the tab for a moment, and the
 * record knows a new name the moment it's saved.
 */
export async function generateMetadata({ params }: PageProps<"/clients/[id]">): Promise<Metadata> {
  const { id } = await params;
  try {
    const record = await getClientRecord(id);
    return { title: record ? null : "Client not found" };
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
    <Suspense fallback={<RecordSkeleton />}>
      <ClientRecordLoader params={params} />
    </Suspense>
  );
}

async function ClientRecordLoader({ params }: Pick<PageProps<"/clients/[id]">, "params">) {
  const { id } = await params;
  let loaded: [
    ClientRecord | null,
    Awaited<ReturnType<typeof getViewer>>,
    Member[],
    Awaited<ReturnType<typeof clientFacets>>,
    RecordCustom,
    PracticeAreaId[],
    InquiryView[],
    RecordEvents | null,
    ViewOnly | null,
  ];
  try {
    loaded = await Promise.all([
      getClientRecord(id),
      getViewer(),
      firmMembers(),
      clientFacets(),
      recordCustom("client", id),
      profileAreas(),
      inquiriesForClient(id),
      eventsForRecord("client", id),
      viewOnly("client", id),
    ]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a client's record:", error);
    return <RecordLoadError what="client" />;
  }
  const [record, viewer, members, facets, custom, areas, inquiries, events, looks] = loaded;
  if (!record) notFound();
  return (
    <ClientRecordView
      record={record}
      custom={custom}
      inquiries={inquiries}
      viewOnly={looks}
      brief={aiFeatureOn(process.env, "clients-brief")}
      followUps={canDraftFollowUp(record.client.aiConsent)}
      paste={record.client.aiConsent !== false && aiFeatureOn(process.env, "clients-paste")}
      members={members}
      choices={{ attorneys: facets.attorneys, practices: practiceChoices(facets.practices, areas) }}
      logChoices={toLogChoices(record, members, viewer.id)}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
      events={events}
    />
  );
}
