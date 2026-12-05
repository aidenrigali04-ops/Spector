// Builds data/federal-courts.json from CourtListener's courts API (federal jurisdictions only).
// Run with Node 24+ from the repo root, after `vercel env pull .env.local --environment=development --yes`:
//   node packages/sources/scripts/build-courts.ts
// Reads COURTLISTENER_API_TOKEN from .env.local and never prints it. Paced to stay under CourtListener's
// default throttle (5 requests a minute).
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
process.loadEnvFile(`${repoRoot}.env.local`);
const token = process.env.COURTLISTENER_API_TOKEN;
if (!token) {
  console.error("COURTLISTENER_API_TOKEN is not set in .env.local");
  process.exit(1);
}

// CourtListener jurisdiction codes: F appellate (incl. SCOTUS), FD district, FB bankruptcy,
// FBP bankruptcy appellate panel, FS special federal courts.
const JURISDICTIONS = ["F", "FD", "FB", "FBP", "FS"] as const;
const PAUSE_MS = 13_000;

interface Court {
  id: string;
  name: string;
  jurisdiction: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const courts: Court[] = [];
let first = true;

for (const code of JURISDICTIONS) {
  let url: string | null =
    `https://www.courtlistener.com/api/rest/v4/courts/?jurisdiction=${code}&fields=id,full_name,jurisdiction`;
  while (url) {
    if (!first) await sleep(PAUSE_MS);
    first = false;
    const res = await fetch(url, { headers: { Authorization: `Token ${token}` } });
    if (!res.ok) {
      console.error(`courts fetch failed: HTTP ${res.status} (${code})`);
      process.exit(1);
    }
    const page = (await res.json()) as {
      next: string | null;
      results: { id: string; full_name: string; jurisdiction: string }[];
    };
    for (const c of page.results) {
      courts.push({ id: c.id, name: c.full_name, jurisdiction: c.jurisdiction });
    }
    url = page.next;
  }
  console.log(`${code}: ${courts.filter((c) => c.jurisdiction === code).length} courts`);
}

const out = {
  source: "https://www.courtlistener.com/api/rest/v4/courts/",
  retrievedOn: new Date().toISOString().slice(0, 10),
  courts: courts.sort((a, b) => a.id.localeCompare(b.id)),
};
const target = fileURLToPath(new URL("../data/federal-courts.json", import.meta.url));
await writeFile(target, JSON.stringify(out, null, 2) + "\n");
console.log(`wrote ${courts.length} courts -> ${target}`);
