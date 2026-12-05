// Records the CourtListener fixtures in test/fixtures/courtlistener/. Run with Node 24+ from the repo root,
// after `vercel env pull .env.local --environment=development --yes`:
//   node packages/sources/scripts/record-courtlistener.ts [--only=<fixture file name>]
// Reads COURTLISTENER_API_TOKEN from .env.local and never prints or stores it: only response bodies are
// written. Requests are paced 13 seconds apart to stay under CourtListener's default throttle (5 a minute,
// 50 an hour), so a full run is 7 requests and takes about 90 seconds.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const fixturesDir = fileURLToPath(new URL("../test/fixtures/courtlistener/", import.meta.url));
process.loadEnvFile(`${repoRoot}.env.local`);
const token = process.env.COURTLISTENER_API_TOKEN;
if (!token) {
  console.error("COURTLISTENER_API_TOKEN is not set in .env.local");
  process.exit(1);
}

const API = "https://www.courtlistener.com/api/rest/v4";
const BROWN_CLUSTER = 105221;
const BROWN_DOCKET = 84657;
const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);

interface Recording {
  file: string;
  request: () => Promise<Response>;
  /** Keeps the committed fixture small; the shape of every kept entry is untouched. */
  trim?: (body: unknown) => unknown;
}

const headers = { Authorization: `Token ${token}` };
const get = (url: string) => () => fetch(url, { headers });

const recordings: Recording[] = [
  {
    // A short brief: Brown (found), a made-up 925 F.3d 1339 (not found), and a reporter CourtListener does
    // not know. Free text silently drops an unreadable reporter, so the 400 comes from the structured form.
    file: "lookup-brief.json",
    request: async () =>
      fetch(`${API}/citation-lookup/`, {
        method: "POST",
        headers,
        body: new URLSearchParams({
          text: await readFile(`${fixturesDir}lookup-brief.txt`, "utf8"),
        }),
      }),
  },
  {
    file: "lookup-unknown-reporter.json",
    request: () =>
      fetch(`${API}/citation-lookup/`, {
        method: "POST",
        headers,
        body: new URLSearchParams({ volume: "12", reporter: "Zzyx.", page: "345" }),
      }),
  },
  {
    file: "search-brown.json",
    request: get(
      `${API}/search/?` +
        new URLSearchParams({
          type: "o",
          q: 'caseName:"Brown v. Board of Education" AND court_id:scotus AND dateFiled:[1954-01-01 TO 1954-12-31]',
        }),
    ),
  },
  {
    file: "cluster-105221.json",
    request: get(`${API}/clusters/${BROWN_CLUSTER}/?fields=id,sub_opinions,docket_id,docket`),
  },
  {
    file: "docket-84657.json",
    request: get(`${API}/dockets/${BROWN_DOCKET}/?fields=id,court_id,court`),
  },
  {
    file: "opinions-105221.json",
    request: get(
      `${API}/opinions/?cluster=${BROWN_CLUSTER}` +
        "&fields=id,cluster_id,type,html_with_citations,plain_text,html,absolute_url",
    ),
  },
  {
    file: "treatment-brown.json",
    request: get(
      `${API}/search/?` +
        new URLSearchParams({
          type: "o",
          q: 'cites:(105221) AND (overruled OR abrogated OR "no longer good law" OR disapproved OR superseded)',
          highlight: "on",
          order_by: "score desc",
        }),
    ),
    trim: (body) => {
      const page = body as { results: unknown[]; next: string | null };
      return { ...page, results: page.results.slice(0, 5), next: null };
    },
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
await mkdir(fixturesDir, { recursive: true });
let first = true;
for (const rec of recordings) {
  if (only && rec.file !== only) continue;
  if (!first) await sleep(13_000);
  first = false;
  const res = await rec.request();
  if (!res.ok) {
    console.error(`${rec.file}: HTTP ${res.status}`);
    process.exit(1);
  }
  const text = await res.text();
  const body = rec.trim ? JSON.stringify(rec.trim(JSON.parse(text)), null, 1) + "\n" : text;
  await writeFile(`${fixturesDir}${rec.file}`, body);
  console.log(`${rec.file}: ${body.length} bytes`);
}
