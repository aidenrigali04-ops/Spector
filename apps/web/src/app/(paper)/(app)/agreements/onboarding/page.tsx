import type { Metadata } from "next";
import { Suspense } from "react";
import { OnboardingSettingsPage, OnboardingSettingsSkeleton } from "@/components/agreements/onboarding-settings";
import { onboardingSettingsOn } from "@/server/agreements/onboarding";
import { createMatterOptions } from "@/server/crm/matters";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "After signing · Agreements" };

/** What happens after an engagement is signed: the intake owner, what counts as an engagement, and the checklists. */
export default function AgreementOnboardingPage() {
  return (
    <Suspense fallback={<OnboardingSettingsSkeleton />}>
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  const [settings, { practices }] = await Promise.all([asViewer((q, v) => onboardingSettingsOn(q, v)), createMatterOptions()]);
  return <OnboardingSettingsPage settings={settings} practices={practices} />;
}
