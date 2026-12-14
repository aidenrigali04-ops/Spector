import type { Metadata } from "next";
import { firmTimeZones } from "@spector/core";
import { Suspense } from "react";
import { FirmProfileForm } from "@/components/settings/firm-profile-form";
import { Skeleton } from "@/components/ui";
import { firmProfile } from "@/server/firm-profile";
import { SettingsHeader } from "../settings-ui";

export const metadata: Metadata = { title: "Firm settings" };

export default function FirmSettingsPage() {
  return (
    <>
      <SettingsHeader title="Firm">
        Who the firm is, where it practices and how it bills. Owners and admins change it for everyone.
      </SettingsHeader>
      <Suspense fallback={<ProfileSkeleton />}>
        <FirmProfile />
      </Suspense>
    </>
  );
}

async function FirmProfile() {
  const { profile, canEdit, roleLabel } = await firmProfile();
  return <FirmProfileForm initial={profile} canEdit={canEdit} roleLabel={roleLabel} zones={canEdit ? firmTimeZones() : []} />;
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
