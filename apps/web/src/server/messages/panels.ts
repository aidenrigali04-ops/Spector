import "server-only";
import type { MentionPick, MessageFile, MessageRow, Typed } from "@spector/core/messages";
import { aiFeatureOn } from "@/lib/ai-features";
import { asViewer, row, rows } from "@/server/sql";
import { chipsIn, withNames, type Chips } from "./chips";
import { authorsOf, type Author } from "./history";
import { NAME, whereOf } from "./names";
import { MESSAGE_COLUMNS } from "./rows";

/*
 * What the composer, a conversation's Files and Pins tabs, and Drafts & sent read, all as the signed-in member:
 * row-level security (private.can_read_channel) decides every row, so nothing here outlives someone's removal.
 */

export interface Person extends MentionPick {
  /** Their email, when someone else has the same name. */
  hint: string | null;
}

export interface ComposerData {
  /** Who @ offers: a private conversation's members, or the firm's. */
  people: Person[];
  draft: Typed | null;
  /** Whether Spector can be asked here, with @Spector. */
  spector?: boolean;
  /** Whether it can catch someone up on what's new here. */
  catchUp?: boolean;
  /** Whether it can find what's still to be done here. */
  tasks?: boolean;
}

export async function composerData(channelId: string): Promise<ComposerData> {
  return asViewer(async (q, viewer) => {
    const people = await rows<Person>(
      q,
      `select wm.user_id as id, ${NAME} as label, case when count(*) over (partition by ${NAME}) > 1 then p.email end as hint
       from public.workspace_members wm
       join public.channels c on c.id = $1 and c.workspace_id = wm.workspace_id
       left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $2
         and (c.kind not in ('private', 'dm', 'group_dm')
              or exists (select 1 from public.channel_members cm where cm.channel_id = c.id and cm.user_id = wm.user_id))
       order by wm.user_id = $3, 2, 3`,
      [channelId, viewer.firm.id, viewer.id],
    );
    // A thread's draft is read with the thread.
    const draft = await row<Typed>(q, "select d.text, d.mentions from public.message_drafts d where d.channel_id = $1 and d.user_id = $2 and d.thread_parent_id is null", [channelId, viewer.id]);
    return { people, draft, spector: aiFeatureOn(process.env, "messages-read"), catchUp: aiFeatureOn(process.env, "messages-catch-up"), tasks: aiFeatureOn(process.env, "messages-tasks") };
  });
}

export interface PinnedPage {
  messages: MessageRow[];
  authors: Author[];
}

export async function pinnedIn(channelId: string): Promise<PinnedPage> {
  return asViewer(async (q, viewer) => {
    const messages = await rows<MessageRow>(
      q,
      `select ${MESSAGE_COLUMNS} from public.message_pins k join public.channel_messages m on m.id = k.message_id
       where k.channel_id = $1 and k.workspace_id = $2 order by k.pinned_at desc limit 100`,
      [channelId, viewer.firm.id],
    );
    return { messages, authors: await authorsOf(q, messages) };
  });
}

export interface SharedFile extends MessageFile {
  messageId: string;
  by: string;
  at: string;
}

export async function filesIn(channelId: string): Promise<SharedFile[]> {
  return asViewer((q, viewer) =>
    rows<SharedFile>(
      q,
      `select f.id, f.name, f.mime, f.size::int as size, f.width, f.height, f.message_id as "messageId", ${NAME} as by, m.created_at as at
       from public.message_files f
       join public.channel_messages m on m.id = f.message_id
       left join public.profiles p on p.id = f.uploaded_by
       where f.channel_id = $1 and f.workspace_id = $2 order by m.created_at desc, f.id limit 200`,
      [channelId, viewer.firm.id],
    ),
  );
}

export interface FileThere extends SharedFile {
  channelId: string;
  /** The conversation as the viewer sees it. */
  where: string;
}

export interface FilesPage {
  files: FileThere[];
  more: boolean;
}

const FILES = 50;

/** The files in the conversations the viewer is in, the latest first, a page at a time. */
export async function filesForYou(after: { at: string; id: string } | null): Promise<FilesPage> {
  return asViewer(async (q, viewer) => {
    const found = await rows<FileThere>(
      q,
      `select f.id, f.name, f.mime, f.size::int as size, f.width, f.height, f.message_id as "messageId", f.channel_id as "channelId",
              ${whereOf("$1")} as where, ${NAME} as by, m.created_at as at
       from public.message_files f
       join public.channel_messages m on m.id = f.message_id
       join public.channels c on c.id = f.channel_id
       join public.channel_members cm on cm.channel_id = f.channel_id and cm.user_id = $1
       left join public.profiles p on p.id = f.uploaded_by
       where f.workspace_id = $2 and m.deleted_at is null and ($3::timestamptz is null or (m.created_at, f.id) < ($3::timestamptz, $4::uuid))
       order by m.created_at desc, f.id desc limit ${FILES + 1}`,
      [viewer.id, viewer.firm.id, after?.at ?? null, after?.id ?? null],
    );
    return { files: found.slice(0, FILES), more: found.length > FILES };
  });
}

export interface Outgoing {
  id: string;
  /** Null when the conversation isn't open to them anymore. */
  channelId: string | null;
  /** The thread it's in, when the conversation doesn't show it. */
  threadId: string | null;
  where: string;
  text: string;
  at: string;
  failure: string | null;
}

/** What conversations are called, as the viewer sees them, by id. One that isn't open to them isn't there. */
export async function placeNames(ids: string[]): Promise<Record<string, string>> {
  return asViewer(async (q, viewer) => {
    const found = await rows<{ id: string; where: string }>(q, `select c.id, ${whereOf("$1")} as where from public.channels c where c.workspace_id = $2 and c.id = any($3::uuid[])`, [viewer.id, viewer.firm.id, ids]);
    return Object.fromEntries(found.map((c) => [c.id, c.where]));
  });
}

/** Drafts & sent: what the viewer hasn't sent, what waits for its time, and what they sent, newest first. */
export async function draftsAndSent(): Promise<{ drafts: Outgoing[]; scheduled: Outgoing[]; sent: Outgoing[] }> {
  return asViewer(async (q, viewer) => {
    const where = whereOf("$1");
    const drafts = await rows<Outgoing>(
      q,
      `select d.id, c.id as "channelId", d.thread_parent_id as "threadId", ${where} as where, d.text, d.updated_at as at, null as failure
       from public.message_drafts d join public.channels c on c.id = d.channel_id
       where d.user_id = $1 and d.workspace_id = $2 order by d.updated_at desc limit 100`,
      [viewer.id, viewer.firm.id],
    );
    // One for a conversation that has closed to them since stays on the list, to cancel or to learn it wasn't sent.
    const scheduled = await rows<Outgoing & { chips: Chips }>(
      q,
      `select s.id, c.id as "channelId", null as "threadId", case when c.id is null then 'A conversation no longer open to you' else ${where} end as where,
              s.body_text as text, ${chipsIn("s.body")} as chips, s.send_at as at, s.failure
       from public.scheduled_messages s left join public.channels c on c.id = s.channel_id
       where s.author_id = $1 and s.workspace_id = $2 and s.sent_at is null and s.canceled_at is null order by s.send_at limit 100`,
      [viewer.id, viewer.firm.id],
    );
    const sent = await rows<Outgoing & { chips: Chips }>(
      q,
      `select m.id, c.id as "channelId", case when not m.also_in_channel then m.thread_parent_id end as "threadId", ${where} as where, m.body_text as text, ${chipsIn("m.body")} as chips, m.created_at as at, null as failure
       from public.channel_messages m join public.channels c on c.id = m.channel_id
       where m.author_id = $1 and m.workspace_id = $2 and m.kind = 'message' and m.deleted_at is null
       order by m.created_at desc limit 50`,
      [viewer.id, viewer.firm.id],
    );
    return { drafts, scheduled: scheduled.map(withNames), sent: sent.map(withNames) };
  });
}
