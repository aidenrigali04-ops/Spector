import type { Metadata } from "next";
import { firmTimeZones } from "@spector/core";
import Link from "next/link";
import { Suspense } from "react";
import { ConflictsReviewerCard } from "@/components/settings/conflicts-reviewer-card";
import { FirmProfileForm } from "@/components/settings/firm-profile-form";
import { Button, Skeleton } from "@/components/ui";
import { conflictsReviewer } from "@/server/conflicts-reviewer";
import { firmProfile } from "@/server/firm-profile";
import { firmSetupOrNull } from "@/server/firm-setup";
import { SettingsHeader } from "../settings-ui";

export const metadata: Metadata = { title: "Firm settings" };

export default function FirmSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Firm"
        action={
          <div className="flex flex-wrap gap-2">
            <Suspense fallback={null}>
              <SetupGuideLink />
            </Suspense>
            <Button asChild>
              <Link href="/settings/firm/page">Public page</Link>
            </Button>
          </div>
        }
      >
        Who the firm is, where it practices and how it bills. Owners and admins change it for everyone.
      </SettingsHeader>
      <Suspense fallback={<ProfileSkeleton />}>
        <FirmProfile />
      </Suspense>
      <Suspense fallback={<Skeleton className="mt-4 h-36 w-full rounded-lg" />}>
        <Reviewer />
      </Suspense>
    </>
  );
}

async function FirmProfile() {
  const { profile, canEdit, roleLabel } = await firmProfile();
  return <FirmProfileForm initial={profile} canEdit={canEdit} roleLabel={roleLabel} zones={canEdit ? firmTimeZones() : []} />;
}

async function Reviewer() {
  return (
    <div className="mt-4">
      <ConflictsReviewerCard setting={await conflictsReviewer()} />
    </div>
  );
}

/** The way into the guided setup, for the owners and admins who walk through it. */
async function SetupGuideLink() {
  const setup = await firmSetupOrNull("Settings → Firm");
  if (!setup?.canSetUp) return null;
  return (
    <Button asChild>
      <Link href="/setup">{setup.progress.complete ? "Setup guide" : `Setup guide: ${setup.progress.doneCount} of ${setup.progress.total} done`}</Link>
    </Button>
  );
}

/** The form's three sections while the profile loads. */
function ProfileSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-4">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-64 w-full rounded-lg" />
      <Skeleton className="h-72 w-full rounded-lg" />
      <Skeleton className="h-36 w-full rounded-lg" />
    </div>
  );
}
