import "server-only";
import { createHash } from "node:crypto";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { zonedParts } from "@spector/core";
import { channelLine, textOf, type MessageRow } from "@spector/core/messages";
import { firmDbFromEnv } from "@/lib/db";
import { messageFileStore, type MessageFileStore } from "@/lib/message-file-storage";
import { row, rows, tryAsViewer } from "@/server/sql";
import { recordsIn } from "./chips";
import { NAME } from "./names";
import { filesCsv, matterLabel, transcriptHtml, transcriptJson, type Exported, type ExportedFile, type ExportedMessage } from "./transcript";
import { refusal } from "./write";

/*
 * A matter's channel as a ZIP, for discovery: everything said in it and every file sent, with edits, deletions and
 * who made them. It's read as whoever asks, an owner or admin who can open the matter, and the audit log has it
 * before the first byte leaves.
 */

/** fflate writes the plain ZIP format, which holds 4 GB and 65,535 files. */
const MOST_BYTES = 3.9e9;
const MOST_FILES = 60_000;

type StoredFile = Omit<ExportedFile, "path" | "sha256"> & { stored: string };

export type MatterExport = { ok: true; name: string; messages: number; files: number; zip: ReadableStream<Uint8Array> } | { ok: false; error: string };

export async function exportMatter(matterId: string): Promise<MatterExport> {
  const read = await tryAsViewer(async (q, viewer) => {
    // First, because it refuses whoever may not export.
    const files = await rows<StoredFile>(
      q,
      `select f.id, f.message_id as "messageId", f.name, f.mime, f.size::float8 as size, ${NAME} as by, f.created_at as at, f.storage_path as stored
       from public.message_export_files($1) f left join public.profiles p on p.id = f.uploaded_by order by f.created_at, f.id`,
      [matterId],
    );
    const matter = await row<Exported["matter"]>(q, "select m.id, m.name, m.number from public.matters m where m.id = $1 and m.workspace_id = $2", [matterId, viewer.firm.id]);
    const channel = await row<Omit<Exported["channel"], "people"> & { days: number | null }>(
      q,
      `select c.id, c.name, c.topic, c.description, c.created_at as "createdAt", c.archived_at as "archivedAt",
              (select r.days from public.retention_rules r where r.workspace_id = c.workspace_id and r.scope = private.retention_scope(c.kind)) as days
       from public.channels c where c.matter_id = $1`,
      [matterId],
    );
    if (!matter || !channel) return null;
    const people = await rows<{ name: string }>(q, `select ${NAME} as name from public.channel_members cm left join public.profiles p on p.id = cm.user_id where cm.channel_id = $1 order by 1`, [channel.id]);
    const holds = await rows<Exported["holds"][number]>(
      q,
      `select h.reason, h.placed_at as "placedAt", (select ${NAME} from public.profiles p where p.id = h.placed_by) as "placedBy",
              h.released_at as "releasedAt", (select ${NAME} from public.profiles p where p.id = h.released_by) as "releasedBy"
       from public.matter_holds h where h.matter_id = $1 order by h.placed_at`,
      [matterId],
    );
    // One statement, so every message is as it was at one moment.
    const found = await rows<ExportedMessage & { authorKind: MessageRow["authorKind"]; by: string | null }>(
      q,
      `select m.id, m.created_at as at, m.kind, m.author_kind as "authorKind", (select ${NAME} from public.profiles p where p.id = (m.body->>'by')::uuid) as by,
              m.author_id as "authorId", case when m.author_id is null then 'Spector' else ${NAME} end as author,
              m.body_text as text, m.body, ${recordsIn("m.body")} as records, m.thread_parent_id as "threadParentId", m.also_in_channel as "alsoInChannel",
              m.edited_at as "editedAt", m.deleted_at as "deletedAt",
              case when m.deleted_by is not null then coalesce((select ${NAME} from public.profiles p where p.id = m.deleted_by), 'Former member') end as "deletedBy",
              coalesce((select json_agg(json_build_object('text', e.body_text, 'body', e.body, 'records', ${recordsIn("e.body")}, 'until', e.replaced_at, 'by', ${NAME}, 'reason', e.reason) order by e.replaced_at, e.id)
                from public.message_edits e left join public.profiles p on p.id = e.replaced_by where e.message_id = m.id), '[]'::json) as earlier,
              coalesce((select json_agg(json_build_object('emoji', r.emoji, 'by', ${NAME}, 'at', r.created_at) order by r.created_at, r.user_id)
                from public.message_reactions r left join public.profiles p on p.id = r.user_id where r.message_id = m.id), '[]'::json) as reactions,
              (select json_build_object('by', (select ${NAME} from public.profiles p where p.id = k.pinned_by), 'at', k.pinned_at) from public.message_pins k where k.message_id = m.id) as pinned
       from public.channel_messages m left join public.profiles p on p.id = m.author_id
       where m.channel_id = $1 order by m.created_at, m.id`,
      [channel.id],
    );
    const messages = found.map(({ authorKind, by, ...m }): ExportedMessage => {
      // A record is named as whoever exports it may read it.
      const read = <T extends Pick<ExportedMessage, "text" | "body" | "records">>(v: T): T => ({ ...v, text: textOf({ ...v, bodyText: v.text }) });
      if (m.kind === "message") return { ...read(m), earlier: m.earlier.map(read) };
      // What the channel says about itself reads as it does there: "Sam Reyes was added by Dana Okafor".
      const names = new Map([[m.authorId, m.author], [m.body.by, by]].filter((p): p is [string, string] => Boolean(p[0] && p[1])));
      const line = channelLine([{ ...m, authorKind, bodyText: m.text }], names, "");
      return { ...m, text: line.who ? `${line.who} ${line.text}` : line.text };
    });
    const { days, ...rest } = channel;
    const exported: Exported = {
      at: new Date().toISOString(),
      by: viewer.name,
      firm: viewer.firm.name,
      timeZone: viewer.firm.timezone,
      matter,
      channel: { ...rest, people: people.map((p) => p.name) },
      holds,
      days,
      messages,
    };
    return { exported, files, viewer };
  });
  if (read.error) return { ok: false, error: refusal(read.error) };
  if (!read.data) return { ok: false, error: "That matter isn't open to you." };
  const { exported, files, viewer } = read.data;
  if (files.length > MOST_FILES || files.reduce((n, f) => n + f.size, 0) > MOST_BYTES) return { ok: false, error: "This channel's files come to more than 4 GB, which is more than an export can hold." };

  const said = exported.messages.filter((m) => m.kind === "message").length;
  const db = (await firmDbFromEnv())!;
  await db.asServer((q) =>
    q.query("select private.audit($1, 'messages.exported', $2, 'matter', $3, $4::jsonb, $5)", [
      viewer.firm.id,
      `Exported the messages of ${matterLabel(exported.matter)}`,
      exported.matter.id,
      JSON.stringify({ messages: said, files: files.length }),
      viewer.id,
    ]),
  );
  return {
    ok: true,
    name: `${plain(exported.matter.name)} messages ${zonedParts(new Date(exported.at), exported.timeZone).date}.zip`,
    messages: said,
    files: files.length,
    zip: streamOf(zipped(entriesOf(exported, files, messageFileStore()))),
  };
}

/** A name as a file can have it, on any system. Cut between characters: half an emoji can't go in an address. */
const plain = (name: string) => [...name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "")].slice(0, 100).join("") || "File";

/** "0001 Lease (final).pdf": in the order they were sent, no two the same. */
export function exportPath(name: string, index: number): string {
  const end = /(?<=[^.])\.[\p{L}\p{N}]{1,10}$/u.exec(name)?.[0] ?? "";
  return `files/${String(index + 1).padStart(4, "0")} ${plain(name.slice(0, name.length - end.length))}${end}`;
}

interface Entry {
  name: string;
  data: Uint8Array;
  at: string;
  /** Files are mostly packed already; text packs well. */
  pack: boolean;
}

/** The files first, one in memory at a time: the pages about them can then say which couldn't be read. */
async function* entriesOf(x: Exported, files: readonly StoredFile[], store: MessageFileStore | null): AsyncGenerator<Entry> {
  const listed: ExportedFile[] = [];
  for (const [i, { stored, ...f }] of files.entries()) {
    const data = store ? await store.read(stored).catch(() => store.read(stored)).catch(() => null) : null;
    const path = exportPath(f.name, i);
    if (data) yield { name: path, data, at: f.at, pack: false };
    listed.push({ ...f, path: data ? path : null, size: data?.length ?? f.size, sha256: data ? createHash("sha256").update(data).digest("hex") : null });
  }
  const text = (name: string, s: string): Entry => ({ name, data: new TextEncoder().encode(s), at: x.at, pack: true });
  yield text("transcript.html", transcriptHtml(x, listed));
  yield text("messages.json", transcriptJson(x, listed));
  yield text("files.csv", filesCsv(listed, new Set(x.messages.filter((m) => m.deletedAt).map((m) => m.id))));
}

/** The entries as a ZIP's bytes, as they come. */
async function* zipped(entries: AsyncIterable<Entry>): AsyncGenerator<Uint8Array> {
  let out: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failed = error;
    else out.push(chunk);
  });
  const ready = () => {
    if (failed) throw failed;
    const done = out;
    out = [];
    return done;
  };
  for await (const { name, data, at, pack } of entries) {
    const file = pack ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    file.mtime = at;
    zip.add(file);
    file.push(data, true);
    yield* ready();
  }
  zip.end();
  yield* ready();
}

/** Read as fast as the browser takes it. A failure breaks the download off, so half a file never looks whole. */
function streamOf(parts: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await parts.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await parts.return(undefined);
    },
  });
}
