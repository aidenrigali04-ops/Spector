import { practiceChoices, type PracticeAreaId } from "@spector/core";
import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { MatterRecordView } from "@/components/crm/matter-record";
import { RecordLoadError, RecordSkeleton } from "@/components/crm/record-frame";
import { aiFeatureOn } from "@/lib/ai-features";
import { matterTab } from "@/lib/matter-tabs";
import { canSuggestNextStep, canTidyNotes } from "@/server/ai/consent";
import { eventsForRecord, type RecordEvents } from "@/server/calendar/search";
import { clientFacets } from "@/server/crm/clients";
import { matterFollowThrough, type MatterFollowThrough } from "@/server/crm/follow-through";
import { leadShutOut, type LeadShutOut } from "@/server/crm/matter-lead";
import { getMatterRecord, type MatterRecord } from "@/server/crm/matter-record";
import { hasStalled } from "@/server/crm/matters";
import { firmMembers, type Member } from "@/server/crm/members";
import { recordCustom, type RecordCustom } from "@/server/crm/record-custom";
import { viewOnly, type ViewOnly } from "@/server/crm/view-only";
import { profileAreas } from "@/server/firm-profile";
import { getViewer } from "@/server/viewer";

/*
 * A matter's number and name title the tab from the record itself (see Identity), not from here:
 * metadata is replaced on every refresh, so each save would blank the tab for a moment.
 */
export async function generateMetadata({ params }: PageProps<"/matters/[id]">): Promise<Metadata> {
  const { id } = await params;
  try {
    const record = await getMatterRecord(id);
    return { title: record ? null : "Matter not available" };
  } catch (error) {
    unstable_rethrow(error);
    return { title: "Matter" };
  }
}

/** A matter's record. The frame is the same for every matter, so its shape shows at once. */
export default function MatterPage({ params, searchParams }: PageProps<"/matters/[id]">) {
  return (
    <Suspense fallback={<RecordSkeleton tabs={2} />}>
      <MatterRecordLoader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function MatterRecordLoader({ params, searchParams }: PageProps<"/matters/[id]">) {
  const { id } = await params;
  const { tab } = await searchParams;
  let loaded: [
    MatterRecord | null,
    Awaited<ReturnType<typeof getViewer>>,
    Member[],
    Awaited<ReturnType<typeof clientFacets>>,
    RecordCustom,
    PracticeAreaId[],
    RecordEvents | null,
    MatterFollowThrough | null,
    LeadShutOut,
    ViewOnly | null,
  ];
  try {
    loaded = await Promise.all([
      getMatterRecord(id),
      getViewer(),
      firmMembers(),
      clientFacets(),
      recordCustom("matter", id),
      profileAreas(),
      eventsForRecord("matter", id),
      matterFollowThrough(id),
      leadShutOut(id),
      viewOnly("matter", id),
    ]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a matter's record:", error);
    return <RecordLoadError what="matter" />;
  }
  const [record, viewer, members, facets, custom, areas, events, followThrough, leadCan, looks] = loaded;
  if (!record) notFound();
  // The practice areas the firm uses, those with a pipeline of their own, and the firm profile's.
  const practices = practiceChoices([...facets.practices, ...record.practiceAreas], areas);
  const startTab = matterTab(tab);
  return (
    <MatterRecordView
      // A link to another tab opens that one, whichever was open here before.
      key={startTab}
      record={record}
      custom={custom}
      members={members}
      choices={{ attorneys: facets.attorneys, practices }}
      logChoices={{
        matters: [],
        people: record.people,
        members: members.map((m) => ({ id: m.id, name: m.name })),
        viewerId: viewer.id,
        tidy: canTidyNotes(record.client.aiConsent),
      }}
      followThrough={followThrough}
      leadCan={leadCan}
      viewOnly={looks}
      brief={aiFeatureOn(process.env, "clients-brief")}
      nextStep={canSuggestNextStep(record.client.aiConsent) && hasStalled(record, new Date(), viewer.firm.timezone)}
      viewer={{ id: viewer.id, canReview: viewer.role === "owner" || viewer.role === "admin" || viewer.role === "attorney" }}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
      events={events}
      startTab={startTab}
    />
  );
}
