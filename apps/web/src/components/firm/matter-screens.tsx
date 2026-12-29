import "server-only";
import {
  FIRM_ROLE_LABELS,
  getMatter,
  listActivity,
  listFacts,
  listFactVersions,
  listFirmPeople,
} from "@spector/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { MessageScreen, PageFrame } from "@/components/shell/page-frame";
import { Button } from "@/components/ui";
import { navFeatures } from "@/lib/checks-server";
import { firmContext, tryLoad } from "@/lib/firm";
import { matterChecks } from "@/lib/matter-checks";
import { viewOnly } from "@/server/crm/view-only";
import { getViewer } from "@/server/viewer";
import { CheckRows } from "@/components/history/history-list";
import { AskForAccessHere } from "../access/ask-here";
import { MatterAccess } from "../access/matter-access";
import { ViewOnlyBanner } from "../crm/view-only-banner";
import { Suspense } from "react";
import { AccessForm } from "./access-form";
import { AccessLabel } from "./access-label";
import { ActivityList } from "./activity-list";
import { FactSheet, type FactSheetRow } from "./fact-sheet";
import { FirmLoadError, FirmLoading, FrameFallback, SectionHeading } from "./firm-body";
import { personName } from "./person-name";
import { TeamPanel, type TeamRow } from "./team-panel";

/**
 * The old matter file (/matters/[id]/file) until C2 moves it into the matter record. Each reads as the signed-in member; a matter the
 * member can't read (walled, team only, or another firm's) is not found, exactly like a missing one.
 */

const nav = () => navFeatures(process.env);

export async function MatterScreen({ id }: { id: string }) {
  const { db, member } = await firmContext();
  const loaded = await tryLoad(async () => {
    const matter = await getMatter(db, member, id);
    if (!matter) return null;
    const [activity, people, facts, versions, checks, viewer, looks] = await Promise.all([
      listActivity(db, member, matter.id, 50),
      matter.canManage ? listFirmPeople(db, member) : Promise.resolve([]),
      listFacts(db, member, matter.id, { retired: true }),
      listFactVersions(db, member, matter.id),
      matterChecks(db, member, matter.id),
      getViewer(),
      viewOnly("matter", matter.id),
    ]);
    return { matter, activity, people, facts, versions, checks, looks, timeZone: viewer.firm.timezone };
  });
  if (!loaded.ok) return <MatterLoadError />;
  // Walled, missing or a bad id: the same not-found.
  if (!loaded.value) notFound();
  const { matter, activity, people, facts, versions, checks, looks, timeZone } = loaded.value;
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });
  const factRows: (FactSheetRow & { retired: boolean })[] = facts.map((f) => ({
    id: f.id,
    kind: f.kind,
    label: f.label,
    value: f.value,
    sourceQuote: f.sourceQuote,
    versionId: f.versionId,
    classification: f.classification,
    retired: f.retiredAt !== null,
    history: versions
      .filter((v) => v.factId === f.id)
      .map((v) => ({
        id: v.id,
        cause: v.cause,
        byName: v.byName === null ? null : personName(v.byName),
        when: day.format(new Date(v.at)),
        reason: v.reason,
        label: v.label,
        value: v.value,
        classification: v.classification,
      })),
  }));
  const onTeam = new Set(matter.team.map((t) => t.userId));
  const team: TeamRow[] = matter.team.map((t) => ({
    ...(matter.canManage ? { id: t.userId } : {}),
    name: personName(t.name),
    role: FIRM_ROLE_LABELS[t.role],
    lead: t.teamRole === "lead",
  }));
  const candidates = people
    .filter((p) => !onTeam.has(p.userId))
    .map((p) => ({ id: p.userId, name: personName(p.name) }));
  // Everyone at the firm opens it now. Kept to its team, it takes its lead attorney along (20261228001017).
  const joins = matter.access === "open" ? candidates.find((p) => p.id === matter.leadId)?.name : undefined;
  return (
    <PageFrame title={matter.name} nav={nav()}>
      {looks ? <ViewOnlyBanner object="matter" ask={looks.ask} /> : null}
      <PageBody>
        <PageIntro
          description={
            <span className="flex flex-wrap items-center gap-2">
              <Link
                href={`/clients/${matter.clientId}`}
                className="text-cta-ink underline-offset-4 hover:underline"
              >
                {matter.clientName}
              </Link>
              <span aria-hidden>·</span>
              <AccessLabel access={matter.access} />
            </span>
          }
        />
        <FactSheet
          matterId={matter.id}
          facts={factRows.filter((f) => !f.retired)}
          retired={factRows.filter((f) => f.retired)}
          readOnly={looks !== null}
        />
        <section aria-labelledby="matter-checks" className="flex flex-col gap-3">
          <SectionHeading id="matter-checks">Checks</SectionHeading>
          {checks.length === 0 ? (
            <p className="text-base">No checks filed yet.</p>
          ) : (
            <CheckRows checks={checks} showMatter={false} />
          )}
        </section>
        <section aria-labelledby="matter-team" className="flex flex-col gap-3">
          <SectionHeading id="matter-team">Team</SectionHeading>
          <TeamPanel
            matterId={matter.id}
            team={team}
            candidates={candidates}
            canManage={matter.canManage}
          />
          {matter.canManage ? <AccessForm matterId={matter.id} access={matter.access} joins={joins} /> : null}
          <Suspense fallback={null}>
            <MatterAccess matterId={matter.id} />
          </Suspense>
        </section>
        <section aria-labelledby="matter-activity" className="flex flex-col gap-3">
          <SectionHeading id="matter-activity">Activity</SectionHeading>
          <ActivityList rows={activity} />
        </section>
      </PageBody>
    </PageFrame>
  );
}

/** A matter page whose read failed. The title never names the matter. */
export function MatterLoadError() {
  return (
    <PageFrame title="Matter" nav={nav()}>
      <FirmLoadError line="Couldn't load this matter." />
    </PageFrame>
  );
}

export function MatterLoading() {
  return (
    <FrameFallback>
      <PageFrame title="Matter" nav={nav()}>
        <FirmLoading line="Loading matter" />
      </PageFrame>
    </FrameFallback>
  );
}

/** Unknown, unreadable and walled matters all land here, with the same words. */
export function MatterNotFound() {
  return (
    <MessageScreen
      title="This matter wasn't found"
      line="Find it in Matters."
      nav={nav()}
      actions={
        <div className="flex flex-col items-center gap-4">
          <AskForAccessHere />
          <Button asChild variant="primary" size="lg" className="px-4 text-sm">
            <Link href="/matters">Matters</Link>
          </Button>
        </div>
      }
    />
  );
}
