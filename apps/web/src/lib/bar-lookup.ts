import { US_STATES } from "@spector/core";

/*
 * Each state's own public record of who may practice law there. Spector's staff check a bar admission against it, a
 * lawyer's page links to it, and /check-a-lawyer opens it for anyone. Every address was found on, or through, the
 * state's own site in December 2026. Sites that turn automated visits away were not seen working by a script: AK, CO,
 * CT, FL, IA, KS, MD, MS, NM, NV, NY, TN, UT, WV. Rhode Island's own site links to its search over plain http.
 */

export interface BarRecord {
  href: string;
  /** Who keeps it, as it reads after "Kept by". */
  by: string;
  /** Kept by the courts or a board of theirs. Otherwise the state bar keeps it. */
  court?: true;
  /** What the address opens: a search unless it says otherwise. "ask": there's no public search, only someone to ask. */
  as?: "list" | "ask";
  /** What to do there, when it isn't a search. It names the state, because it can stand alone. */
  note?: string;
}

export const BAR_RECORDS: Record<string, BarRecord> = {
  AL: { href: "https://members.alabar.org/Member_Portal/Member_Portal/Member-Search.aspx", by: "the Alabama State Bar" },
  AK: { href: "https://member.alaskabar.org/cv5/cgi-bin/utilities.dll/openpage?wrp=membersearch.htm", by: "the Alaska Bar Association" },
  AZ: { href: "https://www.azbar.org/FindALawyer", by: "the State Bar of Arizona" },
  AR: { href: "https://attorneyinfo.aoc.arkansas.gov/info/attorney/attorneysearch.aspx", by: "the Arkansas Judiciary", court: true },
  CA: { href: "https://apps.calbar.ca.gov/attorney/LicenseeSearch/QuickSearch", by: "the State Bar of California" },
  CO: { href: "https://www.coloradolegalregulation.com/attorney-search/", by: "Colorado’s Office of Attorney Regulation Counsel", court: true },
  CT: { href: "https://lookup.jud.ct.gov/AttorneyFirm", by: "the Connecticut Judicial Branch", court: true },
  DE: { href: "https://rp470541.doelegal.com/vwPublicSearch/Show-VwPublicSearch-Table.aspx", by: "the Delaware Supreme Court", court: true },
  DC: { href: "https://my.dcbar.org/memberdirectory", by: "the D.C. Bar" },
  FL: { href: "https://www.floridabar.org/directories/find-mbr/", by: "The Florida Bar" },
  GA: { href: "https://www.gabar.org/member-directory", by: "the State Bar of Georgia" },
  HI: { href: "https://hsba.org/member-directory", by: "the Hawaii State Bar Association" },
  ID: { href: "https://isb.idaho.gov/licensing-mcle/attorney-roster-search/", by: "the Idaho State Bar" },
  IL: { href: "https://www.iardc.org/Lawyer/Search", by: "Illinois’s Attorney Registration & Disciplinary Commission", court: true },
  IN: { href: "https://courtapps.in.gov/rollofattorneys/", by: "the Indiana Judicial Branch", court: true },
  IA: { href: "https://www.iacourtcommissions.org/ords/f?p=106:10", by: "Iowa’s Office of Professional Regulation", court: true },
  KS: { href: "https://directory-kard.kscourts.gov/", by: "the Kansas Supreme Court", court: true },
  KY: { href: "https://kybar.org/For-Public/Find-a-Lawyer", by: "the Kentucky Bar Association" },
  LA: { href: "https://www.ladb.org/Search/", by: "the Louisiana Attorney Disciplinary Board", court: true },
  ME: { href: "https://apps.web.maine.gov/cgi-bin/online/maine_bar/attorney_directory.pl", by: "Maine’s Board of Overseers of the Bar", court: true },
  MD: { href: "https://www.mdcourts.gov/lawyers/attylist", by: "the Maryland Judiciary", court: true },
  MA: { href: "https://www.massbbo.org/s/", by: "the Massachusetts Board of Bar Overseers", court: true },
  MI: { href: "https://dir.michbar.org/", by: "the State Bar of Michigan" },
  MN: { href: "https://lro.mn.gov/", by: "Minnesota’s Lawyer Registration Office", court: true },
  MS: { href: "https://courts.ms.gov/bar/barroll/barroll.php", by: "the Mississippi Supreme Court", court: true },
  MO: { href: "https://mobar.org/site/content/For-the-Public/Lawyer_Directory.aspx", by: "The Missouri Bar" },
  MT: { href: "https://www.montanabar.org/cv5/cgi-bin/memberdll.dll/info?wrp=customer-search.htm", by: "the State Bar of Montana" },
  NE: { href: "https://attorneys.nejudicial.gov/member-search", by: "the Nebraska Judicial Branch", court: true },
  NV: { href: "https://nvbar.org/for-the-public/find-a-lawyer/", by: "the State Bar of Nevada" },
  NH: { href: "https://www.nhbar.org/attorney-verification-good-standing-request", by: "the New Hampshire Bar Association", as: "ask", note: "Only members can search the New Hampshire directory. Fill in the bar’s form and it checks the name for you." },
  NJ: { href: "https://portalattysearch-cloud.njcourts.gov/prweb/PRServletPublicAuth/app/Attorney/", by: "the New Jersey Courts", court: true },
  NM: { href: "https://www.sbnm.org/For-Public/I-Need-a-Lawyer/Online-Bar-Directory", by: "the State Bar of New Mexico" },
  NY: { href: "https://iapps.courts.state.ny.us/attorneyservices/search", by: "the New York State Unified Court System", court: true },
  NC: { href: "https://portal.ncbar.gov/verification/search.aspx", by: "the North Carolina State Bar" },
  ND: { href: "https://www.ndcourts.gov/lawyers", by: "the North Dakota Court System", court: true },
  OH: { href: "https://www.supremecourt.ohio.gov/AttorneySearch/", by: "the Supreme Court of Ohio", court: true },
  OK: { href: "https://ams.okbar.org/eweb/startpage.aspx?site=FALWEB", by: "the Oklahoma Bar Association" },
  OR: { href: "https://www.osbar.org/members/membersearch_start.asp", by: "the Oregon State Bar" },
  PA: { href: "https://www.padisciplinaryboard.org/for-the-public/find-attorney", by: "Pennsylvania’s Disciplinary Board", court: true },
  RI: { href: "http://rijrs.courts.ri.gov/rijrs/attorney.do", by: "the Rhode Island Judiciary", court: true },
  SC: { href: "https://www.sccourts.org/attorneys/", by: "the South Carolina Judicial Branch", court: true },
  SD: { href: "https://www.statebarofsouthdakota.com/", by: "the State Bar of South Dakota", as: "ask", note: "We couldn’t find a South Dakota search that’s open to everyone. The bar can tell you if someone is licensed." },
  TN: { href: "https://www.tbpr.org/for-the-public/online-attorney-directory", by: "Tennessee’s Board of Professional Responsibility", court: true },
  TX: { href: "https://www.texasbar.com/AM/Template.cfm?Section=Find_A_Lawyer&Template=/CustomSource/MemberDirectory/Search_Form_Client_Main.cfm", by: "the State Bar of Texas" },
  UT: { href: "https://services.utahbar.org/Licensee-Directory", by: "the Utah State Bar" },
  VT: { href: "https://www.vtcourts.gov/attorneys/attorney-licensing", by: "the Vermont Judiciary", court: true, as: "list", note: "Opens the Vermont list of every lawyer in good standing. Find the name there." },
  VA: { href: "https://vsb.org/Shared_Content/Directory/va-lawyer-directory.aspx", by: "the Virginia State Bar" },
  WA: { href: "https://www.mywsba.org/PersonifyEbusiness/LegalDirectory.aspx", by: "the Washington State Bar Association" },
  WV: { href: "https://www.mywvbar.org/membership-search-members", by: "the West Virginia State Bar" },
  WI: { href: "https://www.wisbar.org/Pages/BasicLawyerSearch.aspx", by: "the State Bar of Wisconsin" },
  WY: { href: "https://www.wyomingbar.org/directory/", by: "the Wyoming State Bar" },
};

/** Where to look a lawyer up in one state. The territories have no address here yet, so theirs is a web search that names the place and nothing else. */
export function barLookup(state: string): { href: string; official: boolean; as: "search" | "list" | "ask" } {
  const record = BAR_RECORDS[state];
  if (record) return { href: record.href, official: true, as: record.as ?? "search" };
  const name = US_STATES.find((s) => s.code === state)?.name ?? state;
  return { href: `https://duckduckgo.com/?q=${encodeURIComponent(`${name} state bar official attorney license lookup`)}`, official: false, as: "search" };
}
