import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { upFor } from "@/components/profile/copy-record";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { Section } from "@/components/settings/settings-form";
import { Button, Skeleton } from "@/components/ui";
import { ownCopies } from "@/server/member-profiles";
import { SettingsHeader } from "../../settings-ui";

export const metadata: Metadata = { title: "Versions you've published" };

/** Every version of the person's page that was ever up (S7). Many states ask lawyers to keep them, with the dates. */
export default function CopiesPage() {
  return (
    <>
      <SettingsHeader title="Your profile">What your colleagues see in the team directory. Lawyers can publish a page for clients to find, and law students one for firms.</SettingsHeader>
      <ProfileTabs current="profile" />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
        <Copies />
      </Suspense>
    </>
  );
}

async function Copies() {
  const { copies, keep, timezone } = await ownCopies();
  return (
    <div className="flex max-w-[720px] flex-col gap-4">
      <Link href="/settings/profile#profile-publish" className="self-start text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
        Back to your profile
      </Link>
      <Section
        title="Versions you've published"
        description={`${keep ? `${keep.name}’s ${keep.rule} asks lawyers to keep a copy for ${keep.years} years after it comes down. ` : ""}Every version stays here while you have an account. Open one to print it or save it as a PDF.`}
      >
        {copies.length === 0 ? (
          <p className="text-sm text-muted">You haven&apos;t published your page yet.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {copies.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{upFor(c, timezone)}</p>
                  <p className="text-xs text-muted">{[c.until ? null : "Live now", c.visibility === "link" ? "Only by its link" : "Public"].filter(Boolean).join(", ")}</p>
                </div>
                <Button asChild variant="secondary" size="sm">
                  <Link href={`/settings/profile/copies/${c.id}`}>
                    Open<span className="sr-only"> the version from {upFor(c, timezone)}</span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
