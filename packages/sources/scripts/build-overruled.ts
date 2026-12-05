// Builds data/loc-overruled.json from the Library of Congress "Table of Supreme Court Decisions
// Overruled by Subsequent Decisions" (Constitution Annotated, Appendix 1.2).
//
// constitution.congress.gov puts that table behind a bot challenge (HTTP 403 to automated clients), so
// this reads the same table from the official GPO edition of the Constitution Annotated on govinfo.gov
// (2022 edition, current through the Court's June 2022 decisions). Entries added to the live table after
// that edition are NOT in the output; see `tableCurrentThrough` (how fresh the table is) and `retrievedOn` (when this file was built) in the JSON.
//
// Needs `pdftotext` (poppler). Run with Node 24+:
//   node scripts/build-overruled.ts [path/to/GPO-CONAN-2022.pdf]
// With no argument the PDF is downloaded into a temp directory first.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PDF_URL = "https://www.govinfo.gov/content/pkg/GPO-CONAN-2022/pdf/GPO-CONAN-2022.pdf";
const LIVE_TABLE_URL = "https://constitution.congress.gov/resources/decisions-overruled/";

interface Decision {
  name: string;
  /** The citation as printed in the table, e.g. "85 U.S. (18 Wall.) 648". */
  cite: string;
  year: number;
  note?: string;
}

interface Entry {
  overruled: Decision & { usCite: string };
  overruledBy: Decision;
}

async function loadText(pdfArg: string | undefined): Promise<string> {
  let pdf = pdfArg;
  if (!pdf) {
    const dir = mkdtempSync(join(tmpdir(), "conan-"));
    pdf = join(dir, "conan.pdf");
    const res = await fetch(PDF_URL);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    writeFileSync(pdf, Buffer.from(await res.arrayBuffer()));
  }
  return execFileSync("pdftotext", ["-layout", pdf, "-"], {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
}

const FIRST_LINE = /^(\S.*?)\s{2,}(\d{4})\s{2,}(\S.*?)\s{2,}(\d{4})\s*$/;
const NOISE = [
  /TABLE OF/,
  /OVERRULED BY SUBSEQUENT DECISION/,
  /^\s*Year of\b/,
  /^\s*Overruling\s+Overruling\b/,
  /^\s*Decision\s+Decision\b/,
  /^\s*continues\s*$/,
  /^\s*\d{4}\s*$/, // printed page number
  /^\s*$/,
];

// A stray year before the closing "(YYYY)" is tolerated: the table prints "255 U.S. 298 1921 (1921)" once.
const CITE = /(\d+) U\.S\. (\([^)]*\) )?(\d+)(, \d+)?(?: \d{4})? \((\d{4})\)((?: \([^)]*\))*)/;

function parseDecision(text: string): Decision & { usCite: string } {
  const m = CITE.exec(text);
  if (!m) throw new Error(`no U.S. citation in decision: ${text}`);
  const name = text.slice(0, m.index).trim().replace(/,$/, "").trim();
  const note = (m[6] ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\(|\)$/g, "");
  return {
    name,
    cite: `${m[1]} U.S. ${m[2] ?? ""}${m[3]}${m[4] ?? ""}`,
    usCite: `${m[1]} U.S. ${m[3]}`,
    year: Number(m[5]),
    ...(note ? { note } : {}),
  };
}

function parseOverruling(text: string): Decision {
  const cite = CITE.exec(text);
  if (cite) {
    const d = parseDecision(text);
    return { name: d.name, cite: d.cite, year: d.year, ...(d.note ? { note: d.note } : {}) };
  }
  // Recent decisions: "Name, No. 19-1391 (U.S. June 24, 2022)".
  const slip = /^(.*?),\s*(No\. [\d-]+ \(U\.S\. [^)]*(\d{4})\))(.*)$/.exec(text);
  if (!slip) throw new Error(`unrecognised overruling decision: ${text}`);
  return { name: slip[1]!.trim(), cite: slip[2]!, year: Number(slip[3]) };
}

function parseTable(text: string): Entry[] {
  const pages = text.split("\f");
  const start = pages.findIndex((p) =>
    /TABLE OF SUPREME COURT DECISIONS\s+OVERRULED BY SUBSEQUENT/.test(p),
  );
  if (start < 0) throw new Error("table start not found");
  const entries: Entry[] = [];

  interface Row {
    left: string[];
    right: { text: string; year: number | null }[];
  }
  let row: Row | null = null;
  const flush = () => {
    if (!row) return;
    const overruling = parseOverruling(row.left.join(" ").replace(/\s+/g, " ").trim());
    // A right-column line that ends in a year starts a new overruled decision.
    const groups: string[][] = [];
    const years: number[] = [];
    for (const r of row.right) {
      if (r.year !== null) {
        groups.push([]);
        years.push(r.year);
      }
      groups.at(-1)?.push(r.text);
    }
    if (groups.length === 0) throw new Error(`no overruled decision under ${overruling.name}`);
    groups.forEach((g, i) => {
      const d = parseDecision(g.join(" ").replace(/\s+/g, " ").trim().replace(/;$/, ""));
      if (d.year !== years[i]) {
        throw new Error(
          `year mismatch for ${d.name}: column says ${years[i]}, citation says ${d.year}`,
        );
      }
      entries.push({ overruled: d, overruledBy: overruling });
    });
    row = null;
  };

  for (let p = start; p < pages.length; p++) {
    const page = pages[p]!;
    if (p > start && /TABLE OF LAWS HELD UNCONSTITUTIONAL/.test(page)) break;
    const lines = page.split("\n");
    const firstLine = lines.map((l) => FIRST_LINE.exec(l)).find((m) => m !== null);
    if (!firstLine) throw new Error(`no row found on table page ${p}`);
    const sample = firstLine[0];
    const xYear = sample.indexOf(firstLine[2]!, firstLine[1]!.length);
    const xOver = sample.indexOf(firstLine[3]!, xYear + 4);

    for (const line of lines) {
      if (NOISE.some((re) => re.test(line))) continue;
      const first = FIRST_LINE.exec(line);
      if (first) {
        flush();
        row = { left: [], right: [] };
      }
      if (!row) throw new Error(`text before the first row: ${line}`);
      const left = line.slice(0, xYear).trim();
      if (left) row.left.push(left);
      const rightRaw = line.slice(xOver).trimEnd();
      const withYear = /^(.*?)\s{2,}(\d{4})$/.exec(rightRaw);
      if (withYear) row.right.push({ text: withYear[1]!.trim(), year: Number(withYear[2]) });
      else if (rightRaw.trim()) row.right.push({ text: rightRaw.trim(), year: null });
    }
  }
  flush();
  return entries;
}

const MONTHS: Record<string, string> = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  June: "06",
  July: "07",
  Aug: "08",
  Sept: "09",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12",
};

/** The date of the latest overruling decision in the table ("No. 19-1391 (U.S. June 24, 2022)" -> 2022-06-24). */
function latestDecisionDate(entries: Entry[]): string {
  const dates = entries.flatMap((e) => {
    const m = /\(U\.S\. ([A-Za-z]+)\.? (\d{1,2}), (\d{4})\)/.exec(e.overruledBy.cite);
    const month = m ? MONTHS[m[1]!] : undefined;
    return m && month ? [`${m[3]}-${month}-${m[2]!.padStart(2, "0")}`] : [];
  });
  if (dates.length === 0) throw new Error("no dated (slip opinion) decision found in the table");
  return dates.sort().at(-1)!;
}

const pdfArg = process.argv[2];
const entries = parseTable(await loadText(pdfArg));
if (entries.length < 200)
  throw new Error(`only ${entries.length} entries parsed; the layout probably changed`);

const out = {
  title: "Table of Supreme Court Decisions Overruled by Subsequent Decisions",
  publisher:
    "Library of Congress, Constitution of the United States: Analysis and Interpretation (Constitution Annotated), Appendix 1.2",
  liveTableUrl: LIVE_TABLE_URL,
  parsedFrom: PDF_URL,
  edition: "2022",
  // The date of the newest decision the table lists. Copy that says "as of" must use this, not retrievedOn.
  tableCurrentThrough: latestDecisionDate(entries),
  retrievedOn: new Date().toISOString().slice(0, 10),
  entries,
};
const target = fileURLToPath(new URL("../data/loc-overruled.json", import.meta.url));
writeFileSync(target, JSON.stringify(out, null, 2) + "\n");
console.log(`wrote ${entries.length} overruled decisions -> ${target}`);
