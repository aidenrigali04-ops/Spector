import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandKitForm } from "@/components/settings/brand-kit-form";
import { ConsultationSettings } from "@/components/settings/consultation-settings";
import { IntakeLink, PortalLink } from "@/components/settings/public-link";
import { Skeleton } from "@/components/ui";
import { brandKit } from "@/server/brand-kit";
import { firmMembers } from "@/server/crm/members";
import { intakeSettings } from "@/server/intake";
import { SettingsHeader } from "../settings-ui";

export const metadata: Metadata = { title: "Brand" };

export default function BrandSettingsPage() {
  return (
    <>
      <SettingsHeader title="Brand">
        Your logo, colour and font on everything clients see: the portal, emails and invoices. Owners and admins change
        it, and clients see it once it&apos;s published.
      </SettingsHeader>
      <Suspense fallback={<BrandSkeleton />}>
        <Brand />
      </Suspense>
    </>
  );
}

async function Brand() {
  const view = await brandKit();
  const open = view.isFirm && view.published;
  // Who takes consultations booked from the form (Slice 2): shown with the form's link, once it's published.
  const [consult, members] = open ? await Promise.all([intakeSettings(), firmMembers()]) : [null, []];
  const takers = members.filter((m) => ["owner", "admin", "attorney"].includes(m.role) || m.id === consult?.consultWith);
  return (
    <>
      {view.isFirm && view.published ? (
        <>
          <PortalLink address={view.published.portalAddress} />
          <IntakeLink address={view.published.portalAddress} />
        </>
      ) : null}
      {consult ? <ConsultationSettings view={consult} members={takers.map(({ id, name }) => ({ id, name }))} canEdit={view.canEdit} /> : null}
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
    </>
  );
}

function BrandSkeleton() {
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]" aria-hidden>
      <div className="flex flex-col gap-6">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
      <Skeleton className="h-[420px] w-full" />
    </div>
  );
}
