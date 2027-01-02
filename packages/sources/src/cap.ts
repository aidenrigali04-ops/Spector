import { z } from "zod";
import { cached } from "./cached";
import { fetchJson, fetchText, type SourceDeps } from "./http";
import { capReporterSlug, reporterIsInCap } from "./reporters";
import { fail, ok, type SourceResult } from "./result";

const CAP_BASE = "https://static.case.law";
const VOLUME_TTL_SECONDS = 30 * 24 * 60 * 60;
const OPINION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface CapCaseMeta {
  id: number;
  name: string;
  nameAbbreviation: string;
  decisionDate: string;
  court: { name: string; abbreviation: string };
  jurisdiction: string;
  citations: { cite: string; type: string }[];
  firstPage: number;
  lastPage: number;
  reporterSlug: string;
  volume: string;
  /** Path under https://static.case.law, e.g. "us/347/html/0483-01.html". */
  htmlPath: string;
}

export interface OpinionPage {
  page: number;
  text: string;
}

/**
 * One page of an opinion with its parts kept apart, for matching a quotation: the page's own words, its
 * footnotes (which CAP prints at the foot of the page that cites them, so they sit between the page's last
 * word and the next page's first) and whether the page opens by finishing a word the previous page began.
 */
export interface PageLayout {
  page: number;
  /** The page's own text, footnotes left out. */
  body: string;
  /** The footnotes cited on this page, one entry per note. */
  notes: string[];
  /**
   * The page opens in the middle of a word the previous page began (no space between the two in the source):
   * "word" for "state|ment", "hyphen" for "inter-|ested", where the hyphen may be a line break's or the
   * word's own ("well-|known").
   */
  continues?: "word" | "hyphen";
}

export interface OpinionText {
  sourceId: string;
  sourceLabel: string;
  url: string;
  text: string;
  pages: OpinionPage[] | null;
  /** Each page's body, notes and word continuation. Absent for text that has no page breaks or was cached before this existed. */
  layout?: PageLayout[];
  /**
   * Where the court's opinion begins in `text`, after the reporter's head matter (the syllabus, counsel's names
   * and, in some reporters, a summary of their arguments): none of that is the court's words. Absent when the
   * source does not mark it, or for text cached before this existed.
   */
  opinionFrom?: number;
  /**
   * Every opinion in `text`, in order, as the source marks them, when one is not the court's (a concurrence, a dissent).
   * `notesAt` is where the footnotes printed after the opinions begin, and `otherNotesAt` where those that may belong
   * to a separate opinion do. Absent when there is none, or for text cached before this existed.
   */
  separate?: { opinions: { at: number; kind: "court" | "concurrence" | "dissent" | "mixed" }[]; notesAt: number; otherNotesAt: number };
  truncated: boolean;
}

const rawCase = z.object({
  id: z.number(),
  name: z.string(),
  name_abbreviation: z.string(),
  decision_date: z.string(),
  first_page: z.string(),
  last_page: z.string(),
  file_name: z.string(),
  citations: z.array(z.object({ cite: z.string(), type: z.string() })),
  court: z.object({ name: z.string(), name_abbreviation: z.string() }),
  jurisdiction: z.object({ name: z.string(), name_long: z.string().optional() }),
});

const rawVolume = z.array(z.unknown());

function pageNumber(value: string): number | null {
  return /^\d+$/.test(value.trim()) ? Number(value) : null;
}

export async function getCapVolume(
  reporter: string,
  volume: string,
  deps: SourceDeps,
): Promise<SourceResult<CapCaseMeta[]>> {
  const slug = capReporterSlug(reporter);
  if (!slug) return fail("unknown_reporter", `CAP does not publish "${reporter}"`);
  const vol = volume.trim();
  if (!/^\d+$/.test(vol)) return fail("not_found", `"${volume}" is not a volume number`);

  return cached(deps, `cap:vol:${slug}:${vol}`, VOLUME_TTL_SECONDS, () =>
    loadCapVolume(slug, vol, deps),
  );
}

async function loadCapVolume(
  slug: string,
  vol: string,
  deps: SourceDeps,
): Promise<SourceResult<CapCaseMeta[]>> {
  const res = await fetchJson(`${CAP_BASE}/${slug}/${vol}/CasesMetadata.json`, deps);
  if (!res.ok) return res;
  const list = rawVolume.safeParse(res.value);
  if (!list.success) return fail("unavailable", "unexpected CAP metadata shape");

  const cases: CapCaseMeta[] = [];
  for (const entry of list.data) {
    // One malformed entry could be the case we are looking for, so it makes the whole volume unusable
    // rather than being skipped into a false "not found".
    const parsed = rawCase.safeParse(entry);
    if (!parsed.success) return fail("unavailable", "unexpected CAP metadata shape");
    const c = parsed.data;
    const firstPage = pageNumber(c.first_page);
    const lastPage = pageNumber(c.last_page);
    // Non-numeric pages (front matter, roman numerals) can never match a numeric page cite.
    if (firstPage === null || lastPage === null) continue;
    cases.push({
      id: c.id,
      name: c.name,
      nameAbbreviation: c.name_abbreviation,
      decisionDate: c.decision_date,
      court: { name: c.court.name, abbreviation: c.court.name_abbreviation },
      jurisdiction: c.jurisdiction.name_long ?? c.jurisdiction.name,
      citations: c.citations,
      firstPage,
      lastPage,
      reporterSlug: slug,
      volume: vol,
      htmlPath: `${slug}/${vol}/html/${c.file_name}.html`,
    });
  }

  return ok(cases);
}

export async function findCapCase(
  reporter: string,
  volume: string,
  page: number,
  deps: SourceDeps,
): Promise<SourceResult<CapCaseMeta>> {
  const vol = await getCapVolume(reporter, volume, deps);
  if (!vol.ok) return vol;
  const matches = vol.value.filter((c) => c.firstPage === page);
  if (matches.length === 0) {
    return fail("not_found", `no case starts at ${volume} ${reporter} ${page}`);
  }
  if (matches.length > 1) {
    return fail("ambiguous", `${matches.length} cases start at ${volume} ${reporter} ${page}`);
  }
  return ok(matches[0]!);
}

// ---------------------------------------------------------------------------------------------
// Opinion text

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Tags to plain text. Source line breaks are not meaningful in HTML, so block elements make the breaks. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/\s+/g, " ")
      .replace(/<\/(?:p|blockquote|h[1-6]|li|div|section|article|aside)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n");
}

interface ParsedPage {
  page: number;
  body: string;
  footnoteIds: string[];
  continues?: "word" | "hyphen";
}

const ASIDE_RE = /<aside\b([^>]*)>([\s\S]*?)<\/aside>/gi;
const ANCHOR_RE = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

function attr(attrs: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`, "i").exec(attrs)?.[1];
}

function hasClass(attrs: string, cls: string): boolean {
  return (attr(attrs, "class") ?? "").split(/\s+/).includes(cls);
}

interface ParsedCap {
  pages: ParsedPage[];
  footnotes: Map<string, string>;
}

/**
 * Whether a page break fell in the middle of a word: the text before it ends in a letter (or a hyphen after
 * one) and the text after it starts with a lowercase letter, with no space on either side.
 */
function joinKind(before: string, after: string): "word" | "hyphen" | undefined {
  if (!/^[a-z]/.test(after)) return undefined;
  if (/[A-Za-z]$/.test(before)) return "word";
  if (/[A-Za-z]-$/.test(before)) return "hyphen";
  return undefined;
}

function parseCap(html: string, firstPage: number): ParsedCap {
  // Footnotes sit in <aside class="footnote"> blocks after the opinion and carry their own page labels
  // (for footnotes that run across pages). Pull them out so those labels cannot split the body.
  const footnotes = new Map<string, string>();
  const body = html.replace(ASIDE_RE, (whole, attrs: string, inner: string) => {
    if (!hasClass(attrs, "footnote")) return whole;
    const id = attr(attrs, "id");
    if (id) {
      const text = htmlToText(
        inner
          .replace(ANCHOR_RE, (a, aAttrs: string) => (hasClass(aAttrs, "page-label") ? "" : a))
          .replace(/^\s*<a\b[^>]*>[\s\S]*?<\/a>/i, ""),
      ).trim();
      footnotes.set(id, text);
    }
    return "";
  });

  const pages: ParsedPage[] = [];
  const byNumber = new Map<number, ParsedPage>();
  const enter = (page: number): ParsedPage => {
    let entry = byNumber.get(page);
    if (!entry) {
      entry = { page, body: "", footnoteIds: [] };
      byNumber.set(page, entry);
      pages.push(entry);
    }
    return entry;
  };

  let current = enter(firstPage);
  let cursor = 0;
  for (const match of body.matchAll(ANCHOR_RE)) {
    const [whole, attrs = "", inner = ""] = match;
    const start = match.index ?? 0;
    const label = hasClass(attrs, "page-label")
      ? /^\s*\*(\d+)\s*$/.exec(inner.replace(/<[^>]*>/g, ""))
      : null;
    const footnoteRef = hasClass(attrs, "footnotemark")
      ? attr(attrs, "href")?.replace(/^#/, "")
      : undefined;
    if (!label && footnoteRef === undefined) continue;
    current.body += body.slice(cursor, start);
    cursor = start + whole.length;
    if (label) {
      const before = current;
      const known = byNumber.has(Number(label[1]));
      current = enter(Number(label[1]));
      if (!known) {
        const joined = joinKind(htmlToText(before.body), htmlToText(body.slice(cursor, cursor + 400)));
        if (joined) current.continues = joined;
      }
    } else if (footnoteRef) current.footnoteIds.push(footnoteRef);
  }
  current.body += body.slice(cursor);

  return { pages, footnotes };
}

function pageText(page: ParsedPage, footnotes: Map<string, string>): string {
  const notes = page.footnoteIds.map((id) => footnotes.get(id)).filter((t): t is string => !!t);
  return [htmlToText(page.body).trim(), ...notes].filter(Boolean).join("\n");
}

/**
 * Splits CAP case HTML into pages on `class="page-label">*N<` markers. Text before the first marker
 * belongs to `firstPage`. Footnote text is placed on the page that references it; footnote markers
 * and tags are removed.
 */
export function parseCapHtml(html: string, firstPage: number): OpinionPage[] {
  const { pages, footnotes } = parseCap(html, firstPage);
  return pages.map((p) => ({ page: p.page, text: pageText(p, footnotes) }));
}

/** CAP case HTML as pages with body, footnotes and word continuations kept apart (see `PageLayout`). */
export function parseCapLayout(html: string, firstPage: number): PageLayout[] {
  const { pages, footnotes } = parseCap(html, firstPage);
  return pages.map((p) => layoutOf(p, footnotes));
}

function layoutOf(page: ParsedPage, footnotes: Map<string, string>): PageLayout {
  return {
    page: page.page,
    body: htmlToText(page.body).trim(),
    notes: page.footnoteIds.map((id) => footnotes.get(id)).filter((t): t is string => !!t),
    ...(page.continues ? { continues: page.continues } : {}),
  };
}

export async function getCapOpinion(
  meta: CapCaseMeta,
  deps: SourceDeps,
): Promise<SourceResult<OpinionText>> {
  return cached(deps, `cap:opinion:3:${meta.id}`, OPINION_TTL_SECONDS, () =>
    loadCapOpinion(meta, deps),
  );
}

async function loadCapOpinion(meta: CapCaseMeta, deps: SourceDeps): Promise<SourceResult<OpinionText>> {
  const url = `${CAP_BASE}/${meta.htmlPath}`;
  const res = await fetchText(url, deps);
  if (!res.ok) return res;

  const { pages, footnotes } = parseCap(res.value, meta.firstPage);
  // Pages can break mid-word, so join the raw bodies with no separator, then append footnotes.
  const raw = pages.map((p) => p.body).join("");
  const bodyText = htmlToText(raw).trim();
  // The first opinion's tag. What precedes it is head matter; its length as text is where the opinion starts.
  const article = raw.search(/<article\b[^>]*\bclass="opinion"/i);
  const opinionFrom = article > 0 ? Math.min(bodyText.length, htmlToText(raw.slice(0, article)).trim().length) : 0;
  const notesOf = (ps: readonly ParsedPage[]) => ps.flatMap((p) => p.footnoteIds.map((id) => footnotes.get(id)).filter((t): t is string => !!t));
  const text = [bodyText, ...notesOf(pages)].filter(Boolean).join("\n");
  const opinions = [...raw.matchAll(/<article\b[^>]*>/gi)].map((m) => {
    const type = /\bdata-type="([^"]*)"/i.exec(m[0])?.[1] ?? "";
    const concurs = /concur/i.test(type);
    const dissents = /dissent/i.test(type);
    return { raw: m.index, at: Math.min(bodyText.length, htmlToText(raw.slice(0, m.index)).trim().length), kind: concurs && dissents ? ("mixed" as const) : dissents ? ("dissent" as const) : concurs ? ("concurrence" as const) : ("court" as const) };
  });
  const firstOther = opinions.find((o) => o.kind !== "court");
  // A page that a separate opinion begins on may carry either's notes: they are not taken for the court's.
  let read = 0;
  const courtPages = !firstOther ? pages : pages.filter((p) => (read += p.body.length) <= firstOther.raw);
  const notesAt = Math.min(text.length, bodyText.length + 1);
  const courtNotes = notesOf(courtPages).join("\n");
  if (!text) return fail("unavailable", "CAP returned an empty opinion");

  const value: OpinionText = {
    sourceId: `cap:${meta.id}`,
    sourceLabel: "Caselaw Access Project",
    url,
    text,
    pages: pages.map((p) => ({ page: p.page, text: pageText(p, footnotes) })),
    layout: pages.map((p) => layoutOf(p, footnotes)),
    ...(opinionFrom > 0 ? { opinionFrom } : {}),
    ...(firstOther ? { separate: { opinions: opinions.map(({ at, kind }) => ({ at, kind })), notesAt, otherNotesAt: Math.min(text.length, notesAt + courtNotes.length) } } : {}),
    truncated: false,
  };
  return ok(value);
}

const SEPARATE_LABEL = {
  concurrence: "[Concurring opinion, not the opinion of the court]",
  dissent: "[Dissenting opinion, not the opinion of the court]",
  mixed: "[Opinion concurring in part or dissenting in part, not the opinion of the court]",
} as const;

/**
 * An opinion to read: without the reporter's head matter, the court's own words and notes first, and each separate
 * opinion under a line that says it is not the court's (the same line our own copy of the opinions carries).
 */
export function opinionToRead(o: Pick<OpinionText, "text" | "opinionFrom" | "separate">): string {
  const from = o.opinionFrom ?? 0;
  const s = o.separate;
  if (!s || s.opinions.length === 0) return o.text.slice(from);
  // All the court's parts come before the first label, so a later one (on rehearing) is never read as a dissent's.
  const court = [o.text.slice(from, Math.max(from, s.opinions[0]!.at)).trim()];
  const others: string[] = [];
  s.opinions.forEach((x, i) => {
    const words = o.text.slice(x.at, s.opinions[i + 1]?.at ?? s.notesAt).trim();
    if (x.kind === "court") court.push(words);
    else others.push(SEPARATE_LABEL[x.kind], words);
  });
  return [...court, o.text.slice(s.notesAt, s.otherNotesAt).trim(), ...others, o.text.slice(s.otherNotesAt).trim()].filter(Boolean).join("\n\n");
}

/**
 * The opinion of a case known by its citations ("93 N.Y.2d 508", parallel ones included), from CAP's static files:
 * no request limit, and the text keeps its printed pages. Each citation in a reporter CAP publishes is tried in
 * turn; the first that names exactly one case starting on that page is read. `year` (the year the case was
 * decided, when known) must match CAP's, so a citation that lands on another case is never read as this one.
 * `not_found` when CAP holds none of them (a newer case, a reporter it does not publish).
 */
export async function getCapOpinionByCitations(
  citations: readonly string[],
  deps: SourceDeps,
  opts: { year?: string } = {},
): Promise<SourceResult<OpinionText>> {
  for (const cite of citations) {
    const m = /^(\d+)\s+(.+?)\s+(\d+)$/.exec(cite.replace(/\s+/g, " ").trim());
    if (!m || !reporterIsInCap(m[2]!, m[1]!)) continue;
    const meta = await findCapCase(m[2]!, m[1]!, Number(m[3]), deps);
    if (!meta.ok) continue;
    const year = /^\d{4}/.exec(meta.value.decisionDate)?.[0];
    if (opts.year && year && opts.year !== year) continue;
    const opinion = await getCapOpinion(meta.value, deps);
    if (opinion.ok) return opinion;
  }
  return fail("not_found", "CAP holds no opinion for these citations");
}
