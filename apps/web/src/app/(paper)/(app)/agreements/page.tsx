import { isNarrowed, parseAgreementsQuery } from "@spector/core/agreements";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { AgreementsHome, AgreementsHomeError, AgreementsHomeSkeleton } from "@/components/agreements/agreements-home";
import { toSearchParams } from "@/lib/search-params";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmHasAgreementsOn, previewsOn, templatesToStartOn, waitingOnYouOn } from "@/server/agreements/desk";
import { intakeQueue } from "@/server/agreements/onboarding";
import { listAgreementsOn, waitingInOutboxOn } from "@/server/agreements/queries";
import { sweepAgreements } from "@/server/agreements/run";
import { createMatterOptions } from "@/server/crm/matters";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Agreements" };

/** How many recent agreements the desk draws as pages, and how many its table lists. */
const SHOWN = { grid: 40, list: 200 };

/**
 * Agreements, a document desk: a page to start from, what waits on the reader, then their recent agreements. The
 * address holds the search, whose, status, client, matter, sort and layout.
 */
export default function AgreementsPage({ searchParams }: PageProps<"/agreements">) {
  return (
    <Suspense fallback={<AgreementsHomeSkeleton />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: Pick<PageProps<"/agreements">, "searchParams">) {
  const query = parseAgreementsQuery(toSearchParams(await searchParams));
  const narrowed = isNarrowed(query);
  // Started now, so it loads beside the list rather than after it. A failure waits for its await below.
  const queue = narrowed ? Promise.resolve([]) : intakeQueue();
  queue.catch(() => undefined);
  await sweepAgreements();
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      const [list, templates, client, matter, outbox, waiting] = await Promise.all([
        listAgreementsOn(q, v, query, SHOWN[query.layout]),
        templatesToStartOn(q, v),
        query.client
          ? q.query<{ name: string }>("select name from public.clients where workspace_id = $1 and id = $2", [v.firm.id, query.client])
          : Promise.resolve({ rows: [] as { name: string }[] }),
        query.matter
          ? q.query<{ name: string }>(
              "select concat_ws(' · ', number, name) as name from public.matters where workspace_id = $1 and id = $2",
              [v.firm.id, query.matter],
            )
          : Promise.resolve({ rows: [] as { name: string }[] }),
        waitingInOutboxOn(q, v),
        // A search or a filter puts its results first: what waits on them isn't drawn.
        narrowed ? Promise.resolve(null) : waitingOnYouOn(q, v),
      ]);
      const drawn = [...(query.layout === "grid" ? list.agreements : []), ...(waiting?.items ?? [])];
      const [previews, firmHasAny] = await Promise.all([
        previewsOn(q, v, [...new Set(drawn.map((a) => a.id))]),
        list.agreements.length > 0 ? Promise.resolve(true) : firmHasAgreementsOn(q, v),
      ]);
      return {
        agreements: list.agreements,
        counts: list.counts,
        more: list.more,
        waiting,
        previews,
        templates,
        clientName: client.rows[0]?.name ?? null,
        matterName: matter.rows[0]?.name ?? null,
        reader: { id: v.id, email: v.email },
        timeZone: v.firm.timezone,
        now: new Date().toISOString(),
        outbox,
        firmHasAny,
      };
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load Agreements:", error);
    return <AgreementsHomeError />;
  }
  const queued = await queue;
  const intake = queued.length ? { items: queued, options: await createMatterOptions() } : null;
  return <AgreementsHome query={query} {...loaded} intake={intake} describes={aiFeatureOn(process.env, "agreements-draft")} />;
}
