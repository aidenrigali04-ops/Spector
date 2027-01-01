/*
 * Which CourtListener courts decide a state's law: its highest and appellate courts, then the federal circuit and
 * district courts that sit there. Ids are CourtListener's own, read from its courts list (in use, kinds S, SA and FD)
 * on 2026-12-27. Trial courts are left out: a research search wants authority that binds first.
 */
const SCOTUS = "scotus";

/** State name, lower case, to its courts: `[state courts, federal courts]`, ids separated by a space. */
const STATE_COURTS: Readonly<Record<string, readonly [string, string]>> = {
  "alabama": ["ala alacivapp alacrimapp alactapp", "ca11 almd alnd alsd"],
  "alaska": ["alaska alaskactapp", "ca9 akd"],
  "arizona": ["ariz arizctapp", "ca9 azd"],
  "arkansas": ["ark arkctapp", "ca8 ared arwd"],
  "california": ["cal calappdeptsuper calctapp calctapp1d calctapp2d calctapp3d calctapp4d calctapp4d1 calctapp4d2 calctapp4d3 calctapp5d calctapp6d", "ca9 cacd caed californiad cand casd"],
  "colorado": ["colo coloctapp", "ca10 cod"],
  "connecticut": ["conn connappct connsuperct", "ca2 ctd"],
  "delaware": ["del delch delorphct delsuperct", "ca3 ded"],
  "district of columbia": ["dc", "cadc dcd"],
  "florida": ["fla fladistctapp", "ca11 flmd flnd flsd"],
  "georgia": ["ga gactapp", "ca11 gamd gand gasd"],
  "hawaii": ["haw hawapp", "ca9 hid"],
  "idaho": ["idaho idahoctapp", "ca9 idd"],
  "illinois": ["ill illappct", "ca7 ilcd illinoisd illinoised ilnd ilsd"],
  "indiana": ["ind indctapp", "ca7 indianad innd insd"],
  "iowa": ["iowa iowactapp", "ca8 iand iasd"],
  "kansas": ["kan kanctapp", "ca10 ksd"],
  "kentucky": ["ky kyctapp kyctapphigh", "ca6 kyed kywd"],
  "louisiana": ["la lactapp", "ca5 laed lamd lawd"],
  "maine": ["me", "ca1 med"],
  "maryland": ["md mdch mdctspecapp", "ca4 mdd"],
  "massachusetts": ["mass massappct massdistct masssuperct", "ca1 mad"],
  "michigan": ["mich michctapp", "ca6 mied miwd"],
  "minnesota": ["minn minnctapp", "ca8 mnd"],
  "mississippi": ["miss missctapp", "ca5 msnd mssd"],
  "missouri": ["mo moctapp", "ca8 moed mowd"],
  "montana": ["mont", "ca9 mtd"],
  "nebraska": ["neb nebctapp", "ca8 ned"],
  "nevada": ["nev nevapp", "ca9 nvd"],
  "new hampshire": ["nh", "ca1 nhd"],
  "new jersey": ["nj njch njsuperctappdiv", "ca3 njd"],
  "new mexico": ["nm nmctapp", "ca10 nmd"],
  "new york": ["ny nyappdiv nyappterm", "ca2 nyed nynd nysd nywd"],
  "north carolina": ["nc ncctapp ncsuperct", "ca4 nced ncmd ncwd"],
  "north dakota": ["nd ndctapp", "ca8 ndd"],
  "ohio": ["ohio ohioctapp", "ca6 ohiod ohnd ohsd"],
  "oklahoma": ["okla oklacivapp oklacrimapp", "ca10 oked oknd okwd"],
  "oregon": ["or orctapp", "ca9 ord"],
  "pennsylvania": ["pa pacommwct pasuperct", "ca3 paed pamd pawd pennsylvaniad"],
  "rhode island": ["ri risuperct", "ca1 rid"],
  "south carolina": ["sc scctapp", "ca4 scd southcarolinaed southcarolinawd"],
  "south dakota": ["sd", "ca8 sdd"],
  "tennessee": ["tenn tenncrimapp tennctapp tennsuperct", "ca6 tennessed tned tnmd tnwd"],
  "texas": ["tex texapp texcrimapp texjpml", "ca5 txed txnd txsd txwd"],
  "utah": ["utah utahctapp", "ca10 utd"],
  "vermont": ["vt vtsuperct", "ca2 vtd"],
  "virginia": ["va vactapp", "ca4 vaed vawd"],
  "washington": ["wash washctapp", "ca9 waed wawd"],
  "west virginia": ["wva wvactapp", "ca4 wvnd wvsd"],
  "wisconsin": ["wis wisctapp", "ca7 wied wiwd"],
  "wyoming": ["wyo", "ca10 wyd"],
};

/** A state's second court of last resort: Texas and Oklahoma end criminal appeals apart. (Kentucky's old Court of Appeals, its highest until 1976, now answers to its Supreme Court.) */
const ALSO_HIGHEST: ReadonlySet<string> = new Set(["texcrimapp", "oklacrimapp"]);
/** Trial courts in the list: the state's appellate courts sit above them, as its highest does. */
const TRIAL: ReadonlySet<string> = new Set(["calappdeptsuper", "connsuperct", "massdistct", "masssuperct", "mdch", "ncsuperct", "njch", "nyappterm"]);

/**
 * Court id to the courts that can overrule it, the Supreme Court last. A court can also overrule itself; that is
 * not listed. A district court answers to its circuit, a state appellate court to the state's highest, a state
 * trial court to both. A court not listed here (a bankruptcy or specialty court) answers to the Supreme Court.
 */
export const COURTS_ABOVE: Readonly<Record<string, readonly string[]>> = (() => {
  const above: Record<string, string[]> = {};
  for (const [state, federal] of Object.values(STATE_COURTS)) {
    const courts = state.split(" ");
    const highest = courts.filter((c, i) => i === 0 || ALSO_HIGHEST.has(c));
    const appellate = courts.filter((c) => !highest.includes(c) && !TRIAL.has(c));
    for (const c of highest) above[c] = [SCOTUS];
    for (const c of appellate) above[c] = [...highest, SCOTUS];
    for (const c of courts) if (TRIAL.has(c)) above[c] = [...appellate, ...highest, SCOTUS];
    const [circuit, ...districts] = federal.split(" ");
    above[circuit!] = [SCOTUS];
    for (const d of districts) above[d] = [circuit!, SCOTUS];
  }
  return above;
})();

/** "State of New York", "new york law", "N.Y." are not read here: the name is the state's full name, any case. */
export function courtsForState(state: string | null | undefined): string[] | null {
  const hit = STATE_COURTS[keyOf(state)];
  return hit ? [...hit[0].split(" "), ...hit[1].split(" "), SCOTUS] : null;
}

/** The state a CourtListener state court sits in ("ohioctapp" is "ohio"). Null for a federal court, or one not listed. */
export function stateOfCourt(courtId: string): string | null {
  return Object.keys(STATE_COURTS).find((state) => STATE_COURTS[state]![0].split(" ").includes(courtId)) ?? null;
}

const keyOf = (state: string | null | undefined) => (state ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** The state's name as it is written ("New York", "District of Columbia"), or null when it isn't one. */
export function stateNameOf(state: string | null | undefined): string | null {
  const key = keyOf(state);
  return key in STATE_COURTS ? key.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(" Of ", " of ") : null;
}
