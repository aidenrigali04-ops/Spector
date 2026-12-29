import "server-only";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { DOC_ROLES, isDocRole, type DocRole } from "@/components/docs/roles";
import { onlyViews } from "@/server/crm/view-only";
import { rows, tryAsMember, type DbError } from "@/server/sql";

/*
 * Who may do what with a document, as the signed-in person (the route handler at /api/docs/[id]/shares). The
 * database decides (supabase/migrations/20261224005740_document_shares.sql): a share says what someone who can
 * already open the document may do there, and the document's general access says it for everyone else. Sharing
 * never opens a wall, so the people offered are only those who can open the document.
 */

export type { DocRole };

/** A member of the firm, as the Share dialog names them. */
export interface SharePerson {
  id: string;
  name: string;
}

export interface SharesView {
  owner: SharePerson;
  /** Those with a share of their own, by name. */
  people: (SharePerson & { role: DocRole })[];
  /** What everyone else who can open it may do. */
  general: DocRole;
  /** What the signed-in person may do. */
  you: DocRole;
  /** Who can open the document and has no share yet: the people Add people offers, by name. */
  candidates: SharePerson[];
}

export type SharesFailure =
  "missing" | "removed" | "invalid" | "read_only" | "owner" | "cant_open" | "off" | "failed";
export type SharesResult = { shares: SharesView } | { error: SharesFailure };

/** Each failure's HTTP status, for the route handler. */
export const SHARES_STATUS: Record<SharesFailure, number> = {
  missing: 404,
  removed: 410,
  invalid: 400,
  read_only: 403,
  owner: 409,
  cant_open: 409,
  off: 503,
  failed: 500,
};

const Id = z.uuid();
const Role = z.enum(DOC_ROLES);

export const ShareOp = z.discriminatedUnion("op", [
  /** Gives someone a role; null takes their share away (they have the general access again). */
  z.object({ op: z.literal("share"), person: Id, role: Role.nullable() }),
  /** What everyone without a share may do. */
  z.object({ op: z.literal("general"), role: Role }),
]);
export type ShareOp = z.infer<typeof ShareOp>;

const NAME = "coalesce(nullif(btrim(p.display_name), ''), p.email, 'Former member')";

const isRole = isDocRole;

/** The document's sharing as this person may read it; null when the document isn't theirs to open. */
async function sharesOf(q: Queryable, doc: string): Promise<SharesView | null> {
  const [d] = await rows<{
    workspace_id: string;
    owner_id: string;
    owner_name: string;
    general_role: string;
    you: string | null;
  }>(
    q,
    `select d.workspace_id, d.owner_id, ${NAME} as owner_name, d.general_role,
            private.document_role_of((select auth.uid()), d.id) as you
     from public.documents d left join public.profiles p on p.id = d.owner_id
     where d.id = $1`,
    [doc],
  );
  if (!d) return null;
  const people = await rows<{ id: string; name: string; role: string }>(
    q,
    `select s.user_id as id, ${NAME} as name, s.role
     from public.document_shares s left join public.profiles p on p.id = s.user_id
     where s.document_id = $1
     order by lower(${NAME}), s.user_id`,
    [doc],
  );
  const candidates = await rows<SharePerson>(
    q,
    `select m.user_id as id, ${NAME} as name
     from public.workspace_members m left join public.profiles p on p.id = m.user_id
     where m.workspace_id = $1 and m.user_id <> $2
       and not exists (select 1 from public.document_shares s where s.document_id = $3 and s.user_id = m.user_id)
       and private.document_visible_to(m.user_id, $3)
     order by lower(${NAME}), m.user_id`,
    [d.workspace_id, d.owner_id, doc],
  );
  return {
    owner: { id: d.owner_id, name: d.owner_name },
    people: people
      .filter((r) => isRole(r.role))
      .map((r) => ({ id: r.id, name: r.name, role: r.role as DocRole })),
    general: isRole(d.general_role) ? d.general_role : "editor",
    you: isRole(d.you) ? d.you : "viewer",
    candidates,
  };
}

const SHARES_MISSING = new Set(["42883", "42P01", "42703"]);

function sharesError(error: DbError): { error: SharesFailure } {
  if (SHARES_MISSING.has(error.code ?? "")) return { error: "off" };
  if (error.code === "P0002") return { error: "missing" };
  if (onlyViews(error)) return { error: "read_only" };
  if (error.code === "P0001") {
    if (error.message === "removed") return { error: "removed" };
    if (error.message === "read_only") return { error: "read_only" };
    if (error.message === "owner") return { error: "owner" };
    if (error.message === "cant_open") return { error: "cant_open" };
  }
  if (error.code === "22023" || error.code === "22P02" || error.code === "23514")
    return { error: "invalid" };
  console.error("[spector] Could not share a document", error);
  return { error: "failed" };
}

/** Document `id`'s sharing, as the signed-in member reads it. */
export async function readShares(id: string, member: { userId: string }): Promise<SharesResult> {
  if (!Id.safeParse(id).success) return { error: "missing" };
  const { data, error } = await tryAsMember(member.userId, (q) => sharesOf(q, id));
  if (error) return sharesError(error);
  return data ? { shares: data } : { error: "missing" };
}

/** Changes who may do what, then answers the sharing as it is now, in one transaction. */
export async function changeShares(
  id: string,
  input: unknown,
  member: { userId: string },
): Promise<SharesResult> {
  if (!Id.safeParse(id).success) return { error: "missing" };
  const op = ShareOp.safeParse(input);
  if (!op.success) return { error: "invalid" };
  const { data, error } = await tryAsMember(member.userId, async (q) => {
    // Each returns nothing (void): asked for plainly, not as JSON.
    if (op.data.op === "share")
      await q.query("select public.document_share($1, $2, $3)", [id, op.data.person, op.data.role]);
    else await q.query("select public.document_general_access($1, $2)", [id, op.data.role]);
    return sharesOf(q, id);
  });
  if (error) return sharesError(error);
  return data ? { shares: data } : { error: "missing" };
}

/**
 * What the signed-in person may do with a document, for the editor as it opens. Editor while sharing isn't in this
 * database yet (a deploy waiting for its migration): every document was everyone's to edit before it.
 */
export async function roleOn(q: Queryable, id: string): Promise<DocRole> {
  // Asked first, apart: a statement naming a function the database hasn't got fails as it's read.
  const [found] = await rows<{ ready: boolean }>(
    q,
    "select to_regprocedure('private.document_role_of(uuid,uuid)') is not null as ready",
  );
  if (!found?.ready) return "editor";
  const [r] = await rows<{ role: string | null }>(
    q,
    "select private.document_role_of((select auth.uid()), $1) as role",
    [id],
  );
  return isRole(r?.role) ? r.role : "viewer";
}
