import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { OutboxPage, OutboxPageSkeleton } from "@/components/agreements/outbox-page";
import { listOutboxOn } from "@/server/agreements/queries";
import { sweepAgreements } from "@/server/agreements/run";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Outbox · Agreements" };

/**
 * What the firm still has to send on, with no email service yet: each signing request, reminder, notice and completed
 * copy, with its link to copy or open in a mail app. `?show=all` lists the ones already sent on too.
 */
export default function AgreementsOutboxPage({ searchParams }: PageProps<"/agreements/outbox">) {
  return (
    <Suspense fallback={<OutboxPageSkeleton />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/agreements/outbox">, "searchParams">) {
  const all = (await searchParams).show === "all";
  // Due reminders land here: sweep first.
  await sweepAgreements();
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => ({
      messages: await listOutboxOn(q, v, { waiting_only: !all, limit: 200 }),
      timeZone: v.firm.timezone,
    }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the agreements outbox:", error);
    throw error;
  }
  return <OutboxPage messages={loaded.messages} all={all} timeZone={loaded.timeZone} now={new Date().toISOString()} />;
}
