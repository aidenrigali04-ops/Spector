import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { HistoryScreen } from "@/components/history/history-list";
import { PageFrame } from "@/components/shell/page-frame";
import { WithMember } from "@/components/shell/signed-in";
import { retentionDays } from "@/lib/check-retention";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "History" };

/** The checks this computer keeps. Not found where there is no local store (production, Vercel). */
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
  return (
    <WithMember>
      <PageFrame title="History" nav={nav}>
        <HistoryScreen checksOn={nav.checksOn} retentionDays={retentionDays(process.env)} />
      </PageFrame>
    </WithMember>
  );
}
