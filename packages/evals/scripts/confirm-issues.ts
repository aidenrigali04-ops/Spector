/** Confirms the tournament's cases in the Caselaw Access Project by citation, name and year. Free: no model, no CourtListener. */
import { getCapOpinionByCitations } from "@spector/sources";
import { capSources, loadIssues } from "../src/tournament/issues";
const src = capSources();
const all = loadIssues().flatMap((i) => [i.rule, i.against]);
const rows = await Promise.all(all.map(async (c) => {
  const r = await getCapOpinionByCitations([c.citation], src, { year: String(c.year) });
  return `${r.ok ? "ok  " : "MISS"} ${c.citation} ${c.name}${r.ok ? ` | ${r.value.text.length} chars | ${r.value.text.slice(0, 90).replace(/\s+/g, " ")}` : ` ${r.reason}`}`;
}));
console.log(rows.join("\n"));
