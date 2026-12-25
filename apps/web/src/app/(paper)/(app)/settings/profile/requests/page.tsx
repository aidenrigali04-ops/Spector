import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { ReceivedRequest, SentRequest } from "@/components/profile/requests";
import { ownRequests } from "@/server/directory";
import { SettingsHeader, TableSkeleton } from "../../settings-ui";

export const metadata: Metadata = { title: "Requests" };

/** What a person's published page brought in (S4): consultations for a lawyer, interviews for a student, and the invitations they sent. */
export default function RequestsPage() {
  return (
    <>
      <SettingsHeader title="Your profile">People who got in touch through your page, and the students you&apos;ve invited to interview.</SettingsHeader>
      <ProfileTabs current="requests" />
      <Suspense fallback={<TableSkeleton rows={3} />}>
        <Requests />
      </Suspense>
    </>
  );
}

async function Requests() {
  const { received, sent } = await ownRequests();
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <section aria-labelledby="received-title">
        <h2 id="received-title" className="mb-3 text-sm font-medium text-ink">
          Received
        </h2>
        {received.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {received.map((r) => (
              <ReceivedRequest key={r.id} request={r} />
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-line bg-card px-4 py-6 text-sm text-muted">Nothing yet. Requests from your published page show up here.</p>
        )}
      </section>
      <section aria-labelledby="sent-title">
        <h2 id="sent-title" className="mb-3 text-sm font-medium text-ink">
          Interviews you asked for
        </h2>
        {sent.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {sent.map((r) => (
              <SentRequest key={r.id} request={r} />
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-line bg-card px-4 py-6 text-sm text-muted">
            None yet.{" "}
            <Link href="/interns" className="text-cta-ink underline-offset-4 hover:underline">
              Find an intern
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}
