import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { SITE_LINKS } from "../links";
import { breadcrumbs, faqPage, jsonLd } from "../site-pages";
import { aLawyer, findPath, practiceName, type FindArea, type FindState } from "./areas";

/* What search engines and a shared link show for the find pages. Everything here is said on the page itself. */

const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** With a state, `listed` says whether anyone is there: an empty page stays out of search results. */
export function findMetadata(area: FindArea, state?: FindState, listed = true): Metadata {
  const path = findPath(area, state);
  const name = state ? `${capital(area.word)} lawyers in ${state.name}` : `Find ${aLawyer(area)}: what to bring and ask`;
  const title = name.length <= 50 ? `${name} | Spector` : name;
  const description = state
    ? `${capital(area.word)} lawyers admitted in ${state.name}, each checked against the state’s own record before they’re listed. What to bring, what it costs and what to ask.`
    : `${area.lead} What to bring, how long you have, what it costs, and lawyers whose bar admission we’ve checked.`;
  const index = listed && searchEnginesAllowed();
  const image = { url: `/site/og/find-${area.slug}.jpg`, width: 1200, height: 630, alt: `Spector: find ${aLawyer(area)}` };
  return {
    metadataBase: siteUrl(),
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    robots: { index, follow: searchEnginesAllowed() },
    openGraph: { type: "website", siteName: "Spector", title, description, url: path, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

/** The page's structured data: where it sits and the questions it answers, in its own words. */
export function findData(area: FindArea, state?: FindState): string {
  const who = aLawyer(area);
  const { big, said, body, blocks, asks } = area.clock;
  const steps: [string, string][] = [["Find a lawyer", SITE_LINKS.directory], [practiceName(area), findPath(area)]];
  const url = new URL(findPath(area, state), siteUrl()).toString();
  if (state) return jsonLd([{ "@type": "CollectionPage", name: `${capital(area.word)} lawyers in ${state.name}`, url }, breadcrumbs(...steps, [state.name, findPath(area, state)])]);
  return jsonLd([
    { "@type": "WebPage", name: `Find ${who}`, description: area.lead, url },
    breadcrumbs(...steps),
    faqPage([
      { q: `Do I need ${who}?`, a: area.need.map(([when, then]) => `${when}: ${then}`).join(" ") },
      { q: `What should I bring to a first meeting with ${who}?`, a: area.papers.map((p) => `${p.name}. ${p.why}`).join(" ") },
      { q: asks ?? "How long do I have?", a: blocks ? body : `${said ? `“${big}”` : big} ${body}` },
      { q: `How much does ${who} cost?`, a: area.cost },
      { q: `What should I ask ${who}?`, a: area.ask.join(" ") },
    ]),
  ]);
}
