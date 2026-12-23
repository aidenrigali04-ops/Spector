import { ASSIGNABLE_ROLES } from "@spector/db";
import { firmTimeZones, isSetupStep, type SetupStepId } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BrandKitForm } from "@/components/settings/brand-kit-form";
import { FirmProfileForm } from "@/components/settings/firm-profile-form";
import { SetupFrame } from "@/components/setup/setup-frame";
import { DataStep, TeamStep } from "@/components/setup/steps";
import { Button, EmptyState } from "@/components/ui";
import { brandKit } from "@/server/brand-kit";
import { firmProfile } from "@/server/firm-profile";
import { firmSetup } from "@/server/firm-setup";
import { asViewer, row, rows } from "@/server/sql";
import { ROLE_LABELS, getViewer, type FirmRole } from "@/server/viewer";
import { SetupSkeleton } from "../setup-skeleton";
import { HOME_PATH } from "@/lib/site-routing";

export const metadata: Metadata = { title: "Set up your firm" };

/**
 * One step of the guided setup (Phase 1, Slice 3), hosting what the firm already has for it: Settings' firm
 * profile and brand forms, Clients' CSV import, and Settings → Team's invite.
 */
export default function SetupStepPage({ params }: PageProps<"/setup/[step]">) {
  return (
    <Suspense fallback={<SetupSkeleton />}>
      <SetupStep params={params} />
    </Suspense>
  );
}

async function SetupStep({ params }: { params: PageProps<"/setup/[step]">["params"] }) {
  const { step } = await params;
  if (!isSetupStep(step)) notFound();
  const setup = await firmSetup();
  if (!setup.isFirm) return <Note title="Only a firm is set up here">Switch to your firm to set it up.</Note>;
  if (!setup.canSetUp)
    return <Note title="Only owners and admins set up the firm">Everything they set up is already yours to use.</Note>;
  const done = setup.progress.steps.find((s) => s.id === step)!.done;
  return (
    <SetupFrame firmName={setup.firmName} progress={setup.progress} started={setup.started} hidden={setup.hidden} current={step}>
      <StepContent step={step} done={done} />
    </SetupFrame>
  );
}

async function StepContent({ step, done }: { step: SetupStepId; done: boolean }) {
  switch (step) {
    case "profile": {
      const { profile, canEdit, roleLabel } = await firmProfile();
      return <FirmProfileForm initial={profile} canEdit={canEdit} roleLabel={roleLabel} zones={firmTimeZones()} />;
    }
    case "brand": {
      const view = await brandKit();
      return (
        <BrandKitForm
          initial={view.draft}
          published={view.published}
          canEdit={view.canEdit}
          roleLabel={view.roleLabel}
          firmName={view.firmName}
          timeZone={view.timeZone}
          isFirm={view.isFirm}
          portalDomain={view.portalDomain}
        />
      );
    }
    case "data": {
      const held = await asViewer((q, viewer) =>
        row<{ clients: number; people: number }>(
          q,
          `select (select count(*) from public.clients where workspace_id = $1 and deleted_at is null)::int as clients,
                  (select count(*) from public.people where workspace_id = $1 and deleted_at is null)::int as people`,
          [viewer.firm.id],
        ),
      );
      return <DataStep clients={held?.clients ?? 0} people={held?.people ?? 0} done={done} />;
    }
    case "team": {
      const [viewer, { profile }] = await Promise.all([getViewer(), firmProfile()]);
      const team = await asViewer((q) =>
        rows<{ user_id: string; role: FirmRole; name: string; email: string; invited: boolean }>(
          q,
          "select user_id, role, name, email, invited from public.firm_team($1)",
          [viewer.firm.id],
        ),
      );
      const roles = ASSIGNABLE_ROLES.filter((r) => r !== "owner" || viewer.role === "owner").map((r) => ({ value: r, label: ROLE_LABELS[r] }));
      return (
        <TeamStep
          team={team.map((m) => ({ userId: m.user_id, name: m.name, email: m.email, roleLabel: ROLE_LABELS[m.role] ?? m.role, invited: m.invited }))}
          roles={roles}
          access={profile.newMatterAccess}
        />
      );
    }
  }
}

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <EmptyState
      title={title}
      action={
        <Button asChild>
          <Link href={HOME_PATH}>Go to Home</Link>
        </Button>
      }
    >
      {children}
    </EmptyState>
  );
}
