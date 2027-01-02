import type { Queryable } from "../types";

/**
 * The text of the law (migration 20270101000100): the United States Code a section to a row. Read by a
 * citation, or searched by its words. Public law only; the server's alone.
 */

export interface LawRelease {
  corpus: string;
  release: string;
  /** "YYYY-MM-DD". */
  through: string;
}

export interface LawSection {
  corpus: string;
  title: string;
  section: string;
  heading: string;
  body: string;
  credit: string;
  status: string;
  chapter: string;
  titleName: string;
}

export interface LawTextHit {
  corpus: string;
  title: string;
  section: string;
  heading: string;
  titleName: string;
  snippet: string;
}

/** The most sections one search returns. */
export const LAW_TEXT_MAX_RESULTS = 20;

/** The indexed expression, exactly as the migration writes it: a search that words it differently reads every row. */
const WORDS = "to_tsvector('english', left(s.heading || ' ' || s.body, 500000))";

/**
 * One section by its citation, with the release it is read from. `$1` the body of law, `$2` the title, `$3` the
 * section. One row with a null title when the body is loaded and holds no such section; no row when it is not
 * loaded.
 */
export const LAW_TEXT_SECTION_SQL = `
select r.release, r.through::text as through, s.title, s.section, s.heading, s.body, s.credit, s.status, s.chapter, s.title_name
from public.law_text_releases r
left join public.law_sections s on s.corpus = r.corpus and s.title = $2 and s.section = $3
where r.corpus = $1
order by s.n`;

/**
 * The sections whose words hold a search's words: `$1` the query as a web search is typed, `$2` the body of law,
 * `$3` a title or null, `$4` how many. A section's heading counts for more than its body, and a section no longer
 * in force is left out. One row with a null title when nothing matches; no row when the body is not loaded.
 */
export const LAW_TEXT_SEARCH_SQL = `
with q as (select websearch_to_tsquery('english', $1) as words),
r as (select corpus, release, through::text as through from public.law_text_releases where corpus = $2),
found as (
  select s.title, s.section, s.n, s.heading, s.title_name, s.body,
    ts_rank_cd(setweight(to_tsvector('english', s.heading), 'A') || setweight(to_tsvector('english', left(s.body, 20000)), 'C'), q.words, 1) as score
  from public.law_sections s, q, r
  where s.corpus = r.corpus and numnode(q.words) > 0 and ${WORDS} @@ q.words and s.body <> '' and s.n = 0
    and ($3::text is null or s.title = $3)
  order by score desc, length(s.body), s.title, s.section
  limit $4
)
select r.release, r.through, f.title, f.section, f.heading, f.title_name,
  ts_headline('english', left(f.body, 20000), q.words, 'MaxFragments=2, MaxWords=45, MinWords=20, StartSel="", StopSel="", FragmentDelimiter=" … "') as snippet
from r cross join q left join found f on true
order by f.score desc nulls last, length(f.body), f.title, f.section`;

interface SectionRow {
  release: string;
  through: string;
  title: string | null;
  section: string | null;
  heading: string | null;
  body: string | null;
  credit: string | null;
  status: string | null;
  chapter: string | null;
  title_name: string | null;
  snippet?: string | null;
}

export class PostgresLawText {
  readonly #q: Queryable;

  constructor(q: Queryable) {
    this.#q = q;
  }

  /**
   * The section a citation names: `sections` is empty when the loaded body holds none by that number, and holds
   * more than one only when its publisher prints more than one text. Null when the body is not loaded or the
   * database failed.
   */
  async section(cite: { corpus: string; title: string; section: string }): Promise<{ release: LawRelease; sections: LawSection[] } | null> {
    try {
      const { rows } = await this.#q.query<SectionRow>(LAW_TEXT_SECTION_SQL, [cite.corpus, cite.title.toLowerCase(), cite.section.toLowerCase()]);
      const first = rows[0];
      if (!first) return null;
      return {
        release: { corpus: cite.corpus, release: first.release, through: first.through },
        sections: rows.flatMap((r) =>
          r.title === null
            ? []
            : [
                {
                  corpus: cite.corpus,
                  title: r.title,
                  section: r.section ?? "",
                  heading: r.heading ?? "",
                  body: r.body ?? "",
                  credit: r.credit ?? "",
                  status: r.status ?? "",
                  chapter: r.chapter ?? "",
                  titleName: r.title_name ?? "",
                },
              ],
        ),
      };
    } catch {
      return null;
    }
  }

  /** The sections in force whose heading or words hold the query's words, best first. Null when it cannot answer. */
  async search(q: { query: string; corpus?: string; title?: string; limit?: number }): Promise<{ release: LawRelease; hits: LawTextHit[] } | null> {
    const corpus = q.corpus ?? "usc";
    const limit = Math.max(1, Math.min(q.limit ?? 6, LAW_TEXT_MAX_RESULTS));
    try {
      const { rows } = await this.#q.query<SectionRow>(LAW_TEXT_SEARCH_SQL, [q.query, corpus, q.title?.toLowerCase() ?? null, limit]);
      const first = rows[0];
      if (!first) return null;
      return {
        release: { corpus, release: first.release, through: first.through },
        hits: rows.flatMap((r) =>
          r.title === null
            ? []
            : [
                {
                  corpus,
                  title: r.title,
                  section: r.section ?? "",
                  heading: r.heading ?? "",
                  titleName: r.title_name ?? "",
                  snippet: (r.snippet ?? "").replace(/\s+/g, " ").trim(),
                },
              ],
        ),
      };
    } catch {
      return null;
    }
  }
}
