import type { Metadata } from "next";
import { Suspense } from "react";
import { SearchScreen } from "@/components/messages/search-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { aiFeatureOn } from "@/lib/ai-features";
import { search, SEARCH_TABS } from "@/server/messages/search";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Search Messages" };

/** What a search finds. The search is in the address, so it can be copied, changed and come back to. */
export default function SearchPage({ searchParams }: PageProps<"/messages/search">) {
  return (
    <Suspense fallback={<ViewFrame title="Search" back busy />}>
      <Searched searchParams={searchParams} />
    </Suspense>
  );
}

async function Searched({ searchParams }: Pick<PageProps<"/messages/search">, "searchParams">) {
  const { q, tab: askedTab, sort: askedSort } = await searchParams;
  const text = typeof q === "string" ? q.trim() : "";
  const tab = SEARCH_TABS.find((t) => t === askedTab) ?? "messages";
  const sort = askedSort === "newest" ? "newest" : "relevant";
  const [viewer, result] = await Promise.all([getViewer(), search(text, tab, sort)]);
  const asker = aiFeatureOn(process.env, "messages-search") ? viewer.id : null;
  return <SearchScreen text={text} tab={tab} sort={sort} result={result} timeZone={viewer.firm.timezone} now={new Date().toISOString()} asker={asker} />;
}
