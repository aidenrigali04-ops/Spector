import "server-only";
import {
  FIRM_ROLE_LABELS,
  getMatter,
  listActivity,
  listClients,
  listFacts,
  listFirmPeople,
  listMatters,
} from "@spector/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { MessageScreen, PageFrame } from "@/components/shell/page-frame";
import { Button } from "@/components/ui";
import { navFeatures } from "@/lib/checks-server";
import { firmContext, tryLoad } from "@/lib/firm";
import { canCreateWork } from "@/lib/firm-rules";
import { matterChecks } from "@/lib/matter-checks";
import { CheckRows } from "@/components/history/history-list";
import { AccessForm } from "./access-form";
import { AccessLabel } from "./access-label";
import { ActivityList } from "./activity-list";
import { FactSheet } from "./fact-sheet";
import { FirmLoadError, FirmLoading, FrameFallback, SectionHeading } from "./firm-body";
import { MatterForm } from "./matter-form";
import { MatterList } from "./matter-list";
import { personName } from "./person-name";
import { TeamPanel, type TeamRow } from "./team-panel";

/**
 * The Matters screens, for the pages under app/matters. Each reads as the signed-in member; a matter the
 * member can't read (walled, team only, or another firm's) is not found, exactly like a missing one.
 */

const nav = () => navFeatures(process.env);

export async function MattersScreen() {
  const { db, member } = await firmContext();
  const matters = await tryLoad(() => listMatters(db, member));
  return (
    <PageFrame title="Matters" nav={nav()}>
      {matters.ok ? (
        <MatterList matters={matters.value} canCreate={canCreateWork(member.role)} />
      ) : (
        <FirmLoadError line="Couldn't load matters." />
      )}
    </PageFrame>
  );
}

export function MattersLoading() {
  return (
    <FrameFallback>
      <PageFrame title="Matters" nav={nav()}>
        <FirmLoading line="Loading matters" />
      </PageFrame>
    </FrameFallback>
  );
}

/** "New matter"; `clientId` (from `?client=`) preselects a client only when it is one the member can read. */
export async function NewMatterScreen({ clientId }: { clientId: string | undefined }) {
  const { db, member } = await firmContext();
  if (!canCreateWork(member.role)) notFound();
  const clients = (await listClients(db, member)).map((c) => ({ id: c.id, name: c.name }));
  const preselect = clients.some((c) => c.id === clientId) ? clientId : undefined;
  return (
    <PageFrame title="New matter" nav={nav()}>
      <PageBody>
        <MatterForm clients={clients} clientId={preselect} />
      </PageBody>
    </PageFrame>
  );
}

export async function MatterScreen({ id }: { id: string }) {
  const { db, member } = await firmContext();
  const loaded = await tryLoad(async () => {
    const matter = await getMatter(db, member, id);
    if (!matter) return null;
    const [activity, people, facts, checks] = await Promise.all([
      listActivity(db, member, matter.id, 50),
      matter.canManage ? listFirmPeople(db, member) : Promise.resolve([]),
      listFacts(db, member, matter.id),
      matterChecks(db, member, matter.id),
    ]);
    return { matter, activity, people, facts, checks };
  });
  if (!loaded.ok) return <MatterLoadError />;
  // Walled, missing or a bad id: the same not-found.
  if (!loaded.value) notFound();
  const { matter, activity, people, facts, checks } = loaded.value;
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
  return (
    <PageFrame title={matter.name} nav={nav()}>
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
          facts={facts.map((f) => ({
            id: f.id,
            kind: f.kind,
            label: f.label,
            value: f.value,
            sourceQuote: f.sourceQuote,
          }))}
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
          {matter.canManage ? <AccessForm matterId={matter.id} access={matter.access} /> : null}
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
        <Button asChild variant="primary" size="lg" className="px-4 text-sm">
          <Link href="/matters">Matters</Link>
        </Button>
      }
    />
  );
}
