import "server-only";
import { exactTime } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { filingLabel, type DocFiling } from "@/components/docs/filing";
import { tryAsViewer, row, rows } from "@/server/sql";
import { ROLE_LABELS, type FirmRole } from "@/server/viewer";
import {
  docsSearchPattern,
  docTime,
  previewColumns,
  previewOf,
  UUID,
  type DocsReader,
  type PreviewBlocks,
  type PreviewLine,
} from "./queries";

/*
 * What smart chips read (Task 12), as the signed-in person: the @ menu's search, and what a chip to a document
 * or a colleague shows in the preview. Row-level security and the matter walls decide, so a client, matter or
 * document behind a wall is never offered, and a chip to one reads exactly as a chip to one that was deleted or
 * never was. Chips to clients and matters open main's own previews (/api/crm/…), which read the same way.
 */

/** The most the menu offers of each kind. */
export const MENTION_LIMIT = 5;

/** What's typed after the @, as the route takes it: trimmed, at most 80 characters. */
export const MentionQuery = z.string().trim().max(80);

/** The kinds the menu searches; dates are the browser's own. */
export type MentionRecordKind = "person" | "client" | "matter" | "document";

/** One of the menu's options: what the chip will say, and a line about it. */
export interface MentionOption {
  id: string;
  label: string;
  detail: string | null;
}

export type MentionResults = Record<MentionRecordKind, MentionOption[]>;

/** What a document chip opens: the document, where it's filed, whose it is, when it changed and how it starts. */
export interface DocumentChip {
  id: string;
  title: string;
  filing: DocFiling;
  owner: string | null;
  /** The time today ("10:42 AM"), the date before ("Dec 2"). */
  when: string;
  /** "Dec 2, 2026, 10:42 AM", for a tooltip. */
  exact: string;
  lines: PreviewLine[];
}

/** What a colleague's chip opens. */
export interface MemberChip {
  id: string;
  name: string;
  email: string | null;
  title: string | null;
  role: string;
}

/** A name folded as the database folds it, as SQL on `column`. */
const folded = (column: string) => `private.fold(coalesce(${column}, ''))`;

/** The colleague's name as the firm sees it: their display name, or their email. */
const MEMBER_NAME = "coalesce(nullif(btrim(p.display_name), ''), p.email)";

/**
 * The menu's options for what was typed: the firm's members whose name, or one of its words, starts with it (as
 * notes' @ finds them), you first, then by name; and the clients, matters and documents whose name holds it (case
 * and accent blind), those that start with it first, then the most recent. With nothing typed, each kind's first
 * five in that order. Never a deleted client or matter, a document in the trash, or anything behind a wall.
 */
export async function searchMentionsOn(
  q: Queryable,
  reader: DocsReader,
  text: string,
): Promise<MentionResults> {
  const pattern = docsSearchPattern(text);
  // The pattern is "%term%": "term%" is a name that starts with it, "% term%" one of whose words does.
  const starts = pattern ? pattern.slice(1) : null;
  const word = pattern ? `% ${pattern.slice(1)}` : null;
  const firm = reader.firm.id;
  const limit = MENTION_LIMIT;

  const people = await rows<{
    id: string;
    name: string | null;
    title: string | null;
    role: string;
  }>(
    q,
    `select m.user_id as id, ${MEMBER_NAME} as name, p.title, m.role::text as role
     from public.workspace_members m left join public.profiles p on p.id = m.user_id
     where m.workspace_id = $1 ${starts ? `and (${folded(MEMBER_NAME)} ilike $3 or ${folded(MEMBER_NAME)} ilike $4)` : ""}
     order by m.user_id = $2 desc, ${folded(MEMBER_NAME)}, m.user_id
     limit ${limit}`,
    starts ? [firm, reader.id, starts, word] : [firm, reader.id],
  );

  const clients = await rows<{ id: string; name: string }>(
    q,
    `select id, name from public.clients
     where workspace_id = $1 and deleted_at is null ${pattern ? "and search_text ilike $2" : ""}
     order by ${starts ? "name_folded ilike $3 desc," : ""} updated_at desc, id
     limit ${limit}`,
    pattern ? [firm, pattern, starts] : [firm],
  );

  const matters = await rows<{ id: string; number: string; name: string; client_name: string }>(
    q,
    `select m.id, m.number, m.name, c.name as client_name
     from public.matters m join public.clients c on c.id = m.client_id and c.workspace_id = m.workspace_id
     where m.workspace_id = $1 and m.deleted_at is null and c.deleted_at is null
       ${pattern ? "and (m.search_text ilike $2 or c.name_folded ilike $2)" : ""}
     order by ${starts ? "(m.name_folded ilike $3 or m.number ilike $3) desc," : ""} m.updated_at desc, m.id
     limit ${limit}`,
    pattern ? [firm, pattern, starts] : [firm],
  );

  const documents = await rows<{
    id: string;
    title: string | null;
    client_id: string;
    client_name: string | null;
    matter_id: string | null;
    matter_number: string | null;
    matter_title: string | null;
  }>(
    q,
    `select id, title, client_id, client_name, matter_id, matter_number, matter_title
     from public.document_index
     where workspace_id = $1 and deleted_at is null ${pattern ? `and ${folded("title")} ilike $2` : ""}
     order by ${starts ? `${folded("title")} ilike $3 desc,` : ""} updated_at desc, id
     limit ${limit}`,
    pattern ? [firm, pattern, starts] : [firm],
  );

  return {
    person: people.map((p) => ({
      id: p.id,
      label: p.name || "Former member",
      detail: p.title || ROLE_LABELS[p.role as FirmRole] || null,
    })),
    client: clients.map((c) => ({ id: c.id, label: c.name, detail: null })),
    matter: matters.map((m) => ({
      id: m.id,
      label: m.name,
      detail: `${m.number} · ${m.client_name}`,
    })),
    document: documents.map((d) => ({
      id: d.id,
      label: d.title || "Untitled document",
      detail: filingLabel({
        client: { id: d.client_id, name: d.client_name ?? "" },
        matter: d.matter_id
          ? { id: d.matter_id, number: d.matter_number ?? "", title: d.matter_title ?? "" }
          : null,
      }),
    })),
  };
}

export async function searchMentions(text: string) {
  return tryAsViewer((q, viewer) => searchMentionsOn(q, viewer, text));
}

/**
 * A live document of the reader's firm, as its chip's preview shows it; null for one in the trash, behind a wall,
 * another firm's, or that isn't there.
 */
export async function documentChipOn(
  q: Queryable,
  reader: DocsReader,
  id: string,
): Promise<DocumentChip | null> {
  if (!UUID.test(id)) return null;
  const r = await row<
    {
      id: string;
      title: string | null;
      client_id: string;
      client_name: string | null;
      matter_id: string | null;
      matter_number: string | null;
      matter_title: string | null;
      owner_name: string | null;
      updated_at: string;
    } & PreviewBlocks
  >(
    q,
    `select i.id, i.title, i.client_id, i.client_name, i.matter_id, i.matter_number, i.matter_title, i.owner_name,
            i.updated_at, ${previewColumns("d")}
     from public.document_index i
     join public.documents d on d.id = i.id and d.workspace_id = i.workspace_id
     where i.workspace_id = $1 and i.id = $2 and i.deleted_at is null`,
    [reader.firm.id, id],
  );
  if (!r) return null;
  const at = new Date(r.updated_at);
  const zone = reader.firm.timezone;
  return {
    id: r.id,
    title: r.title || "Untitled document",
    filing: {
      client: { id: r.client_id, name: r.client_name ?? "" },
      matter: r.matter_id
        ? { id: r.matter_id, number: r.matter_number ?? "", title: r.matter_title ?? "" }
        : null,
    },
    owner: r.owner_name,
    when: docTime(at, new Date(), zone),
    exact: exactTime(at, zone),
    lines: previewOf(r),
  };
}

/** A member of the reader's firm, as their chip's preview shows them; null for anyone who isn't one. */
export async function memberChipOn(
  q: Queryable,
  reader: DocsReader,
  id: string,
): Promise<MemberChip | null> {
  if (!UUID.test(id)) return null;
  const r = await row<{
    id: string;
    name: string | null;
    email: string | null;
    title: string | null;
    role: string;
  }>(
    q,
    `select m.user_id as id, ${MEMBER_NAME} as name, p.email, p.title, m.role::text as role
     from public.workspace_members m left join public.profiles p on p.id = m.user_id
     where m.workspace_id = $1 and m.user_id = $2`,
    [reader.firm.id, id],
  );
  if (!r) return null;
  return {
    id: r.id,
    name: r.name || "Former member",
    email: r.email,
    title: r.title,
    role: ROLE_LABELS[r.role as FirmRole] ?? r.role,
  };
}
