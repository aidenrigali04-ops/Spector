/**
 * Reads CourtListener's bulk opinions file (CSV: every field quoted, a backslash before a quote or a backslash
 * inside one, new lines inside fields) as it streams, one row in memory at a time, and turns each opinion into
 * plain text. No database and no files here: `case-text.ts` feeds it and sends what it returns.
 *
 * The file is 55 GB packed and is read in slices that start and end inside a row, so the reader first finds a
 * row start and drops the row a slice ends in; slices overlap and the load keeps each opinion once.
 */

/** The opinions file's columns, in its order. */
export const OPINION_COLUMNS = [
  "id", "date_created", "date_modified", "author_str", "per_curiam", "joined_by_str", "type", "sha1", "page_count",
  "download_url", "local_path", "plain_text", "html", "html_lawbox", "html_columbia", "html_anon_2020", "xml_harvard",
  "xml_scan", "html_with_citations", "extracted_by_ocr", "author_id", "cluster_id",
] as const;
const NCOL = OPINION_COLUMNS.length;
const at = (name: (typeof OPINION_COLUMNS)[number]) => OPINION_COLUMNS.indexOf(name);
const ID = at("id");
const TYPE = at("type");
const CLUSTER = at("cluster_id");
const PLAIN = at("plain_text");
/** Where an opinion's words are, best first: CourtListener's own merged text, then each source it came from. */
const SOURCES = [at("html_with_citations"), PLAIN, at("html"), at("html_lawbox"), at("html_columbia"), at("xml_harvard"), at("html_anon_2020")];

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", sect: "§", para: "¶", mdash: "—", ndash: "–",
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", hellip: "…",
};
const codePoint = (whole: string, n: number) => {
  try {
    return String.fromCodePoint(n);
  } catch {
    return whole;
  }
};

/** An opinion's markup as plain text: block ends become new lines, tags go, entities become their characters. */
export function plainOpinion(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    // Footnote reference links and page markers are not the court's words, and would break a quote that runs past one.
    .replace(/<a\b[^>]*\bclass="footnote"[^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/<span\b[^>]*\bclass="star-pagination"[^>]*>[\s\S]*?<\/span>/gi, "")
    .replace(/<page-number\b[^>]*>[\s\S]*?<\/page-number>/gi, "")
    .replace(/<\/(p|div|h\d|blockquote|li|tr|center|pre|table|ul|ol|dl|dd|dt|section|article|header|footer)>|<(br|hr)\s*\/?>/gi, "\n")
    // A table cell ends a word; an inline tag (<em>, <a>) may sit inside one.
    .replace(/<\/(td|th)>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (m, n: string) => codePoint(m, Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n: string) => codePoint(m, parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The words the treatment check looks for in a later opinion: negative treatment or caution, and an appeal's
 * disposition. They are the live search's terms (CITING_TERMS and HISTORY_TERMS in
 * packages/sources/src/courtlistener.ts; change both together) in every form of each word, and no narrower:
 * the live search stems its words, so "questioned" there also finds "question". An opinion this misses is never
 * listed for the check, so when in doubt a form is included.
 */
const NEGATIVE_WORDS =
  /\b(?:overrul\w*|abrogat\w*|revers(?:e|ed|es|ing|al|als|ible)|vacat(?:e|ed|es|ing|ur)|disapprov\w*|supersed\w*|repudiat\w*|no longer good law|called into (?:doubt|question)|question\w*|criticiz\w*|criticis\w*|limited to its facts|declin\w+ to follow|undermin\w*)\b/i;
const HISTORY_WORDS = /\b(?:revers(?:e|ed|es|ing|al|als|ible)|vacat(?:e|ed|es|ing|ur))\b/i;

/** 1 when the text holds a word of negative treatment, 2 for an appeal's word, 3 for both, else 0. */
export const signalsOf = (body: string): number => (NEGATIVE_WORDS.test(body) ? 1 : 0) | (HISTORY_WORDS.test(body) ? 2 : 0);

export interface OpinionRow {
  opinionId: number;
  clusterId: number;
  /** CourtListener's opinion type ("020lead"). */
  kind: string;
  /** Plain text; "" when the row holds no text in any column. */
  body: string;
  /** Which treatment words the text holds (`signalsOf`). */
  signals: number;
}

/** A row start: a new line, a quoted id, then the quoted creation time. */
const ROW_START = /\n"\d+","\d{4}-\d{2}-\d{2} \d{2}:/;
/** The most bytes read looking for the first row start before the slice is called unreadable. */
const SYNC_LIMIT = 256 << 20;

export class OpinionRows {
  #row = Buffer.allocUnsafe(1 << 20);
  #len = 0;
  #starts = new Int32Array(NCOL + 1);
  #ends = new Int32Array(NCOL + 1);
  #col = 0;
  #quoted = false;
  #escaped = false;
  #synced: boolean;
  #head: Buffer[] = [];
  /** Rows read whole, and rows dropped for the wrong number of columns (the one a slice ends in included). */
  rows = 0;
  bad = 0;

  /** `fromStart`: the bytes begin at a row (the file's first slice, header included); else a row start is found first. */
  constructor(opts: { fromStart?: boolean } = {}) {
    this.#synced = opts.fromStart === true;
  }

  /** The opinions that end inside `chunk`. */
  feed(chunk: Buffer): OpinionRow[] {
    const out: OpinionRow[] = [];
    if (!this.#synced) {
      this.#head.push(chunk);
      const all = Buffer.concat(this.#head);
      const m = ROW_START.exec(all.toString("latin1"));
      if (!m) {
        if (all.length > SYNC_LIMIT) throw new Error("No row start in the first 256 MB of the slice.");
        this.#head = [all];
        return out;
      }
      this.#synced = true;
      this.#head = [];
      this.#scan(all, m.index + 1, out);
      return out;
    }
    this.#scan(chunk, 0, out);
    return out;
  }

  /** Call when the bytes end: a row left open is the one the slice ends in, and is dropped. */
  end(): void {
    if (this.#len > 0) this.bad += 1;
    this.#len = 0;
  }

  #scan(buf: Buffer, from: number, out: OpinionRow[]): void {
    for (let i = from; i < buf.length; i++) {
      const b = buf[i]!;
      if (this.#len === this.#row.length) {
        const grown = Buffer.allocUnsafe(this.#row.length * 2);
        this.#row.copy(grown, 0, 0, this.#len);
        this.#row = grown;
      }
      this.#row[this.#len++] = b;
      if (this.#quoted) {
        if (this.#escaped) this.#escaped = false;
        else if (b === 0x5c) this.#escaped = true;
        else if (b === 0x22) {
          this.#quoted = false;
          if (this.#col <= NCOL) this.#ends[this.#col] = this.#len - 1;
        }
      } else if (b === 0x2c) {
        if (this.#col < NCOL) this.#col++;
      } else if (b === 0x0a) {
        const row = this.#take();
        if (row) out.push(row);
      } else if (b === 0x22) {
        this.#quoted = true;
        if (this.#col <= NCOL) this.#starts[this.#col] = this.#len;
      }
    }
  }

  #field(c: number): string {
    return this.#row.toString("utf8", this.#starts[c], this.#ends[c]).replace(/\\([\s\S])/g, "$1");
  }

  #take(): OpinionRow | null {
    let row: OpinionRow | null = null;
    const opinionId = Number(this.#row.toString("latin1", this.#starts[ID], this.#ends[ID]));
    const clusterId = Number(this.#row.toString("latin1", this.#starts[CLUSTER], this.#ends[CLUSTER]));
    // The header line and a row cut by a slice edge have no whole-number ids.
    if (this.#col !== NCOL - 1 || !Number.isInteger(opinionId) || !Number.isInteger(clusterId) || opinionId <= 0 || clusterId <= 0) {
      this.bad += 1;
    } else {
      this.rows += 1;
      // The first column that holds words: one that is markup alone (no text once its tags go) is passed over.
      let body = "";
      for (const c of SOURCES) {
        if (this.#ends[c]! <= this.#starts[c]!) continue;
        body = c === PLAIN ? this.#field(c).trim() : plainOpinion(this.#field(c));
        if (body) break;
      }
      row = { opinionId, clusterId, kind: this.#field(TYPE), body, signals: signalsOf(body) };
    }
    this.#len = 0;
    this.#col = 0;
    this.#starts.fill(0);
    this.#ends.fill(0);
    return row;
  }
}

const copyText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\0/g, "");

/** One opinion as a line of COPY text: opinion id, cluster id, kind, signals, body. */
export const opinionCopyLine = (r: OpinionRow): string => `${r.opinionId}\t${r.clusterId}\t${copyText(r.kind)}\t${r.signals}\t${copyText(r.body)}\n`;

/** One line of the citation map file (id, depth, cited opinion, citing opinion; quoted or not) as COPY text, or null for the header or a damaged line. */
export function citeCopyLine(line: string): string | null {
  const f = line.replace(/"/g, "").trim().split(",");
  if (f.length !== 4) return null;
  const cited = Number(f[2]);
  const citing = Number(f[3]);
  return Number.isInteger(cited) && Number.isInteger(citing) && cited > 0 && citing > 0 && cited !== citing ? `${cited}\t${citing}\n` : null;
}

/** The slices a file of `size` bytes is read in: each `step` bytes on from the last and `overlap` bytes longer. */
export function slicesOf(size: number, step: number, overlap: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 0; from < size; from += step) out.push({ from, to: Math.min(size, from + step + overlap) - 1 });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Statements

export const STAGE = "case_index_opinions_stage";
export const WORDS_INDEX = "case_index_opinions_words_idx";
/** The small words indexes over much-cited opinions, by the least citations each holds (`CASE_TEXT_TIERS`). */
export const TIER_INDEXES = [500, 50].map((min) => ({ min, name: `case_index_opinions_words_${min}_idx` }));
const DROP_TIERS = TIER_INDEXES.map((t) => `drop index if exists public.${t.name}`).join(";\n");

/** Whenever a load runs: nothing reads a store that is being loaded, and the words index is built once at the end. */
export const BEGIN_TEXT_SQL = `
delete from public.case_index_text_snapshots;
drop index if exists public.${WORDS_INDEX};
${DROP_TIERS}`;

/** A fresh start: every opinion and the record of slices go (the citation map is replaced by "cites"). */
export const RESTART_TEXT_SQL = `truncate public.case_index_opinions, public.case_index_text_slices`;

/** Records slice `n` of `of` as loaded. Run after its merge, on the same connection. */
export const sliceDoneSql = (n: number, of: number, date: string) => {
  if (!Number.isInteger(n) || !Number.isInteger(of) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("A slice is a whole number and a date is YYYY-MM-DD.");
  return `insert into public.case_index_text_slices (n, of, snapshot_date) values (${n}, ${of}, '${date}') on conflict (n) do nothing`;
};

export const STAGE_SQL = `create temp table if not exists ${STAGE} (opinion_id bigint, cluster_id bigint, kind text, signals smallint, body text)`;
export const STAGE_COLUMNS = ["opinion_id", "cluster_id", "kind", "signals", "body"] as const;

/**
 * A slice's opinions, each once (slices overlap), with the court and date of its case from the case index. An
 * opinion with no text is kept too: a case's opinion ids must be complete for the citation map.
 */
export const MERGE_SLICE_SQL = `
insert into public.case_index_opinions (opinion_id, cluster_id, kind, court_id, date_filed, signals, body)
select distinct on (s.opinion_id) s.opinion_id, s.cluster_id, s.kind, coalesce(k.court_id, ''), k.date_filed, s.signals, s.body
from ${STAGE} s left join public.case_index_cases k on k.cluster_id = s.cluster_id
order by s.opinion_id
on conflict (opinion_id) do nothing;
truncate ${STAGE}`;

/** True when every slice of the file dated `date` is recorded. */
export const COMPLETE_SQL = (date: string) =>
  `(select count(*) > 0 and count(*) = max(of) and bool_and(snapshot_date = '${date}') from public.case_index_text_slices)`;

export const CITES_STAGE = "case_index_cites_stage";

/**
 * Before the citation map is read: the store stops answering (the snapshot row goes), the old map goes, and so
 * does the words index, because the counts written afterwards touch every cited opinion's row and would have
 * each one's words indexed again. "finish" builds it back. The stage table is this connection's alone.
 */
export const BEGIN_CITES_SQL = `
delete from public.case_index_text_snapshots;
drop index if exists public.${WORDS_INDEX};
${DROP_TIERS};
truncate public.case_index_cites;
drop table if exists ${CITES_STAGE};
create temp table ${CITES_STAGE} (cited_opinion_id bigint, citing_opinion_id bigint)`;

/**
 * The map, each pair once, written in key order (so the key's index fills front to back); then how often each
 * case is cited: the opinions that cite any opinion of the case, counted once each.
 */
export const FINISH_CITES_SQL = `
insert into public.case_index_cites (cited_opinion_id, citing_opinion_id)
select distinct s.cited_opinion_id, s.citing_opinion_id from ${CITES_STAGE} s order by 1, 2;
drop table ${CITES_STAGE};
analyze public.case_index_cites;
update public.case_index_opinions o set cite_count = c.n
from (select t.cluster_id, count(distinct m.citing_opinion_id)::int as n
        from public.case_index_cites m join public.case_index_opinions t on t.opinion_id = m.cited_opinion_id
       group by t.cluster_id) c
where o.cluster_id = c.cluster_id and o.cite_count <> c.n`;

/**
 * Citations to a United States Reports page that two cases hold. CourtListener's citation matcher links a
 * citation only when one case sits at it, so a case that shares its page with a second record has almost no rows
 * in the map (2026-12-31: Saucier v. Katz, 533 U.S. 194, counted 14 citing opinions; 1,602 of the opinions cited
 * 50 times or more cite it), and a search that weighs by citations never finds it. This counts those citations in
 * the text of the much-cited opinions and gives the count to the Supreme Court case at the page with the most
 * text, when that is an opinion's worth (`text` characters): a page of orders ("cert. denied, 428 U.S. 910") is
 * cited for many cases, and none of them is given the page's count (the first run, without this, raised an order
 * to 279). An opinion's citation of its own page is not counted. The count is a floor: opinions cited less than
 * `citers` times are not read. Run `SHARED_CITES_RESET_SQL` first, as the command does: a raised case becomes a
 * much-cited opinion itself, so a second run on top of the first would read a few more citers than the first did.
 */
export const SHARED_CITES_RESET_SQL = `
with shared as materialized (
  select x.volume, x.page from public.case_index_citations x
   where x.reporter_key = 'us' group by 1, 2 having count(distinct x.cluster_id) > 1
),
held as materialized (
  select distinct x.cluster_id from public.case_index_citations x join shared using (volume, page) where x.reporter_key = 'us'
),
mapped as (
  select h.cluster_id,
         (select count(distinct m.citing_opinion_id)::int from public.case_index_cites m
            join public.case_index_opinions t on t.opinion_id = m.cited_opinion_id where t.cluster_id = h.cluster_id) as n
    from held h
)
update public.case_index_opinions o set cite_count = m.n
  from mapped m where o.cluster_id = m.cluster_id and o.cite_count <> m.n`;
export const sharedCitesSql = (o: { citers: number; min: number; text: number } = { citers: 50, min: 50, text: 5000 }) => {
  if (![o.citers, o.min, o.text].every((n) => Number.isInteger(n) && n >= 0) || o.min < 1) throw new Error("sharedCitesSql takes whole numbers.");
  return `
with shared as materialized (
  select x.volume, x.page from public.case_index_citations x
   where x.reporter_key = 'us' group by 1, 2 having count(distinct x.cluster_id) > 1
),
said as (
  select distinct o.cluster_id, r[1] as volume, r[2] as page
    from public.case_index_opinions o
   cross join lateral regexp_matches(left(o.body, 500000), '(\\d{1,3}) U\\. ?S\\. (\\d{1,4})', 'g') r
   where o.cite_count >= ${o.citers}
),
counted as (
  select s.volume, s.page, count(*)::int as n from said s join shared using (volume, page)
   where not exists (select 1 from public.case_index_citations z
                      where z.reporter_key = 'us' and z.volume = s.volume and z.page = s.page and z.cluster_id = s.cluster_id)
   group by 1, 2 having count(*) >= ${o.min}
),
picked as (
  select distinct on (c.volume, c.page) c.n, x.cluster_id
    from counted c
    join public.case_index_citations x on x.reporter_key = 'us' and x.volume = c.volume and x.page = c.page
   cross join lateral (select coalesce(sum(length(t.body)), 0) as len, max(t.court_id) as court_id
                         from public.case_index_opinions t where t.cluster_id = x.cluster_id) t
   where t.court_id = 'scotus' and t.len >= ${Math.max(o.text, 1)}
     -- A page whose citations the map already gives to one of its records needs nothing (Ashcroft v. al-Kidd:
     -- one record counted 1,756, and raising the other listed the case twice).
     and not exists (select 1 from public.case_index_citations y join public.case_index_opinions u on u.cluster_id = y.cluster_id
                      where y.reporter_key = 'us' and y.volume = c.volume and y.page = c.page and u.cite_count >= c.n)
   order by c.volume, c.page, t.len desc, x.cluster_id
)
update public.case_index_opinions o set cite_count = p.n
  -- A case printed at two shared pages takes the larger count.
  from (select cluster_id, max(n) as n from picked group by 1) p where o.cluster_id = p.cluster_id and o.cite_count < p.n`;
};

/**
 * After the last slice and the citation map: the words index, fresh statistics, and the row that lets the store
 * answer. The row counts the citation map only when every slice of the file is loaded and the map is too;
 * otherwise it counts zero and the store does not answer for citing opinions (a trial load, or a load that
 * stopped early, can be searched and read but never clears a case).
 */
export const finishTextSql = (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("The snapshot date must be YYYY-MM-DD.");
  return `
create index if not exists ${WORDS_INDEX} on public.case_index_opinions using gin (to_tsvector('english', left(body, 500000)));
${TIER_INDEXES.map((t) => `create index if not exists ${t.name} on public.case_index_opinions using gin (to_tsvector('english', left(body, 500000))) where cite_count >= ${t.min};`).join("\n")}
analyze public.case_index_opinions;
delete from public.case_index_text_snapshots;
insert into public.case_index_text_snapshots (snapshot_date, opinions, cites)
select '${date}', (select count(*) from public.case_index_opinions),
  case when ${COMPLETE_SQL(date)} then (select count(*) from public.case_index_cites) else 0 end`;
};
