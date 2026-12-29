import { pausedUntil, type MessageRow, type Quiet } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { connection } from "next/server";
import { call, rows, tryAsMember } from "@/server/sql";
import { authorsOf } from "@/server/messages/history";
import { lately } from "@/server/messages/known";
import { QUIET } from "@/server/messages/prefs";
import { MESSAGE_COLUMNS } from "@/server/messages/rows";
import { readsMark } from "@/server/messages/sidebar";
import { upkeep } from "@/server/messages/upkeep";
import { isId } from "@/server/messages/write";
import { getViewerOrNull, type Viewer } from "@/server/viewer";

/*
 * Messages' live stream, as server-sent events. One per tab. Every tick it reads, as the viewer (row-level security
 * through private.can_read_channel), what changed since its cursor:
 *
 * - `message`: a full row for an open conversation (`channel`, or several with commas between), posted, edited,
 *   deleted, reacted to, pinned or replied to, or whose task changed, with its people's names;
 * - `activity`: something the sidebar and the badges count: a new message in another conversation the viewer is in, a
 *   reply in a thread, one that mentions them or is in a thread they follow wherever it is, a reaction to what they
 *   wrote; and when they're added to a channel, taken out of one, or start or stop managing one;
 * - `closed`: the open conversations that aren't the viewer's to read anymore, once;
 * - `reminder`: which of the viewer's reminders are due, when that changes. What they say is server/messages/notices.ts;
 * - `read`: a mark of what the viewer has read, when that changes: in another window of theirs, as often as not;
 * - `typing`: who is typing in the open channel (the viewer aside), when that changes;
 * - `presence`: who in the firm is active, their statuses and whose notifications are paused, when that changes.
 *
 * It also sends the viewer's own scheduled messages that are due, every few seconds (hosted, pg_cron does too), and
 * sees to Messages' upkeep now and then.
 *
 * Each event's `id` is the cursor (the newest change sent), so a reconnect resumes with Last-Event-ID and misses
 * nothing. Reads overlap by a few seconds, because a change stamped before an earlier commit can land after it, and
 * a row already sent isn't sent twice. The stream ends after four and a half minutes; EventSource reconnects.
 */

const TICK_MS = 700;
const LIFETIME_MS = 270_000;
const OVERLAP_MS = 5_000;
const FIRST_LOOK_BACK_MS = 20_000;
const PAGE = 500;
const TYPING_FRESH_S = 6;
const PRESENCE_FRESH_S = 90;
const SEND_DUE_MS = 10_000;
/** How often it looks for what changes without a message: a linked task, which conversations are the viewer's, and what they've read. */
const SLOW_MS = 2_000;
/** How many conversations one stream brings in full: the Threads view follows those of its threads. */
const MAX_OPEN = 30;
/** And how many it says have closed. */
const MAX_WATCHED = 200;

type Change = Pick<MessageRow, "id" | "channelId" | "authorId" | "createdAt" | "editedAt" | "deletedAt"> & { changedAt: string; reply: boolean; /** The viewer's badges count it. */ counts: boolean };

const changesSince = (q: Queryable, viewer: Viewer, since: string) =>
  rows<Change>(
    q,
    `select m.id, m.channel_id as "channelId", m.author_id as "authorId", m.created_at as "createdAt",
            m.edited_at as "editedAt", m.deleted_at as "deletedAt", m.changed_at as "changedAt",
            m.thread_parent_id is not null and not m.also_in_channel as reply,
            exists (select 1 from public.channel_members cm where cm.channel_id = m.channel_id and cm.user_id = $3)
              or exists (select 1 from public.message_mentions x where x.message_id = m.id and x.member_id = $3)
              or exists (select 1 from public.thread_follows f where f.parent_id = m.thread_parent_id and f.user_id = $3 and f.following) as counts
     from public.channel_messages m
     where m.workspace_id = $1 and m.changed_at > $2::timestamptz
     order by m.changed_at, m.id
     limit ${PAGE}`,
    [viewer.firm.id, since, viewer.id],
  );

/** Which of these messages, the viewer's own, someone else reacted to since. */
const reactedTo = (q: Queryable, viewer: Viewer, ids: string[], since: string) =>
  rows<{ id: string; channelId: string }>(
    q,
    `select distinct r.message_id as id, m.channel_id as "channelId" from public.message_reactions r join public.channel_messages m on m.id = r.message_id
     where r.message_id = any($1::uuid[]) and r.user_id <> $2 and r.created_at > $3::timestamptz`,
    [ids, viewer.id, since],
  );

/** The open conversations' messages whose task changed since. */
const withChangedTasks = (q: Queryable, channels: string[], since: string) =>
  rows<{ id: string; at: string }>(
    q,
    `select l.message_id as id, max(t.updated_at) as at from public.message_tasks l join public.tasks t on t.id = l.task_id
     where l.channel_id = any($1::uuid[]) and t.updated_at > $2::timestamptz group by l.message_id`,
    [channels, since],
  );

const dueReminders = (q: Queryable, viewer: Viewer) =>
  rows<{ id: string; at: string }>(
    q,
    `select s.message_id as id, s.remind_at as at from public.saved_messages s
     where s.user_id = $1 and s.workspace_id = $2 and s.state = 'in_progress' and s.remind_at between now() - interval '1 day' and now()
     order by s.remind_at, s.message_id`,
    [viewer.id, viewer.firm.id],
  );

const typingIn = (q: Queryable, viewer: Viewer, channel: string) =>
  rows<{ id: string; name: string }>(
    q,
    `select t.user_id as id, coalesce(nullif(p.display_name, ''), p.email) as name
     from public.channel_typing t left join public.profiles p on p.id = t.user_id
     where t.channel_id = $1 and t.user_id <> $2 and t.at > now() - make_interval(secs => $3)
     order by t.at`,
    [channel, viewer.id, TYPING_FRESH_S],
  );

/** Which of the open conversations the viewer can't read anymore: they were taken out of it, or walled off, or it went into another. */
const closedOf = (q: Queryable, channels: string[]) =>
  rows<{ id: string }>(q, "select x.id from unnest($1::uuid[]) x (id) where not exists (select 1 from public.channels c where c.id = x.id)", [channels]);

/** Everyone in the firm: active while a tab of theirs is in use, unless they said they're away; a status until it clears; and until when they're not notified. */
async function presenceIn(q: Queryable, viewer: Viewer) {
  const people = await rows<{ id: string; state: "active" | "away"; quiet: Quiet | null }>(
    q,
    `select wm.user_id as id, case when mp.state = 'active' and mp.seen_at > now() - make_interval(secs => $2) then 'active' else 'away' end as state,
            st.away, case when st.clears_at is null or st.clears_at > now() then st.emoji end as emoji,
            case when st.clears_at is null or st.clears_at > now() then st.text end as text, case when st.clears_at > now() then st.clears_at end as "clearsAt",
            case when st.user_id is not null then ${QUIET} end as quiet
     from public.workspace_members wm
     left join public.member_presence mp on mp.workspace_id = wm.workspace_id and mp.user_id = wm.user_id
     left join public.member_status st on st.workspace_id = wm.workspace_id and st.user_id = wm.user_id
     where wm.workspace_id = $1
     order by wm.user_id`,
    [viewer.firm.id, PRESENCE_FRESH_S],
  );
  const now = new Date();
  return people.map(({ quiet, ...p }) => ({ ...p, pausedUntil: quiet ? pausedUntil(quiet, now, viewer.firm.timezone) : null }));
}

export async function GET(request: Request) {
  await connection();
  const viewer = await getViewerOrNull();
  if (!viewer) return new Response(null, { status: 401 });
  const url = new URL(request.url);
  const watched = (url.searchParams.get("channel") ?? "").split(",").filter(isId).slice(0, MAX_WATCHED);
  const channels = watched.slice(0, MAX_OPEN);
  const resume = request.headers.get("last-event-id") ?? url.searchParams.get("since");
  // A first connection starts a little before now, to cover the moments between the page reading its history and
  // this stream opening; a resumed one starts where the last left off, and never in the future.
  const now = Date.now();
  const resumeAt = resume ? Date.parse(resume) : Number.NaN;
  let cursor = new Date(Number.isNaN(resumeAt) ? now - FIRST_LOOK_BACK_MS : Math.min(resumeAt, now)).toISOString();
  // A full page of changes means more are waiting: the next read starts exactly where this one ended, or a burst
  // larger than a page inside the overlap would be read again and again.
  let full = false;

  const encoder = new TextEncoder();
  const sent = lately(OVERLAP_MS * 3);
  let typingKey = "";
  let presenceKey = "";
  let remindersKey = "";
  const started = Date.now();
  let lastDue = 0;
  let lastSlow = 0;
  /** The viewer's channels, as a mark that changes with them. */
  let mine: string | null = null;
  let readsKey: string | null = null;
  const closed = new Set<string>();
  /** Tasks changed after this are looked for: on their own clock, because a task changes without its message. */
  let tasksSince = cursor;

  // Whether anyone is still reading. A tab that goes away must end the loop at once: each open stream reads the
  // database every tick, and streams left running pile up until every page is slow.
  let open = true;
  const gone = () => {
    open = false;
  };
  request.signal.addEventListener("abort", gone, { once: true });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // A tab that went away closes the stream under us; stop writing instead of throwing.
      const write = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          open = false;
        }
      };
      const emit = (event: string, data: unknown, id?: string) =>
        write(`${id ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      emit("ready", { cursor }, cursor);
      while (open && !request.signal.aborted && Date.now() - started < LIFETIME_MS) {
        const since = new Date(Date.parse(cursor) - (full ? 0 : OVERLAP_MS)).toISOString();
        const due = Date.now() - lastDue > SEND_DUE_MS;
        if (due) {
          lastDue = Date.now();
          await tryAsMember(viewer.id, (q) => q.query("select public.message_send_due()"));
          upkeep();
        }
        const slow = Date.now() - lastSlow > SLOW_MS;
        if (slow) lastSlow = Date.now();
        const r = await tryAsMember(viewer.id, async (q) => {
          const changes = await changesSince(q, viewer, since);
          const own = changes.filter((c) => c.authorId === viewer.id && !c.deletedAt && !sent.has(`${c.id}@${c.changedAt}`)).map((c) => c.id);
          const reactions = own.length ? await reactedTo(q, viewer, own, since) : [];
          const taskChanges = slow && channels.length ? await withChangedTasks(q, channels, new Date(Date.parse(tasksSince) - OVERLAP_MS).toISOString()) : [];
          // Only the open conversations' messages carry their words, reactions, pins and files.
          const fresh = new Set(changes.filter((c) => channels.includes(c.channelId) && !sent.has(`${c.id}@${c.changedAt}`)).map((c) => c.id));
          for (const t of taskChanges) if (!sent.has(`task:${t.id}@${t.at}`)) fresh.add(t.id);
          const shown = fresh.size ? await rows<MessageRow>(q, `select ${MESSAGE_COLUMNS} from public.channel_messages m where m.id = any($1::uuid[])`, [[...fresh]]) : [];
          const people = await authorsOf(q, shown);
          const typing = channels.length === 1 ? await typingIn(q, viewer, channels[0]!) : [];
          const reminders = due ? await dueReminders(q, viewer) : null;
          const gone = slow && watched.length ? await closedOf(q, watched) : [];
          const mark = slow ? await call<string>(q, "private.my_channels_mark($1)", [viewer.firm.id]) : null;
          const reads = slow ? await readsMark(q, viewer) : null;
          return { changes, reactions, taskChanges, messages: new Map(shown.map((m) => [m.id, m])), people, typing, reminders, gone, mark, reads, presence: await presenceIn(q, viewer) };
        });
        if (!open || request.signal.aborted) break;
        if (!r.error) {
          const { changes, reactions, taskChanges, messages, people, typing, reminders, gone, mark, reads, presence } = r.data;
          full = changes.length >= PAGE;
          const activity = new Set<string>();
          for (const c of changes) {
            if (Date.parse(c.changedAt) > Date.parse(cursor)) cursor = new Date(c.changedAt).toISOString();
            if (!sent.meet(`${c.id}@${c.changedAt}`)) continue;
            const message = messages.get(c.id);
            const here = channels.includes(c.channelId);
            if (here && message) emit("message", { message, people }, cursor);
            const news = c.counts && c.authorId !== viewer.id && !c.editedAt && !c.deletedAt && Date.parse(c.createdAt) >= Date.parse(since);
            if (news && (!here || c.reply)) activity.add(c.channelId);
          }
          for (const x of reactions) activity.add(x.channelId);
          for (const t of taskChanges) {
            if (Date.parse(t.at) > Date.parse(tasksSince)) tasksSince = new Date(t.at).toISOString();
            const message = messages.get(t.id);
            if (sent.meet(`task:${t.id}@${t.at}`) && message) emit("message", { message, people });
          }
          const moved = mark !== null && mine !== null && mark !== mine;
          if (mark !== null) mine = mark;
          if (activity.size || moved) emit("activity", { channels: [...activity] }, cursor);
          if (reads !== null && reads !== readsKey) {
            readsKey = reads;
            emit("read", { mark: reads });
          }
          const newly = gone.filter((c) => !closed.has(c.id)).map((c) => c.id);
          for (const id of newly) closed.add(id);
          if (newly.length) emit("closed", { channels: newly });
          const rk = JSON.stringify(reminders ?? []);
          if (reminders?.length && rk !== remindersKey) emit("reminder", { reminders });
          if (reminders) remindersKey = rk;
          const tk = JSON.stringify(typing);
          if (tk !== typingKey) {
            typingKey = tk;
            emit("typing", { people: typing });
          }
          const pk = JSON.stringify(presence);
          if (pk !== presenceKey) {
            presenceKey = pk;
            emit("presence", { people: presence });
          }
          sent.forget();
        }
        write(": tick\n\n");
        await new Promise((resolve) => setTimeout(resolve, TICK_MS));
      }
      if (open) {
        open = false;
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      }
    },
    cancel() {
      // The tab closed the stream: the loop ends before its next read.
      gone();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
