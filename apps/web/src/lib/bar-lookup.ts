import { US_STATES } from "@spector/core";

/*
 * Where Spector's staff look a bar admission up: each state's own public search. Only pages seen working (December
 * 2026) are here; for any other state the link is a web search for its lookup, naming the state and nothing else.
 */
const LOOKUPS: Record<string, string> = {
  AR: "https://attorneyinfo.aoc.arkansas.gov/info/attorney/attorneysearch.aspx",
  CA: "https://apps.calbar.ca.gov/attorney/LicenseeSearch/QuickSearch",
  DC: "https://my.dcbar.org/memberdirectory",
  DE: "https://rp470541.doelegal.com/vwPublicSearch/Show-VwPublicSearch-Table.aspx",
  FL: "https://www.floridabar.org/directories/find-mbr/",
  GA: "https://www.gabar.org/member-directory",
  ID: "https://isb.idaho.gov/licensing-mcle/attorney-roster-search/",
  IL: "https://www.iardc.org/Lawyer/Search",
  IN: "https://courtapps.in.gov/rollofattorneys/",
  MA: "https://www.massbbo.org/s/",
  MT: "https://www.montanabar.org/cv5/cgi-bin/memberdll.dll/info?wrp=customer-search.htm",
  NC: "https://portal.ncbar.gov/verification/search.aspx",
  ND: "https://www.ndcourts.gov/lawyers",
  NJ: "https://portalattysearch-cloud.njcourts.gov/prweb/PRServletPublicAuth/app/Attorney/",
  NM: "https://www.sbnm.org/For-Public/I-Need-a-Lawyer/Online-Bar-Directory",
  NV: "https://nvbar.org/for-the-public/find-a-lawyer/",
  // Refuses automated checks, so this one was not seen working.
  NY: "https://iapps.courts.state.ny.us/attorneyservices/search",
  OH: "https://www.supremecourt.ohio.gov/AttorneySearch/",
  OK: "https://ams.okbar.org/eweb/startpage.aspx?site=FALWEB",
  OR: "https://www.osbar.org/members/membersearch_start.asp",
  PA: "https://www.padisciplinaryboard.org/for-the-public/find-attorney",
  UT: "https://services.utahbar.org/Licensee-Directory",
  WI: "https://www.wisbar.org/Pages/BasicLawyerSearch.aspx",
};

export function barLookup(state: string): { href: string; official: boolean } {
  const href = LOOKUPS[state];
  if (href) return { href, official: true };
  const name = US_STATES.find((s) => s.code === state)?.name ?? state;
  return { href: `https://duckduckgo.com/?q=${encodeURIComponent(`${name} state bar official attorney license lookup`)}`, official: false };
}
