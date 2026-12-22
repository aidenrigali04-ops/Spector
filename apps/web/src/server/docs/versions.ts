import "server-only";
import type { DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { call, rows, tryAsMember, type DbError } from "@/server/sql";

/*
 * A document's version history, as the signed-in person (the route handlers at /api/docs/[id]/versions). The
 * database keeps the versions (supabase/migrations/20261224005640_document_versions.sql): each stretch of one
 * person's editing is one version, as Google Docs groups them, and a document behind a wall answers as a missing
 * one does. Restoring a version is the editor saving its text, so it isn't here.
 */

/** One version, newest first in a list: who made it, when, and its name if it has one. */
export interface VersionView {
  id: string;
  name: string | null;
  /** Null for a version Spector made itself (a document made before versions were kept, by no one signed in). */
  authorName: string | null;
  startedAt: string;
  savedAt: string;
  title: string;
}

export type VersionsFailure = "missing" | "removed" | "invalid" | "off" | "failed";
export type VersionsResult = { versions: VersionView[]; named?: string } | { error: VersionsFailure };
export type VersionResult = { version: VersionView & { content: DocJSON } } | { error: VersionsFailure };

/** Each failure's HTTP status, for the route handlers. */
export const VERSIONS_STATUS: Record<VersionsFailure, number> = {
  missing: 404,
  removed: 410,
  invalid: 400,
  off: 503,
  failed: 500,
};

/** The most versions a list holds: the newest. */
export const MAX_LISTED_VERSIONS = 500;

const Id = z.string().uuid();
const Name = z.string().max(100);
export const VersionOp = z.discriminatedUnion("op", [
  // A version's name; empty takes it off.
  z.object({ op: z.literal("name"), version: Id, name: Name }),
  // File > Version history > Name current version.
  z.object({ op: z.literal("name_current"), name: Name.trim().min(1) }),
  // Before a restore: the newest version is kept apart from the next save.
  z.object({ op: z.literal("seal") }),
]);
export type VersionOp = z.infer<typeof VersionOp>;

interface VersionRow {
  id: string;
  name: string | null;
  author_name: string | null;
  author_id: string | null;
  started_at: string;
  saved_at: string;
  title: string;
}

/** Someone no longer in the firm's directory still made what they made. */
const NO_NAME = "Former member";

const SELECT = `select v.id, v.name, v.author_id, coalesce(nullif(p.display_name, ''), p.email) as author_name,
                       v.started_at, v.saved_at, v.title
                from public.document_versions v
                left join public.profiles p on p.id = v.author_id`;

const view = (r: VersionRow): VersionView => ({
  id: r.id,
  name: r.name,
  authorName: r.author_id ? (r.author_name ?? NO_NAME) : null,
  startedAt: new Date(r.started_at).toISOString(),
  savedAt: new Date(r.saved_at).toISOString(),
  title: r.title,
});

/** Whether this person can read the document (in the trash or not). */
async function readable(q: Queryable, doc: string): Promise<boolean> {
  return (await rows<{ id: string }>(q, "select id from public.documents where id = $1", [doc])).length > 0;
}

/** The document's versions, newest first, as this person may read them; null when the document isn't theirs. */
async function versionsOf(q: Queryable, doc: string): Promise<VersionView[] | null> {
  if (!(await readable(q, doc))) return null;
  const found = await rows<VersionRow>(
    q,
    `${SELECT} where v.document_id = $1 order by v.saved_at desc, v.started_at desc limit ${MAX_LISTED_VERSIONS}`,
    [doc],
  );
  return found.map(view);
}

const VERSIONS_MISSING = new Set(["42883", "42P01"]);

function versionsError(error: DbError): { error: VersionsFailure } {
  if (VERSIONS_MISSING.has(error.code ?? "")) return { error: "off" };
  if (error.code === "P0002") return { error: "missing" };
  if (error.code === "P0001" && error.message === "removed") return { error: "removed" };
  if (error.code === "23514" || error.code === "22023" || error.code === "22P02") return { error: "invalid" };
  console.error("[spector] Could not keep a document's versions", error);
  return { error: "failed" };
}

/** Document `id`'s versions, as the signed-in member reads them. */
export async function listVersions(id: string, member: { userId: string }): Promise<VersionsResult> {
  if (!Id.safeParse(id).success) return { error: "missing" };
  const { data, error } = await tryAsMember(member.userId, (q) => versionsOf(q, id));
  if (error) return versionsError(error);
  return data ? { versions: data } : { error: "missing" };
}

/** One version of document `id`, with its text. */
export async function readVersion(id: string, version: string, member: { userId: string }): Promise<VersionResult> {
  if (!Id.safeParse(id).success || !Id.safeParse(version).success) return { error: "missing" };
  const { data, error } = await tryAsMember(member.userId, async (q) => {
    const [found] = await rows<VersionRow & { content: DocJSON }>(
      q,
      `${SELECT.replace("v.title", "v.title, v.content")} where v.document_id = $1 and v.id = $2`,
      [id, version],
    );
    return found ?? null;
  });
  if (error) return versionsError(error);
  return data ? { version: { ...view(data), content: data.content } } : { error: "missing" };
}

/**
 * Names a version, or the current one, or seals the newest, then answers the versions (named: the one named or
 * sealed), in one transaction.
 */
export async function changeVersions(id: string, input: unknown, member: { userId: string }): Promise<VersionsResult> {
  const op = VersionOp.safeParse(input);
  if (!Id.safeParse(id).success) return { error: "missing" };
  if (!op.success) return { error: "invalid" };
  const { data, error } = await tryAsMember(member.userId, async (q) => {
    let named: string;
    if (op.data.op === "name") {
      // Only a version of this document: another's answers as missing.
      const [own] = await rows<{ id: string }>(
        q,
        "select id from public.document_versions where id = $1 and document_id = $2",
        [op.data.version, id],
      );
      if (!own) return null;
      await call<boolean>(q, "public.document_version_name($1, $2)", [op.data.version, op.data.name]);
      named = op.data.version;
    } else if (op.data.op === "name_current") {
      named = await call<string>(q, "public.document_version_name_current($1, $2)", [id, op.data.name]);
    } else {
      named = await call<string>(q, "public.document_version_seal($1)", [id]);
    }
    return { versions: (await versionsOf(q, id)) ?? [], named };
  });
  if (error) return versionsError(error);
  return data ?? { error: "missing" };
}
