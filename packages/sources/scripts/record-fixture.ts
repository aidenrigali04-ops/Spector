// Records a URL into test/fixtures/ so tests can replay it offline. Run with Node 24+ (strips types):
//   node scripts/record-fixture.ts <url> <path-under-test/fixtures> [--trim-cap-metadata=<id>,<id>,...]
// --trim-cap-metadata keeps only the listed case ids from a CAP CasesMetadata.json and drops each
// entry's bulky `cites_to` list, so the committed fixture stays small.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith("--"));
const [url, outPath] = args.filter((a) => !a.startsWith("--"));
if (!url || !outPath) {
  console.error(
    "usage: node scripts/record-fixture.ts <url> <path-under-test/fixtures> [--trim-cap-metadata=ids]",
  );
  process.exit(2);
}

const fixturesDir = fileURLToPath(new URL("../test/fixtures/", import.meta.url));
const target = resolve(fixturesDir, outPath);
if (!target.startsWith(fixturesDir)) {
  console.error("output path must stay inside test/fixtures/");
  process.exit(2);
}

const response = await fetch(url);
if (!response.ok) {
  console.error(`fetch failed: HTTP ${response.status} for ${url}`);
  process.exit(1);
}
let body = await response.text();

const trim = flags.find((f) => f.startsWith("--trim-cap-metadata="));
if (trim) {
  const keep = new Set(trim.slice("--trim-cap-metadata=".length).split(",").map(Number));
  const cases = JSON.parse(body) as Record<string, unknown>[];
  const kept = cases
    .filter((c) => keep.has(c.id as number))
    .map(({ cites_to: _dropped, ...rest }) => rest);
  body = JSON.stringify(kept, null, 2) + "\n";
}

await mkdir(dirname(target), { recursive: true });
await writeFile(target, body);
console.log(`recorded ${url} -> ${target} (${body.length} bytes)`);
