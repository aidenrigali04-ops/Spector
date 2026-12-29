import "server-only";
import {
  ANCHOR_CONTEXT,
  COMMENT_REACTIONS,
  MAX_COMMENT_LENGTH,
  MAX_COMMENT_QUOTE,
  type CommentAnchor,
  type CommentReaction,
} from "@spector/core/docs";
import { mentionsIn } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { onlyViews, theyOnlyView } from "@/server/crm/view-only";
import { call, rows, tryAsMember, type DbError } from "@/server/sql";

/*
 * A document's comments, as the signed-in person (the route handler at /api/docs/[id]/comments). The database
 * decides, behind the matter walls (supabase/migrations/20261224004340_document_comments.sql): a document behind
 * one answers as a missing one does. Every answer is the document's threads as they are now, so the editor
 * shows what the database kept after each change.
 */

/** People react to a comment with one of the picker's emoji: how many, whether this person did, and who. */
export interface CommentReactionView {
  emoji: CommentReaction;
  count: number;
  mine: boolean;
  names: string[];
}

export interface CommentView {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  reactions: CommentReactionView[];
}

/**
 * A thread: its first comment, what it's on, whether it's resolved, who it's assigned to (Assign to makes them a
 * task), and its replies in order.
 */
export interface ThreadView extends CommentView {
  anchor: CommentAnchor;
  resolvedAt: string | null;
  resolvedByName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  replies: CommentView[];
}

/** A member of the firm, as the @ list offers them and a comment's text names them. */
export interface CommentMember {
  id: string;
  name: string;
  /** Whether they can open this document: only they can be assigned a comment on it. */
  reads: boolean;
}

export type CommentsResult =
  | { threads: ThreadView[]; members: CommentMember[]; made?: string }
  | { error: "missing" | "removed" | "locked" | "too_many" | "read_only" | "cant_work" | "invalid" | "off" | "failed" };

const Id = z.string().uuid();
const Body = z
  .string()
  .transform((s) => s.trim())
  .pipe(z.string().min(1).max(MAX_COMMENT_LENGTH));
const Offset = z.number().int().min(0).max(999_999_999);
export const Anchor = z
  .object({
    quote: z.string().min(1).max(MAX_COMMENT_QUOTE),
    prefix: z.string().max(ANCHOR_CONTEXT),
    suffix: z.string().max(ANCHOR_CONTEXT),
    from: Offset,
    to: Offset,
  })
  .refine((a) => a.to > a.from);

export const CommentOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), anchor: Anchor, body: Body, assignee: Id.optional() }),
  z.object({ op: z.literal("reply"), comment: Id, body: Body }),
  z.object({ op: z.literal("edit"), comment: Id, body: Body }),
  z.object({ op: z.literal("delete"), comment: Id }),
  z.object({ op: z.literal("resolve"), comment: Id, resolved: z.boolean() }),
  z.object({
    op: z.literal("react"),
    comment: Id,
    emoji: z.enum(COMMENT_REACTIONS),
    reacted: z.boolean(),
  }),
  z.object({
    op: z.literal("reanchor"),
    anchors: z.array(z.object({ id: Id, anchor: Anchor })).max(1000),
  }),
]);
export type CommentOp = z.infer<typeof CommentOp>;

interface CommentRow {
  id: string;
  thread_id: string | null;
  author_id: string;
  author_name: string | null;
  body: string;
  anchor: CommentAnchor | null;
  resolved_at: string | null;
  resolved_by_name: string | null;
  assignee_id: string | null;
  assignee_name: string | null;
  edited_at: string | null;
  created_at: string;
}

interface ReactionRow {
  comment_id: string;
  emoji: CommentReaction;
  user_id: string;
  name: string | null;
}

/** Someone no longer in the firm's directory still wrote what they wrote. */
const NO_NAME = "Former member";

/** The document's threads as this person may read them; null when the document isn't theirs to read. */
async function threadsOf(q: Queryable, doc: string, me: string): Promise<ThreadView[] | null> {
  const found = await rows<{ id: string }>(q, "select id from public.documents where id = $1", [
    doc,
  ]);
  if (!found.length) return null;
  const comments = await rows<CommentRow>(
    q,
    `select c.id, c.thread_id, c.author_id, p.display_name as author_name, c.body, c.anchor, c.resolved_at,
            rp.display_name as resolved_by_name, c.assignee_id, ap.display_name as assignee_name,
            c.edited_at, c.created_at
     from public.document_comments c
     left join public.profiles p on p.id = c.author_id
     left join public.profiles rp on rp.id = c.resolved_by
     left join public.profiles ap on ap.id = c.assignee_id
     where c.document_id = $1
     order by c.created_at, c.id`,
    [doc],
  );
  const reactions = await rows<ReactionRow>(
    q,
    `select r.comment_id, r.emoji, r.user_id, p.display_name as name
     from public.document_comment_reactions r
     join public.document_comments c on c.id = r.comment_id
     left join public.profiles p on p.id = r.user_id
     where c.document_id = $1
     order by r.created_at, r.user_id`,
    [doc],
  );
  const byComment = new Map<string, CommentReactionView[]>();
  for (const r of reactions) {
    const list = byComment.get(r.comment_id) ?? [];
    let view = list.find((x) => x.emoji === r.emoji);
    if (!view) {
      view = { emoji: r.emoji, count: 0, mine: false, names: [] };
      list.push(view);
    }
    view.count += 1;
    view.mine ||= r.user_id === me;
    view.names.push(r.name ?? NO_NAME);
    byComment.set(r.comment_id, list);
  }
  const order = (list: CommentReactionView[]) =>
    list.sort((a, b) => COMMENT_REACTIONS.indexOf(a.emoji) - COMMENT_REACTIONS.indexOf(b.emoji));
  const view = (c: CommentRow): CommentView => ({
    id: c.id,
    authorId: c.author_id,
    authorName: c.author_name ?? NO_NAME,
    body: c.body,
    createdAt: c.created_at,
    editedAt: c.edited_at,
    reactions: order(byComment.get(c.id) ?? []),
  });
  const threads = new Map<string, ThreadView>();
  for (const c of comments)
    if (!c.thread_id && c.anchor)
      threads.set(c.id, {
        ...view(c),
        anchor: c.anchor,
        resolvedAt: c.resolved_at,
        resolvedByName: c.resolved_at ? (c.resolved_by_name ?? NO_NAME) : null,
        assigneeId: c.assignee_id,
        assigneeName: c.assignee_id ? (c.assignee_name ?? NO_NAME) : null,
        replies: [],
      });
  for (const c of comments) if (c.thread_id) threads.get(c.thread_id)?.replies.push(view(c));
  return [...threads.values()];
}

/** The firm's members, by name: whom a comment on `doc` can mention. Empty when the document isn't theirs to read. */
async function membersOf(q: Queryable, doc: string): Promise<CommentMember[]> {
  const found = await rows<{ id: string; name: string | null; reads: boolean }>(
    q,
    `select m.user_id as id, coalesce(nullif(p.display_name, ''), p.email) as name,
            private.document_visible_to(m.user_id, d.id) as reads
     from public.documents d
     join public.workspace_members m on m.workspace_id = d.workspace_id
     left join public.profiles p on p.id = m.user_id
     where d.id = $1`,
    [doc],
  );
  return found
    .filter((m): m is CommentMember => Boolean(m.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Does one change, as the database's functions do it; the id of what it made, if it made something. */
async function apply(q: Queryable, doc: string, op: CommentOp): Promise<string | undefined> {
  // Whom a comment mentions is read from its text, against the firm's members, as M1's notes do.
  const named = async (body: string) => mentionsIn(body, await membersOf(q, doc));
  switch (op.op) {
    case "add":
      return call<string>(q, "public.document_comment_add($1, $2::jsonb, $3, $4::uuid[], $5)", [
        doc,
        JSON.stringify(op.anchor),
        op.body,
        await named(op.body),
        op.assignee ?? null,
      ]);
    case "reply":
      await sameDocument(q, doc, op.comment);
      return call<string>(q, "public.document_comment_reply($1, $2, $3::uuid[])", [
        op.comment,
        op.body,
        await named(op.body),
      ]);
    case "edit":
      await sameDocument(q, doc, op.comment);
      await call(q, "public.document_comment_edit($1, $2, $3::uuid[])", [
        op.comment,
        op.body,
        await named(op.body),
      ]);
      return;
    case "delete":
      await sameDocument(q, doc, op.comment);
      await call(q, "public.document_comment_delete($1)", [op.comment]);
      return;
    case "resolve":
      await sameDocument(q, doc, op.comment);
      await call(q, "public.document_comment_resolve($1, $2)", [op.comment, op.resolved]);
      return;
    case "react":
      await sameDocument(q, doc, op.comment);
      await call(q, "public.document_comment_react($1, $2, $3)", [
        op.comment,
        op.emoji,
        op.reacted,
      ]);
      return;
    case "reanchor":
      await call(q, "public.document_comments_reanchor($1, $2::jsonb)", [
        doc,
        JSON.stringify(op.anchors),
      ]);
      return;
  }
}

/** A comment of another document, or none this person may read, is missing here. */
async function sameDocument(q: Queryable, doc: string, comment: string): Promise<void> {
  const found = await rows<{ id: string }>(
    q,
    "select id from public.document_comments where id = $1 and document_id = $2",
    [comment, doc],
  );
  if (!found.length) throw Object.assign(new Error("not_found"), { code: "P0002" });
}

/** Deploy window: the comments' tables, columns or functions aren't in this database yet. */
const COMMENTS_MISSING = new Set(["42883", "42P01", "42703"]);

function commentsError(error: DbError): CommentsResult {
  if (COMMENTS_MISSING.has(error.code ?? "")) return { error: "off" };
  if (error.code === "P0002") return { error: "missing" };
  if (error.code === "P0001" && error.message === "removed") return { error: "removed" };
  if (error.code === "P0001" && error.message === "locked") return { error: "locked" };
  if (error.code === "P0001" && error.message === "too_many") return { error: "too_many" };
  if (error.code === "P0001" && (error.message === "not_mentioned" || error.message === "not_reader"))
    return { error: "invalid" };
  if ((error.code === "P0001" && error.message === "read_only") || onlyViews(error)) return { error: "read_only" };
  if (theyOnlyView(error)) return { error: "cant_work" };
  if (error.code === "23514" || error.code === "22023" || error.code === "22P02")
    return { error: "invalid" };
  console.error("[spector] Could not keep a document's comments", error);
  return { error: "failed" };
}

/** Document `id`'s threads, as the signed-in member reads them. */
export async function listComments(
  id: string,
  member: { userId: string },
): Promise<CommentsResult> {
  if (!Id.safeParse(id).success) return { error: "missing" };
  const { data, error } = await tryAsMember(member.userId, async (q) => {
    const threads = await threadsOf(q, id, member.userId);
    return threads ? { threads, members: await membersOf(q, id) } : null;
  });
  if (error) return commentsError(error);
  return data ?? { error: "missing" };
}

/** Does `input` (a CommentOp, as sent) to document `id`'s comments, then answers its threads, in one transaction. */
export async function changeComments(
  id: string,
  input: unknown,
  member: { userId: string },
): Promise<CommentsResult> {
  const op = CommentOp.safeParse(input);
  if (!Id.safeParse(id).success) return { error: "missing" };
  if (!op.success) return { error: "invalid" };
  const { data, error } = await tryAsMember(member.userId, async (q) => {
    const made = await apply(q, id, op.data);
    const threads = await threadsOf(q, id, member.userId);
    return { threads: threads ?? [], members: await membersOf(q, id), made };
  });
  if (error) return commentsError(error);
  return data.made ? data : { threads: data.threads, members: data.members };
}
