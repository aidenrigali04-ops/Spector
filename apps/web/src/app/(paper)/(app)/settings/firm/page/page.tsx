import type { Metadata } from "next";
import { Suspense } from "react";
import { FirmPageEditor } from "@/components/settings/firm-page-editor";
import { Skeleton } from "@/components/ui";
import { siteUrl } from "@/lib/site-url";
import { ownFirmPage } from "@/server/firm-page";
import { SettingsHeader } from "../../settings-ui";

export const metadata: Metadata = { title: "Firm's public page" };

export default function FirmPageSettings() {
  return (
    <>
      <SettingsHeader title="Public page">One page for the whole firm: how to reach you, and which lawyer does what.</SettingsHeader>
      <Suspense fallback={<Loading />}>
        <Editor />
      </Suspense>
    </>
  );
}

async function Editor() {
  const view = await ownFirmPage();
  return <FirmPageEditor view={view} host={siteUrl().host} />;
}

function Loading() {
  return (
    <div aria-busy className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-[560px] w-full rounded-lg" />
      <Skeleton className="h-72 w-full rounded-lg" />
    </div>
  );
}
