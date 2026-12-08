import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { HistoryScreen } from "@/components/history/history-list";
import { PageFrame } from "@/components/shell/page-frame";
import { SignedIn, WithMember } from "@/components/shell/signed-in";
import { retentionDays } from "@/lib/check-retention";
import { checkStoreAllowed, navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "History" };

/** The checks kept here: this computer's, or members' in the hosted database. Not found where there are neither. */
export default function HistoryPage() {
  return (
    <>
      <Suspense fallback={null}>
        <History />
      </Suspense>
    </>
  );
}

async function History() {
  await connection();
  const nav = navFeatures(process.env);
  if (!nav.history) notFound();
  const page = (
    <PageFrame title="History" nav={nav}>
      <HistoryScreen checksOn={nav.checksOn} retentionDays={retentionDays(process.env)} />
    </PageFrame>
  );
  // With no local store (a deployment), only members' checks are kept (the hosted database): a visitor signs in.
  return checkStoreAllowed(process.env) ? (
    <WithMember>{page}</WithMember>
  ) : (
    <SignedIn area="History">{page}</SignedIn>
  );
}
