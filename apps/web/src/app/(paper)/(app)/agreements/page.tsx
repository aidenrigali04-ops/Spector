import { parseAgreementsQuery } from "@spector/core/agreements";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { AgreementsHome, AgreementsHomeError, AgreementsHomeSkeleton } from "@/components/agreements/agreements-home";
import { toSearchParams } from "@/lib/search-params";
import { listAgreementsOn, listAgreementTemplatesOn, waitingInOutboxOn, yourTurnCountOn } from "@/server/agreements/queries";
import { sweepAgreements } from "@/server/agreements/run";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Agreements" };

/**
 * Agreements, as PandaDoc's documents list: the status list with counts, search and filters, then every agreement
 * with its recipients and last step. The address holds the status, search, owner, client and sort.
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
  await sweepAgreements();
  let loaded;
  try {
    loaded = await asViewer(async (q, v) => {
      const [list, templates, client, matter, waiting, yourTurn] = await Promise.all([
        listAgreementsOn(q, v, query),
        listAgreementTemplatesOn(q, v),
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
        yourTurnCountOn(q, v),
      ]);
      return { list, templates, clientName: client.rows[0]?.name ?? null, matterName: matter.rows[0]?.name ?? null, viewer: v, waiting, yourTurn };
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load Agreements:", error);
    return <AgreementsHomeError />;
  }
  const { list, templates, clientName, matterName, viewer, waiting, yourTurn } = loaded;
  return (
    <AgreementsHome
      query={query}
      agreements={list.agreements}
      counts={list.counts}
      more={list.more}
      templates={templates}
      clientName={clientName}
      matterName={matterName}
      viewerId={viewer.id}
      timeZone={viewer.firm.timezone}
      waiting={waiting}
      yourTurn={yourTurn}
    />
  );
}
