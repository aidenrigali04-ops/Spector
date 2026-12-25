import { workday } from "../dates";
import { toDoc } from "../markup";
import type { Doc } from "../types";
import { CASE_FILE, CASE_PAGES } from "./case-file";
import { businessDocs } from "./docs-business";
import { litigationDocs } from "./docs-litigation";
import { mattersFor } from "./people";

export interface SampleDoc {
  id: string;
  title: string;
  kind: string;
  matter: string;
  owner: string;
  /** Days from today. */
  updated: number;
  status: Doc["status"];
  text: string;
  comments?: { by: string; on: number; quote: string; text: string }[];
  suggestions?: { by: string; find: string; replace: string; why: string }[];
}

export function docsFor(today: string): Doc[] {
  const clientOf = new Map(mattersFor(today).map((m) => [m.id, m.client]));
  const day = (n: number) => (n === 0 ? today : workday(today, n));
  const motion: Doc = {
    id: CASE_FILE.doc, title: "Coastline’s motion to dismiss", kind: "Filing", matter: "coastline", client: "bellhaven", owner: "sam", updated: day(-18), status: "Received",
    body: toDoc(CASE_PAGES.join("\n\n")), comments: [], suggestions: [],
    pdf: { name: CASE_FILE.name, href: CASE_FILE.href, pages: CASE_PAGES.map(toDoc) },
  };
  return [...litigationDocs(today), ...businessDocs(today)]
    .map((d): Doc => ({
      id: d.id,
      title: d.title,
      kind: d.kind,
      matter: d.matter,
      client: clientOf.get(d.matter) ?? null,
      owner: d.owner,
      updated: day(d.updated),
      status: d.status,
      body: toDoc(d.text),
      comments: (d.comments ?? []).map((c, i) => ({ id: `${d.id}-c${i}`, by: c.by, on: day(c.on), quote: c.quote, text: c.text })),
      suggestions: (d.suggestions ?? []).map((s, i) => ({ id: `${d.id}-s${i}`, ...s })),
    }))
    .concat(motion)
    .sort((a, b) => b.updated.localeCompare(a.updated));
}
