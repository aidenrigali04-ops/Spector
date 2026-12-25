"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { dayNumber, longDate } from "@/components/try/dates";
import type { Run } from "../templates/format";
import type { First } from "../templates/first-pages";
import { FirstPage } from "../templates/paper";
import { monthOf, useServed } from "./first-days";
import type { Due } from "./served";

/*
 * One caption, typed into itself, on the first page of five papers from the template library. The papers arrive drawn
 * with the sample's names; here those are replaced by what's typed, and kept for each template's own page.
 */

export interface Paper {
  slug: string;
  name: string;
  /** The day it follows, or what it waits for. */
  when: Due["id"] | string;
  first: First;
}

const BLANKS = {
  court: "United States District Court, Southern District of New York",
  plaintiff: "Harborline Foods, Inc.",
  defendant: "Coldstream Logistics, LLC",
  case_no: "1:27-cv-00412",
};
type Blank = keyof typeof BLANKS;
/** Blanks filled from the count: the day the lawyers met. */
const MET = "talked";
const isBlank = (id: string | undefined): id is Blank => id !== undefined && Object.hasOwn(BLANKS, id);
const NAMES: Record<Blank, string> = { court: "Court", plaintiff: "Plaintiff", defendant: "Defendant", case_no: "Case number" };

/** The same key a template's page keeps its answers under (templates/workbench.tsx). */
const keep = (slug: string) => `spector:template:${slug}`;

export function OneCaption({ papers }: { papers: Paper[] }) {
  const { dues } = useServed();
  const [typed, type] = useState(BLANKS);
  const change = (id: Blank, value: string) => {
    const next = { ...typed, [id]: value };
    type(next);
    try {
      for (const p of papers) {
        const kept: unknown = JSON.parse(sessionStorage.getItem(keep(p.slug)) ?? "{}");
        sessionStorage.setItem(keep(p.slug), JSON.stringify({ ...(kept && typeof kept === "object" ? kept : {}), ...next }));
      }
    } catch {
      // Storage refused: the papers here still follow what's typed.
    }
  };
  const pages = useMemo(() => {
    const met = longDate(dues.find((d) => d.id === "plan")!.day);
    const fill = (runs: Run[]) =>
      runs.map((r) => {
        if (r.from === MET) return { ...r, text: met };
        return isBlank(r.from) ? { ...r, text: typed[r.from] || NAMES[r.from], empty: typed[r.from] ? undefined : (true as const) } : r;
      });
    return papers.map(({ first }) => ({
      ...first,
      lines: first.lines.map((l) => ({ ...l, runs: fill(l.runs) })),
      facts: Object.fromEntries(Object.entries(first.facts ?? {}).map(([k, runs]) => [k, fill(runs)])),
    }));
  }, [papers, typed, dues]);
  const field = (id: Exclude<Blank, "court">) => (
    <input value={typed[id]} onChange={(e) => change(id, e.target.value)} aria-label={NAMES[id]} placeholder={NAMES[id]} maxLength={120} autoComplete="off" spellCheck={false} className={`cap-in cap-${id}`} />
  );
  const when = (p: Paper) => {
    const due = dues.find((d) => d.id === p.when);
    return due ? `By ${monthOf(due.day)} ${dayNumber(due.day)}` : p.when;
  };
  return (
    <div className="cap">
      <div role="group" aria-label="The caption" className="cap-sheet">
        <textarea
          rows={1}
          value={typed.court}
          // It wraps on a phone, but it's one line of a caption: a return moves on instead of breaking it.
          onChange={(e) => change("court", e.target.value.replace(/\s*\n\s*/g, " "))}
          aria-label={NAMES.court}
          placeholder={NAMES.court}
          maxLength={120}
          autoComplete="off"
          spellCheck={false}
          className="cap-in cap-court"
        />
        <div className="cap-sides">
          <div>
            {field("plaintiff")}
            <p>Plaintiff,</p>
            <p className="cap-v">v.</p>
            {field("defendant")}
            <p>Defendant.</p>
          </div>
          <div>
            <label>
              <span>Case No.</span>
              {field("case_no")}
            </label>
          </div>
        </div>
      </div>
      <ul className="cap-papers">
        {papers.map((p, i) => (
          <li key={p.slug}>
            <Link href={`/legal-templates/${p.slug}`}>
              <FirstPage {...pages[i]!} />
              <span className="cap-name">{p.name}</span>
              <span className="cap-when">{when(p)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
