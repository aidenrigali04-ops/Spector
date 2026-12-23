import { ago } from "@spector/core/agreements";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ClaimGuide } from "@/components/profile/claim-guide";
import { ProfileApprovals } from "@/components/profile/profile-approvals";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { Button, Callout, Skeleton } from "@/components/ui";
import { ownProfile, waitingCopies } from "@/server/member-profiles";
import { SettingsHeader } from "../settings-ui";

export const metadata: Metadata = { title: "Your profile" };

export default function YourProfilePage({ searchParams }: PageProps<"/settings/profile">) {
  return (
    <>
      <SettingsHeader title="Your profile">
        What your colleagues see in the team directory. Lawyers can publish a page for clients to find, and law students one for firms.
      </SettingsHeader>
      <ProfileTabs current="profile" />
      <Suspense fallback={null}>
        <WaitingNotice />
      </Suspense>
      <Suspense fallback={null}>
        <Guide searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<EditorSkeleton />}>
        <Editor />
      </Suspense>
      <Suspense fallback={null}>
        <Approvals />
      </Suspense>
    </>
  );
}

async function Guide({ searchParams }: Pick<PageProps<"/settings/profile">, "searchParams">) {
  const [view, query] = await Promise.all([ownProfile(), searchParams]);
  return <ClaimGuide view={view} claiming={query.claim !== undefined} />;
}

async function Editor() {
  return <ProfileEditor view={await ownProfile()} />;
}

/** Owners and admins with copies waiting: a way down to them, since they sit below the editor. */
async function WaitingNotice() {
  const [view, waiting] = await Promise.all([ownProfile(), waitingCopies()]);
  if (!view.administers || waiting.length === 0) return null;
  return (
    <Callout
      className="mb-5"
      title={waiting.length === 1 ? "1 profile is waiting for your approval" : `${waiting.length} profiles are waiting for your approval`}
      action={
        <Button asChild size="sm">
          <a href="#profile-approvals">Review</a>
        </Button>
      }
    >
      Nothing is published until an owner or admin approves it.
    </Callout>
  );
}

/** Owners and admins: the approval rule and the copies waiting on it. Nothing for anyone else. */
async function Approvals() {
  const [view, waiting] = await Promise.all([ownProfile(), waitingCopies()]);
  if (!view.administers) return null;
  const now = new Date();
  return (
    <div id="profile-approvals" className="mt-8 scroll-mt-6 lg:pr-[364px]">
      <ProfileApprovals
        needsApproval={view.needsApproval}
        waiting={waiting.map((w) => ({ ...w, submitted: ago(w.submittedAt, now) }))}
      />
    </div>
  );
}

function EditorSkeleton() {
  return (
    <div aria-busy className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <span className="sr-only">Loading</span>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-72 w-full rounded-lg" />
        <Skeleton className="h-56 w-full rounded-lg" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl max-lg:hidden" />
    </div>
  );
}
