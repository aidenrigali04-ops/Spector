import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { findArea, findState } from "@/components/site/find/areas";
import { FindStatePage } from "@/components/site/find/find";
import { findMetadata } from "@/components/site/find/meta";
import { NO_PAGE } from "@/components/site/site-pages";
import { listedStates } from "@/server/directory";

type Props = PageProps<"/find-a-lawyer/[area]/[state]">;

async function placeAt(params: Props["params"]) {
  const { area, state } = await params;
  const found = { area: findArea(area), state: findState(state) };
  return found.area && found.state ? { area: found.area, state: found.state } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const at = await placeAt(params);
  if (!at) return NO_PAGE;
  return findMetadata(at.area, at.state, (await listedStates(at.area.id)).includes(at.state.code));
}

/** One kind of lawyer in one state (S17). It works for every state, and search engines are shown the ones with someone listed. */
export default function Page({ params }: Props) {
  return (
    <>
      <Suspense fallback={<div className="min-h-dvh bg-[#0a52ec]" />}>
        <KeepsEarly>
          <Place params={params} />
        </KeepsEarly>
      </Suspense>
      <Suspense>
        <Today />
      </Suspense>
    </>
  );
}

/** What search engines are told depends on who's listed today, so the page is marked as having a part that waits too. */
async function Today() {
  await connection();
  return null;
}

async function Place({ params }: Pick<Props, "params">) {
  const at = await placeAt(params);
  if (!at) notFound();
  return <FindStatePage area={at.area} state={at.state} />;
}
