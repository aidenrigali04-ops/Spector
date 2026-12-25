/*
 * The books the citation checker knows (src/components/site/cites): every US case reporter, what it's called, the
 * ways it's abbreviated, when it was printed, how many volumes it ran to, and which volumes can be opened.
 *
 *   node scripts/build-law-books.mjs --reporters=<reporters.json> [--tally=<tally.json>] [--held=<held.json>]
 *
 * Three open sources:
 *  - reporters.json from Free Law Project's reporters-db (BSD-2; the notice is in books.ts). It's in the verify
 *    service's virtual environment after `uv sync`: reporters_db/data/reporters.json.
 *  - the Caselaw Access Project's list of volumes (Harvard Law School Library, CC0): which volumes its scans hold, and
 *    the year printed on each.
 *  - the citations printed in some seventy of its volumes: each names a volume and a year ("410 U.S. 113 (1973)"),
 *    and thousands of them together say which year each volume came out, for the series lawyers cite most.
 * Without --tally or --held it reads them from static.case.law, a second and a half apart (about 100 MB). Volumes that
 * old don't change, so this only runs again when a series' dates do. Writes books-data.json and series-data.ts.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/components/site/cites");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split(/=(.*)/s).slice(0, 2)));
const CAP = "https://static.case.law";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const get = async (file) => {
  const res = await fetch(`${CAP}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  await wait(1500);
  return res.json();
};

// ------------------------------------------------------------------------------------------------------------------
// What the Caselaw Access Project holds

/** The volumes whose opinions' own citations are counted: enough of each series, in each decade, to date the rest. */
const READ =
  "f3d/925 f2d/200 f2d/450 f2d/700 f2d/821 f2d/900 f3d/60 f3d/174 f3d/420 f3d/516 f3d/780 f-supp/300 f-supp/760 f-supp-2d/250 f-supp-2d/905 f-supp-3d/391 us/350 us/525 br/600 a3d/150 ne3d/120 nw2d/900 p3d/430 se2d/820 so3d/260 sw3d/560 cal-rptr-3d/230 " +
  "p2d/300 p2d/480 p2d/640 sw2d/250 sw2d/450 sw2d/700 so2d/100 so2d/250 a2d/150 a2d/330 nw2d/100 nw2d/250 ne2d/450 se2d/600 f-supp/100 f-supp/200 f2d/60 f2d/120 f/299 f/220 frd/100 frd/250 ad2d/100 ad2d/30 ad/280 cal-app-2d/250 cal-3d/25 cal-app-3d/200 us/400 us/300 us/200 us/572 cal-app-4th/100 cal-app-4th/200 a3d/210 p3d/445 sw3d/578 so3d/274 cal-rptr-3d/251";

async function readTally() {
  if (args.tally) return JSON.parse(await readFile(args.tally, "utf8")).years;
  const years = {};
  const add = (cite, year, n) => {
    const m = /^(\d+) (.+) \d+$/.exec(cite.trim());
    if (m && year) ((years[`${m[2]}|${m[1]}`] ??= {})[year] = (years[`${m[2]}|${m[1]}`][year] ?? 0) + n);
  };
  for (const volume of READ.split(" "))
    for (const c of await get(`${volume}/CasesMetadata.json`)) {
      for (const t of c.cites_to ?? []) if (t.year) add(t.cite, Number(t.year), 1);
      for (const t of c.citations) add(t.cite, Number(c.decision_date.slice(0, 4)), 3);
    }
  return years;
}

/** Per series: the runs of volumes held, and the years on each volume: printed, its first case, its last (0: not said). */
async function readHeld() {
  if (args.held) return JSON.parse(await readFile(args.held, "utf8"));
  const held = {};
  for (const v of await get("VolumesMetadata.json"))
    if (/^\d+$/.test(v.volume_number)) ((held[v.reporter_slug] ??= { ranges: [], years: {} }).years[v.volume_number] = [v.publication_year ?? 0, v.start_year ?? 0, v.end_year ?? 0]);
  for (const h of Object.values(held))
    for (const n of Object.keys(h.years).map(Number).sort((a, b) => a - b)) if (h.ranges.at(-1)?.[1] === n - 1) h.ranges.at(-1)[1] = n;
      else h.ranges.push([n, n]);
  return held;
}

// ------------------------------------------------------------------------------------------------------------------
// Corrections to reporters-db, and what it doesn't say. Each is a fact about the printed series.

/**
 * from, to: the years it was printed (to 0: still coming out). last: its final volume. These are the National Reporter
 * System's own series (its table of years and volumes) and the Supreme Court's.
 */
const KNOWN = {
  "U.S.": { from: 1754, to: 0 },
  "S. Ct.": { from: 1882, to: 0 },
  "L. Ed.": { from: 1754, to: 1956, last: 100 },
  "L. Ed. 2d": { from: 1956, to: 0 },
  "F. Cas.": { from: 1789, to: 1880, last: 30 },
  "F.": { from: 1880, to: 1924, last: 300 },
  "F.2d": { from: 1924, to: 1993, last: 999 },
  "F.3d": { from: 1993, to: 2021, last: 999 },
  "F.4th": { from: 2021, to: 0 },
  "F. Supp.": { from: 1932, to: 1998, last: 999 },
  "F. Supp. 2d": { from: 1997, to: 2014, last: 999 },
  "F. Supp. 3d": { from: 2014, to: 0 },
  "F.R.D.": { from: 1938, to: 0 },
  "B.R.": { from: 1979, to: 0 },
  "F. App'x": { from: 2001, to: 2021, last: 861 },
  "A.": { from: 1885, to: 1938, last: 200 },
  "A.2d": { from: 1938, to: 2010, last: 999 },
  "A.3d": { from: 2010, to: 0 },
  "N.E.": { from: 1885, to: 1936, last: 200 },
  "N.E.2d": { from: 1936, to: 2014, last: 999 },
  "N.E.3d": { from: 2013, to: 0 },
  "N.W.": { from: 1879, to: 1941, last: 300 },
  "N.W.2d": { from: 1941, to: 2024, last: 999 },
  "N.W.3d": { from: 2024, to: 0 },
  "P.": { from: 1883, to: 1931, last: 300 },
  "P.2d": { from: 1931, to: 2000, last: 999 },
  "P.3d": { from: 2000, to: 0 },
  "S.E.": { from: 1887, to: 1939, last: 200 },
  "S.E.2d": { from: 1938, to: 0 },
  "So.": { from: 1887, to: 1941, last: 200 },
  "So. 2d": { from: 1940, to: 2009, last: 999 },
  "So. 3d": { from: 2009, to: 0 },
  "S.W.": { from: 1886, to: 1928, last: 300 },
  "S.W.2d": { from: 1928, to: 1999, last: 999 },
  "S.W.3d": { from: 1999, to: 0 },
  "N.Y.S.": { from: 1888, to: 1938, last: 300 },
  "N.Y.S.2d": { from: 1938, to: 2015, last: 999 },
  "N.Y.S.3d": { from: 2014, to: 0 },
  "Cal. Rptr.": { from: 1959, to: 1991, last: 286 },
  "Cal. Rptr. 2d": { from: 1991, to: 2003, last: 135 },
  "Cal. Rptr. 3d": { from: 2003, to: 0 },
};

/** The series the wall turns through with a year on each book, and the ones the pile of a year is made of. */
const DATED = ["U.S.", "S. Ct.", "L. Ed. 2d", "F.", "F.2d", "F.3d", "F. Supp.", "F. Supp. 2d", "F. Supp. 3d", "F.R.D.", "B.R.", "A.2d", "A.3d", "N.E.2d", "N.E.3d", "N.W.2d", "P.2d", "P.3d", "S.E.2d", "So. 2d", "So. 3d", "S.W.2d", "S.W.3d", "N.Y.S.2d", "Cal. Rptr.", "Cal. Rptr. 2d", "Cal. Rptr. 3d"];

/** Two reporters with one abbreviation: the scans are of this one. */
const SCANNED = { "us-ct-cl": /United States/, dall: /Supreme Court/, day: /Day's Connecticut/, hill: /New York/, la: /^Louisiana Reports/, nd: /^North Dakota Reports/, nh: /^New Hampshire Reports/, nm: /^New Mexico Reports/, ohio: /^Ohio Reports/, pa: /^Pennsylvania State/, "pa-super": /Reports$/, rob: /^Louisiana/, sd: /^South Dakota Reports/, vt: /^Vermont Reports/, walker: /^Mississippi/, wash: /^Washington Reports/, wilson: /Indiana/, "ind-l-rep": /^Indiana/ };

/** Which of the two Harvard's copy is: everything in the volume, or only the cases a state calls official there. */
const PARTIAL = new Set(["s-ct", "l-ed-2d", "nys", "cal-rptr-3d"]);

const slugsOf = (abbr) => {
  const base = abbr.toLowerCase().replace(/[.'’()&]/g, "").trim().split(/\s+/).join("-");
  const all = [base, base.replace(/-(\d+(?:d|th))$/, "$1"), base.replace(/([a-z])(\d+(?:d|th))$/, "$1-$2")];
  return all.map((s) => ({ "ct-cl": "us-ct-cl", "mass-app-div": "mass-app-div-annual" })[s] ?? s);
};

/** Two spellings are one when they differ only in spaces, periods and brackets: "F. Supp.2d" and "F.Supp. 2d". */
const squeeze = (s) => s.toLowerCase().replace(/[\s.'’(),]/g, "");

const KIND = { federal: "federal", scotus_early: "federal", state_regional: "region", state: "state" };
const FEDERAL = new Set(["F.R.D.", "B.R."]);
const CIRCUIT = new Set(["F.3d", "F.4th", "F. App'x"]);
const TRIAL = new Set(["F. Supp.", "F. Supp. 2d", "F. Supp. 3d"]);

// ------------------------------------------------------------------------------------------------------------------
// Which year a volume came out

/** The years of a series' volumes, never going backwards, that disagree least with the citations counted. */
function fitYears(series, tally, last) {
  const { from, to } = KNOWN[series];
  const end = to || 2020;
  const seen = [];
  for (const [key, counts] of Object.entries(tally)) {
    const [abbr, volume] = key.split("|");
    if (abbr === series && Number(volume) >= 1 && Number(volume) <= last) seen.push([Number(volume), Object.entries(counts).map(([y, n]) => [Number(y), Math.min(n, 40)])]);
  }
  seen.sort((a, b) => a[0] - b[0]);
  const span = end - from + 1;
  // Cheapest path through (volume, year) that never steps back a year. One wrong year in a citation costs at most 4.
  let cost = new Array(span).fill(0);
  const back = [];
  for (const [, counts] of seen) {
    const next = new Array(span);
    const step = new Array(span);
    let best = 0;
    for (let y = 0; y < span; y++) {
      if (cost[y] < cost[best]) best = y;
      step[y] = best;
      next[y] = cost[best] + counts.reduce((sum, [year, n]) => sum + n * Math.min(4, Math.abs(year - from - y)), 0);
    }
    back.push(step);
    cost = next;
  }
  let y = cost.indexOf(Math.min(...cost));
  const at = [];
  for (let i = seen.length - 1; i >= 0; i--) {
    at.unshift([seen[i][0], from + y]);
    y = back[i][y];
  }
  // Volumes nobody cited lie between their neighbours; the first came out in the first year.
  const points = [[0, from], ...at];
  if (to) points.push([last, to]);
  const years = [];
  let j = 0;
  for (let v = 1; v <= Math.min(last, points.at(-1)[0]); v++) {
    while (points[j + 1] && points[j + 1][0] <= v) j++;
    const [v0, y0] = points[j];
    const [v1, y1] = points[j + 1] ?? points[j];
    years.push(v1 === v0 ? y0 : Math.floor(y0 + ((y1 - y0) * (v - v0)) / (v1 - v0) + 0.001));
  }
  return years;
}

/** The last volume of each year, from the first year on. */
const lastOfEach = (years, from) => {
  const out = [];
  for (let y = from; y <= years.at(-1); y++) out.push(years.findLastIndex((x) => x <= y) + 1);
  return out;
};

/**
 * The same, moved by up to 30 volumes a year where that fits better with three things together: the citations counted,
 * the year printed on each volume (its cases are from that year or the one before), and an even pace, since a series
 * grows by about as many volumes one year as the next. Where many citations agree, they decide.
 */
function evenOut(series, first, tally, printed) {
  const { from } = KNOWN[series];
  const [reach, years, last] = [30, first.length, first.at(-1)];
  if (years < 5) return first;
  // sums[y][v]: what it costs if volumes 1 to v are all year y's.
  const sums = Array.from({ length: years }, () => new Float64Array(last + 1));
  for (let v = 1; v <= last; v++) {
    const counts = Object.entries(tally[`${series}|${v}`] ?? {}).map(([year, n]) => [Number(year), Math.min(n, 40)]);
    const [print, start, end] = printed[v] ?? [0, 0, 0];
    for (let y = 0; y < years; y++) {
      const year = from + y;
      let cost = counts.reduce((sum, [at, n]) => sum + n * Math.min(4, Math.abs(at - year)), 0);
      if (start && end) cost += 4 * Math.min(4, Math.max(0, start - year, year - end));
      else if (print) cost += 2 * Math.min(4, Math.max(0, print - 1 - year, year - print));
      sums[y][v] = sums[y][v - 1] + cost;
    }
  }
  const uneven = 0.5 / Math.max(3, last / years);
  // Cheapest run of year-ends, two years at a time, so the change of pace can be weighed.
  const ends = (y) => (y === years - 1 ? [last] : Array.from({ length: 2 * reach + 1 }, (_, i) => first[y] - reach + i).filter((v) => v >= 0 && v <= last));
  const spent = (y, before, end) => sums[y][end] - sums[y][before];
  let best = new Map(ends(0).flatMap((a) => ends(1).filter((b) => b >= a).map((b) => [`${a} ${b}`, { cost: spent(0, 0, a) + spent(1, a, b), path: [a, b] }])));
  for (let y = 2; y < years; y++) {
    const next = new Map();
    for (const { cost, path } of best.values()) {
      const [a, b] = path.slice(-2);
      for (const c of ends(y)) {
        if (c < b) continue;
        // The first and last years are part years, so their pace says nothing.
        const jump = y === 2 || y === years - 1 ? 0 : c - b - (b - a);
        const total = cost + spent(y, b, c) + uneven * jump * jump;
        const key = b * 10000 + c;
        if (!(next.get(key)?.cost <= total)) next.set(key, { cost: total, from: path, c });
      }
    }
    best = new Map([...next].map(([key, x]) => [key, { cost: x.cost, path: [...x.from, x.c] }]));
  }
  return [...best.values()].reduce((a, b) => (b.cost < a.cost ? b : a)).path;
}

// ------------------------------------------------------------------------------------------------------------------

const db = JSON.parse(await readFile(args.reporters, "utf8"));
const held = await readHeld();
const tally = await readTally();

const books = [];
const doubled = Object.keys(KNOWN).filter((abbr) => Object.values(db).flat().filter((r) => r.editions[abbr]).length !== 1);
if (doubled.length) throw new Error(`Not one book each: ${doubled.join(", ")}`);
for (const group of Object.values(db))
  for (const r of group) {
    if (r.cite_type === "neutral" || r.cite_type.startsWith("specialty_")) continue;
    for (const [abbr, dates] of Object.entries(r.editions)) {
      const slug = slugsOf(abbr).find((s) => held[s] && (!SCANNED[s] || SCANNED[s].test(r.name))) ?? "";
      const known = KNOWN[abbr] ?? null;
      const ended = dates.end ? Number(String(dates.end).slice(0, 4)) : 0;
      const ranges = slug ? held[slug].ranges : [];
      const to = known ? known.to : ended;
      books.push({
        abbr,
        name: r.name.replace(/\s+/g, " ").trim(),
        kind: CIRCUIT.has(abbr) ? "circuit" : TRIAL.has(abbr) ? "district" : FEDERAL.has(abbr) ? "federal" : (KIND[r.cite_type] ?? "special"),
        from: known ? known.from : Number(String(dates.start).slice(0, 4)),
        to,
        // The final volume: known, or the end of an unbroken run of scans of a series that had ended by then.
        last: known?.last ?? (to && to <= 2017 && ranges.length === 1 && ranges[0][0] === 1 ? ranges[0][1] : 0),
        slug,
        whole: Boolean(slug) && r.cite_type !== "state_regional" && !PARTIAL.has(slug),
        held: ranges,
        also: Object.entries(r.variations).filter(([, to]) => to === abbr).map(([v]) => v),
      });
    }
  }
// The same abbreviation twice: the one whose books can be opened, then the one that ran longest, is read first.
books.sort((a, b) => a.abbr.localeCompare(b.abbr) || Number(Boolean(b.slug)) - Number(Boolean(a.slug)) || (b.to || 2030) - b.from - ((a.to || 2030) - a.from));

const taken = new Map();
for (const b of books) if (!taken.has(squeeze(b.abbr))) taken.set(squeeze(b.abbr), b);
const rows = books.map((b) => {
  const also = [];
  for (const v of b.also) {
    const key = squeeze(v);
    if (key.length > 1 && !taken.has(key)) {
      taken.set(key, b);
      also.push(v);
    }
  }
  return [b.abbr, b.name, b.kind, b.from, b.to, b.last, b.slug, b.whole ? 1 : 0, b.held.map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`)).join(","), also.join("|")];
});
await writeFile(path.join(OUT, "books-data.json"), `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);

const series = [];
for (const abbr of DATED) {
  const b = books.find((x) => x.abbr === abbr && KNOWN[abbr] && x.from === KNOWN[abbr].from);
  const seenTo = b.held.at(-1)?.[1] ?? 0;
  const last = b.last || { "S. Ct.": 139, "L. Ed. 2d": 185, "F.R.D.": 330 }[abbr] || seenTo;
  const ends = evenOut(abbr, lastOfEach(fitYears(abbr, tally, last), b.from), tally, held[b.slug]?.years ?? {});
  // How fast a series still coming out has been growing: its last six whole years, or as many as it has.
  const span = Math.min(6, ends.length - 2);
  const pace = b.to ? 0 : (ends.at(-2) - ends.at(-2 - span)) / span;
  series.push({ abbr, from: b.from, ends, pace: Math.round(pace * 10) / 10 });
}
// Newer than the scans. It began in June 2021 and had reached volume 170 by the spring of 2026 (170 F.4th 134 and
// 170 F.4th 292, both 2026), about 35 a year.
series.splice(6, 0, { abbr: "F.4th", from: 2021, ends: [20, 55, 90, 125, 160], pace: 35 });
const body = series.map((s) => `  ${JSON.stringify(s.abbr)}: { from: ${s.from}, pace: ${s.pace}, ends: [${s.ends.join(",")}] },`).join("\n");
await writeFile(
  path.join(OUT, "series-data.ts"),
  `/* Written by scripts/build-law-books.mjs; don't edit. The last volume each year ended on, from the series' first year. */\n// prettier-ignore\nexport const SERIES: Readonly<Record<string, { from: number; pace: number; ends: readonly number[] }>> = {\n${body}\n};\n`,
);
console.log(`${rows.length} books, ${rows.filter((r) => r[6]).length} of them can be opened; ${series.length} dated`);
for (const s of series) console.log(s.abbr.padEnd(14), s.from, s.from + s.ends.length - 1, "last", s.ends.at(-1), "pace", s.pace);
