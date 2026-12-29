import "server-only";
import { calendarDaysBetween, exactTime, fold, yearDate } from "@spector/core";
import {
  bodyText,
  isTemplateCategory,
  clockTime,
  parsePageSetup,
  parseStyles,
  recentGroup,
  snippet,
  type DocJSON,
  type DocStyles,
  type DocsHomeQuery,
  type PageSetup,
  type RecentGroup,
  type TemplateCategory,
} from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import type { DocFiling } from "@/components/docs/filing";
import type { DocRole } from "@/components/docs/roles";
import { Where } from "@/server/crm/query";
import { roleOn } from "@/server/docs/shares";
import { asViewer, pgCode, row, rows } from "@/server/sql";

/*
 * What Docs' screens read, as the signed-in person: row-level security and the matter walls decide what they see,
 * so a document, client or matter behind a wall reads exactly as one that isn't there. Each read is a function of
 * the connection it runs on (`…On`), wrapped for the screens in `asViewer`.
 */

/** Who's reading, and the firm whose documents they read: the signed-in viewer has this shape. */
export interface DocsReader {
  id: string;
  firm: { id: string; timezone: string };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A removed document comes back for this long; after that it reads as gone, as the trash says. */
const RESTORABLE_MS = 30 * 24 * 60 * 60 * 1000;

/** A document as the editor opens it. */
export interface EditorDoc {
  id: string;
  title: string;
  content: DocJSON;
  /** How many times it has been saved: a save names the revision it read. */
  revision: number;
  /** The attempt that saved that revision: an editor whose save of it never heard back knows it as its own. */
  saveId?: string | null;
  matter: { id: string; number: string; title: string } | null;
  client: { id: string; name: string };
  /** The signed-in person's own star. */
  starred: boolean;
  /** In the trash: it opens read-only, with Restore. */
  removed: boolean;
  /** Its paper, margins and Pageless (File > Page setup). */
  pageSetup: PageSetup;
  /**
   * The firm's default paragraph styles (null when it has none), for Paragraph styles > Options, and
   * whether this person may save them (owners and admins; the database refuses anyone else).
   */
  firmStyles: { styles: DocStyles | null; editable: boolean };
  /** What the signed-in person may do with it: edit, comment, or only read (server/docs/shares.ts). */
  role: DocRole;
}

/**
 * A document of the reader's firm, as the editor opens it: its text and revision, its page setup, where it's
 * filed, their star, whether it's in the trash, and the firm's default styles. Null for an address that isn't one, a document that never
 * existed, another firm's or one behind a wall (the database's walls decide), or one removed more than 30 days ago.
 */
export async function getDocumentOn(
  q: Queryable,
  reader: DocsReader,
  id: string,
): Promise<EditorDoc | null> {
  if (!UUID.test(id)) return null;
  const r = await row<{
    id: string;
    title: string;
    client_id: string;
    client_name: string;
    matter_id: string | null;
    matter_number: string | null;
    matter_title: string | null;
    starred: boolean;
    deleted_at: string | null;
    content: DocJSON;
    revision: number;
    save_id: string | null;
    page_setup: unknown;
    firm_styles_ready: boolean;
    firm_styles_editable: boolean;
  }>(
    q,
    `select i.id, i.title, i.client_id, i.client_name, i.matter_id, i.matter_number, i.matter_title, i.starred, i.deleted_at,
            d.content, d.revision, d.save_id, d.page_setup,
            to_regclass('public.document_style_defaults') is not null as firm_styles_ready,
            private.is_workspace_admin(i.workspace_id) as firm_styles_editable
     from public.document_index i
     join public.documents d on d.id = i.id and d.workspace_id = i.workspace_id
     where i.workspace_id = $1 and i.id = $2`,
    [reader.firm.id, id],
  );
  if (!r) return null;
  if (r.deleted_at && Date.now() - new Date(r.deleted_at).getTime() > RESTORABLE_MS) return null;
  return {
    id: r.id,
    title: r.title,
    content: r.content,
    revision: r.revision,
    saveId: r.save_id,
    pageSetup: parsePageSetup(r.page_setup),
    client: { id: r.client_id, name: r.client_name },
    matter: r.matter_id
      ? { id: r.matter_id, number: r.matter_number ?? "", title: r.matter_title ?? "" }
      : null,
    starred: r.starred,
    removed: r.deleted_at !== null,
    firmStyles: r.firm_styles_ready
      ? await firmStylesOn(q, reader.firm.id, r.firm_styles_editable === true)
      : stylesMissing(),
    role: await roleOn(q, r.id),
  };
}

/** Deploy window: the firm's default styles' table or functions aren't in this database yet. */
const STYLES_MISSING = new Set(["42P01", "42883"]);
let stylesMissingSaid = false;

/** No firm styles, so the document opens with Spector's; said once a server, not on every open. */
function stylesMissing(): EditorDoc["firmStyles"] {
  if (!stylesMissingSaid) {
    stylesMissingSaid = true;
    console.warn(
      "[spector] The firm's default styles aren't in this database yet: documents open with Spector's.",
    );
  }
  return { styles: null, editable: false };
}

/**
 * The firm's default styles. The read's last statement: should their table go missing under it, the error
 * ends a transaction with nothing left to run, and the document opens with Spector's.
 */
async function firmStylesOn(
  q: Queryable,
  firmId: string,
  editable: boolean,
): Promise<EditorDoc["firmStyles"]> {
  try {
    const s = await row<{ styles: unknown }>(
      q,
      "select s.styles from public.document_style_defaults s where s.workspace_id = $1",
      [firmId],
    );
    return { styles: s?.styles ? parseStyles(s.styles) : null, editable };
  } catch (err) {
    if (STYLES_MISSING.has(pgCode(err) ?? "")) return stylesMissing();
    throw err;
  }
}

/** The document, as the signed-in person reads it. One read per request, however many parts ask. */
export const getDocument = cache(async (id: string): Promise<EditorDoc | null> =>
  UUID.test(id) ? asViewer((q, viewer) => getDocumentOn(q, viewer, id)) : null,
);

/* ───────────────────────────── the Docs home ───────────────────────────── */

/** A line on a page's thumbnail: a heading or a line of text, cut short. */
export interface PreviewLine {
  heading: boolean;
  text: string;
}

/** One document in the home's recents. Times are worked out here, in the firm's time zone. */
export interface HomeDoc {
  id: string;
  title: string;
  filing: DocFiling;
  owner: { name: string; me: boolean };
  /** The reader starred it. Nobody else sees that. */
  starred: boolean;
  /** They can read it and not change it: shared with them so, or on a matter they were given to look at. */
  readOnly: boolean;
  /** The moment it's grouped, sorted and shown by: when I last opened it, or when it was last changed. */
  at: string;
  /** True when `at` is when it was last changed, though the list goes by when I last opened it (I never have). */
  modifiedInstead: boolean;
  /** Its recents group, or null when the list isn't grouped (a search, or sorted by title). */
  group: RecentGroup | null;
  /** The time today ("10:42 AM"), the date before ("Dec 2"). */
  when: string;
  /** "Dec 2, 2026, 10:42 AM", for a tooltip. */
  exact: string;
  /** With a search: the words around the match in its text. */
  snippet: string | null;
  /** In the grid: the top of its first page. */
  preview: PreviewLine[] | null;
}

export interface HomeTemplate {
  id: string;
  name: string;
  source: "firm" | "spector";
  preview: PreviewLine[];
  category: TemplateCategory;
  description: string;
  /** A firm template someone who isn't an admin saved, waiting for an admin; only they and the admins see it. */
  status: "pending" | "approved";
  /** Saved by the reader: theirs to remove. */
  mine: boolean;
}

/** The most the recents list shows at once; past it, the page says so. */
export const RECENT_LIMIT = 100;

/** How many blocks of a document's text a thumbnail reads, and how many lines it shows. */
const PREVIEW_BLOCKS = 4;
const PREVIEW_LINES = 12;
const PREVIEW_CHARS = 240;

/** The first blocks of a row's content (`alias.content`), as b0, b1…: read without reading the whole of it. */
export const previewColumns = (alias: string) =>
  Array.from(
    { length: PREVIEW_BLOCKS },
    (_, i) => `${alias}.content -> 'content' -> ${i} as b${i}`,
  ).join(", ");

export type PreviewBlocks = Partial<Record<`b${number}`, DocJSON | null>>;

/** The top of a document's first page, from its first blocks: a thumbnail's lines, and a chip's preview's. */
export function previewOf(row: PreviewBlocks): PreviewLine[] {
  const lines: PreviewLine[] = [];
  for (let i = 0; i < PREVIEW_BLOCKS && lines.length < PREVIEW_LINES; i++) {
    const block = row[`b${i}`];
    if (!block || typeof block !== "object") continue;
    const heading = block.type === "heading";
    const text = bodyText({ type: "doc", content: [block] }, { footnotes: false });
    for (const line of text.split("\n")) {
      if (line && lines.length < PREVIEW_LINES)
        lines.push({ heading, text: line.slice(0, PREVIEW_CHARS) });
    }
  }
  return lines;
}

/**
 * What a search looks for, as an ILIKE pattern that matches anywhere: folded (so "jose" finds "José"), its spaces
 * run together, at most 200 characters, with % and _ matching themselves. Null when there's nothing to look for.
 */
export function docsSearchPattern(q: string): string | null {
  const term = fold(q).replace(/\s+/g, " ").trim().slice(0, 200);
  if (!term) return null;
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * What the home's search reads, as SQL on the index: a document's folded title and text (stored folded), and its
 * client's name, matter's number and name, folded here by the same `private.fold` the CRM's search uses, so
 * "societe" finds "Société Générale" as the pattern is folded too.
 */
const SEARCHED = [
  "i.search_text",
  "private.fold(i.client_name)",
  "private.fold(i.matter_number)",
  "private.fold(i.matter_title)",
] as const;

/** A search shows the words around its match from at most this much of a document's text, not all of it. */
const SNIPPET_READS = 20_000;

type IndexRow = {
  id: string;
  title: string | null;
  client_id: string;
  client_name: string | null;
  matter_id: string | null;
  matter_number: string | null;
  matter_title: string | null;
  owner_id: string | null;
  owner_name: string | null;
  updated_at: string;
  my_last_opened_at: string | null;
  starred: boolean;
};

const INDEX_COLUMNS =
  "i.id, i.title, i.client_id, i.client_name, i.matter_id, i.matter_number, i.matter_title, i.owner_id, i.owner_name, i.updated_at, i.my_last_opened_at, i.starred";

/** Where a document is filed, from its index row's client and matter columns. */
export const filingOf = (
  r: Pick<IndexRow, "client_id" | "client_name" | "matter_id" | "matter_number" | "matter_title">,
): DocFiling => ({
  client: { id: r.client_id, name: r.client_name ?? "" },
  matter: r.matter_id
    ? { id: r.matter_id, number: r.matter_number ?? "", title: r.matter_title ?? "" }
    : null,
});

/** "10:42 AM" for a time today, "Dec 2" for a day before (with its year in another year), in the firm's zone. */
export function docTime(at: Date, now: Date, timeZone: string): string {
  return calendarDaysBetween(at, now, timeZone) !== 0
    ? yearDate(at, now, timeZone)
    : clockTime(at, timeZone);
}

/** Each sort's order. "Last opened by me" goes by when I last opened a document, or, for one I never have, by when it last changed. */
const RECENT_ORDER: Record<DocsHomeQuery["sort"], string> = {
  opened: "coalesce(i.my_last_opened_at, i.updated_at) desc, i.id",
  modified: "i.updated_at desc, i.id",
  // By title, as people read titles: the key folds case and accents and reads numbers by their value
  // ("Exhibit 2" before "Exhibit 10"), so the first 100 are the first 100 of them all.
  title: "i.title_key, i.id",
};

/**
 * Which of these documents the reader can't change. Most are theirs to edit, as nobody said otherwise, so a document's
 * role is asked only where somebody could have.
 */
async function readOnlyAmong(q: Queryable, reader: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const found = await rows<{ id: string }>(
    q,
    `select d.id from public.documents d
     where d.id = any($1::uuid[])
       and case
         when d.general_role = 'editor'
           and not exists (select 1 from public.document_shares s where s.document_id = d.id and s.user_id = $2)
           and not exists (select 1 from public.access_grants g where g.grantee_id = $2 and g.level = 'viewer' and g.revoked_at is null)
           then false
         else private.document_role_of($2, d.id) is distinct from 'editor' end`,
    [ids, reader],
  );
  return new Set(found.map((r) => r.id));
}

/**
 * The home's recents for the reader: the firm's documents (none from the trash), filtered, searched and sorted as
 * the address says, each with its group and its time in the firm's zone. `more` says there are more than the list
 * shows.
 */
export async function listRecentDocumentsOn(
  q: Queryable,
  reader: DocsReader,
  query: DocsHomeQuery,
): Promise<{ docs: HomeDoc[]; more: boolean }> {
  const pattern = docsSearchPattern(query.q);
  const grid = query.layout === "grid";
  const where = new Where();
  where.and(`i.workspace_id = ${where.p(reader.firm.id)}`).and("i.deleted_at is null");
  if (query.client) where.and(`i.client_id = ${where.p(query.client)}`);
  if (query.matter) where.and(`i.matter_id = ${where.p(query.matter)}`);
  if (query.owner === "me") where.and(`i.owner_id = ${where.p(reader.id)}`);
  else if (query.owner === "not-me") where.and(`i.owner_id <> ${where.p(reader.id)}`);
  if (query.starred) where.and("i.starred");
  if (pattern) {
    const like = where.p(pattern);
    where.and(SEARCHED.map((column) => `${column} ilike ${like}`).join(" or "));
  }
  // A search shows the words around the match; the grid, the top of each page.
  const extra = [
    pattern ? `left(d.body_text, ${SNIPPET_READS}) as body_text` : null,
    grid ? previewColumns("d") : null,
  ].filter(Boolean);
  const limit = where.p(RECENT_LIMIT + 1);
  let rowsOf = await rows<IndexRow & PreviewBlocks & { body_text?: string }>(
    q,
    `select ${[INDEX_COLUMNS, ...extra].join(", ")}
     from public.document_index i
     ${extra.length ? "join public.documents d on d.id = i.id and d.workspace_id = i.workspace_id" : ""}
     ${where}
     order by ${RECENT_ORDER[query.sort]}
     limit ${limit}`,
    where.params,
  );
  const more = rowsOf.length > RECENT_LIMIT;
  rowsOf = rowsOf.slice(0, RECENT_LIMIT);

  const locked = await readOnlyAmong(q, reader.id, rowsOf.map((r) => r.id));

  const now = new Date();
  const zone = reader.firm.timezone;
  const grouped = !query.q && query.sort !== "title";
  const docs = rowsOf.map((r): HomeDoc => {
    const opened = query.sort === "opened" ? r.my_last_opened_at : null;
    const at = new Date(opened ?? r.updated_at);
    return {
      id: r.id,
      title: r.title ?? "",
      filing: filingOf(r),
      owner: { name: r.owner_name ?? "", me: r.owner_id === reader.id },
      starred: r.starred,
      readOnly: locked.has(r.id),
      at: at.toISOString(),
      modifiedInstead: query.sort === "opened" && !opened,
      group: grouped ? recentGroup(at, now, zone) : null,
      when: docTime(at, now, zone),
      exact: exactTime(at, zone),
      snippet: pattern ? snippet(r.body_text ?? "", query.q) : null,
      preview: grid ? previewOf(r) : null,
    };
  });
  return { docs, more };
}

export async function listRecentDocuments(
  query: DocsHomeQuery,
): Promise<{ docs: HomeDoc[]; more: boolean }> {
  return asViewer((q, viewer) => listRecentDocumentsOn(q, viewer, query));
}

/**
 * The templates a document can start from: the firm's own and Spector's starters, the ones this firm has used most
 * first (counted from the documents the reader can see, so no other firm's use moves them), then by name. The strip
 * shows the first few; the gallery shows them all.
 */
export async function listTemplatesOn(q: Queryable, reader: DocsReader): Promise<HomeTemplate[]> {
  // The gallery's columns read through to_jsonb, so the home still loads in the minutes before their migration.
  const found = await rows<
    { id: string; name: string; source: string; category: string | null; description: string | null; status: string | null; created_by: string | null } & PreviewBlocks
  >(
    q,
    `select t.id, t.name, t.source, to_jsonb(t) ->> 'category' as category, to_jsonb(t) ->> 'description' as description,
            to_jsonb(t) ->> 'status' as status, to_jsonb(t) ->> 'created_by' as created_by, ${previewColumns("t")}
     from public.document_templates t
     left join public.document_template_uses u on u.template_id = t.id and u.workspace_id = $1
     where t.workspace_id is null or t.workspace_id = $1
     order by coalesce(u.uses, 0) desc, t.name, t.id`,
    [reader.firm.id],
  );
  return found.map((t) => ({
    id: t.id,
    name: t.name,
    source: t.source === "firm" ? "firm" : "spector",
    preview: previewOf(t),
    category: isTemplateCategory(t.category) ? t.category : "other",
    description: t.description ?? "",
    status: t.status === "pending" ? "pending" : "approved",
    mine: t.created_by === reader.id,
  }));
}

export async function listTemplates(): Promise<HomeTemplate[]> {
  return asViewer((q, viewer) => listTemplatesOn(q, viewer));
}

/** What the home's client and matter filters say: the names behind the ids in the address, as the reader sees them. */
export async function docsFilterLabelsOn(
  q: Queryable,
  reader: DocsReader,
  query: DocsHomeQuery,
): Promise<{ client: string | null; matter: string | null }> {
  const client = query.client
    ? await row<{ name: string }>(
        q,
        "select name from public.clients where workspace_id = $1 and id = $2",
        [reader.firm.id, query.client],
      )
    : null;
  const matter = query.matter
    ? await row<{ number: string; name: string }>(
        q,
        "select number, name from public.matters where workspace_id = $1 and id = $2",
        [reader.firm.id, query.matter],
      )
    : null;
  return {
    client: client?.name ?? null,
    matter: matter ? `${matter.number} · ${matter.name}` : null,
  };
}

export async function docsFilterLabels(
  query: DocsHomeQuery,
): Promise<{ client: string | null; matter: string | null }> {
  if (!query.client && !query.matter) return { client: null, matter: null };
  return asViewer((q, viewer) => docsFilterLabelsOn(q, viewer, query));
}

/** A client's matters, to file a document on one: its open and intake matters, and its closed ones marked. */
export interface FilingMatter {
  id: string;
  number: string;
  title: string;
  closed: boolean;
}

/**
 * A client of the reader's firm and its live matters (open and intake first, then the closed ones, each by
 * number), or null for one they can't see, that was deleted, or that isn't there.
 */
export async function clientMattersOn(
  q: Queryable,
  reader: DocsReader,
  clientId: string,
): Promise<{ client: { id: string; name: string }; matters: FilingMatter[] } | null> {
  if (!UUID.test(clientId)) return null;
  const client = await row<{ id: string; name: string }>(
    q,
    "select id, name from public.clients where workspace_id = $1 and id = $2 and deleted_at is null",
    [reader.firm.id, clientId],
  );
  if (!client) return null;
  const matters = await rows<FilingMatter>(
    q,
    `select id, number, name as title, status = 'closed' as closed
     from public.matters
     where workspace_id = $1 and client_id = $2 and deleted_at is null
     order by status = 'closed', number, id`,
    [reader.firm.id, clientId],
  );
  return { client: { id: client.id, name: client.name }, matters };
}

export async function clientMatters(
  clientId: string,
): Promise<{ client: { id: string; name: string }; matters: FilingMatter[] } | null> {
  if (!UUID.test(clientId)) return null;
  return asViewer((q, viewer) => clientMattersOn(q, viewer, clientId));
}

/** Whether the reader's firm has a client yet (one they can see): every document is filed under one. */
export async function firmHasClientsOn(q: Queryable, reader: DocsReader): Promise<boolean> {
  const found = await row<{ has: boolean }>(
    q,
    "select exists (select 1 from public.clients where workspace_id = $1 and deleted_at is null) as has",
    [reader.firm.id],
  );
  return found?.has ?? false;
}

export async function firmHasClients(): Promise<boolean> {
  return asViewer((q, viewer) => firmHasClientsOn(q, viewer));
}

/** One document in the trash, with who removed it and when it goes for good. */
export interface TrashDoc {
  id: string;
  title: string;
  filing: DocFiling;
  removedAt: string;
  removedByName: string | null;
  /** When it can no longer be restored. */
  purgeAt: string;
}

/** The most the trash lists at once. */
export const TRASH_LIMIT = 500;

/** The firm's documents removed in the last 30 days that the reader can see, newest first. */
export async function listTrashOn(q: Queryable, reader: DocsReader): Promise<TrashDoc[]> {
  const since = new Date(Date.now() - RESTORABLE_MS).toISOString();
  const found = await rows<
    Omit<IndexRow, "owner_id" | "owner_name" | "updated_at" | "my_last_opened_at" | "starred"> & {
      deleted_at: string;
      deleted_by_name: string | null;
    }
  >(
    q,
    `select id, title, client_id, client_name, matter_id, matter_number, matter_title, deleted_at, deleted_by_name
     from public.document_index
     where workspace_id = $1 and deleted_at is not null and deleted_at >= $2::timestamptz
     order by deleted_at desc, id
     limit ${TRASH_LIMIT}`,
    [reader.firm.id, since],
  );
  return found.map((r) => ({
    id: r.id,
    title: r.title ?? "",
    filing: filingOf(r),
    removedAt: new Date(r.deleted_at).toISOString(),
    removedByName: r.deleted_by_name,
    purgeAt: new Date(new Date(r.deleted_at).getTime() + RESTORABLE_MS).toISOString(),
  }));
}

export async function listTrash(): Promise<TrashDoc[]> {
  return asViewer((q, viewer) => listTrashOn(q, viewer));
}
