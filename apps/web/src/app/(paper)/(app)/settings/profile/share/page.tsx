import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { ShareView } from "@/components/profile/share/share-view";
import { Button, Skeleton } from "@/components/ui";
import { ownProfile } from "@/server/member-profiles";
import { ownShare } from "@/server/share";
import { SettingsHeader } from "../../settings-ui";

export const metadata: Metadata = { title: "Share your page" };

/** Ways to send people to a published page (S25): its link, a business card, an email signature and a badge, and how often it's opened. */
export default function SharePage() {
  return (
    <>
      <SettingsHeader title="Your profile">Ways to send people to your page, and how often they open it.</SettingsHeader>
      <ProfileTabs current="share" />
      <Suspense fallback={<ShareSkeleton />}>
        <Share />
      </Suspense>
    </>
  );
}

async function Share() {
  const share = await ownShare();
  if (share) return <ShareView share={share} />;
  const waiting = (await ownProfile()).latest?.status === "pending";
  return (
    <div className="flex flex-col items-start gap-4 rounded-md border border-line bg-card px-5 py-6">
      <p className="max-w-[56ch] text-sm text-ink-2">
        {waiting
          ? "Your page is waiting for your firm to approve it. Once it’s live, its link, a business card and an email signature will be here."
          : "Publish your page first. Then its link, a business card and an email signature will be here, ready to use."}
      </p>
      {waiting ? null : (
        <Button asChild variant="primary">
          <Link href="/settings/profile">Go to my profile</Link>
        </Button>
      )}
    </div>
  );
}

function ShareSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-5">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-64 w-full rounded-md" />
      <Skeleton className="h-[560px] w-full rounded-md" />
    </div>
  );
}
