import type { MessageRow } from "@spector/core/messages";
import { connection } from "next/server";
import { rows, tryAsMember } from "@/server/sql";
import { authorsOf } from "@/server/messages/history";
import { messageColumns } from "@/server/messages/rows";
import { getViewerOrNull } from "@/server/viewer";

/*
 * Messages' live stream, as server-sent events. One per tab. Every tick it reads, as the viewer (row-level security
 * through private.can_read_channel), what changed since its cursor:
 *
 * - `message`: a full row for the open channel, posted, edited, deleted, reacted to or pinned, with its people's names;
 * - `activity`: the id of another conversation the viewer is in that has a new message (the sidebar reloads);
 * - `typing`: who is typing in the open channel (the viewer aside), when that changes;
 * - `presence`: who in the firm is active, when that changes.
 *
 * It also sends the viewer's own scheduled messages that are due, every few seconds (hosted, pg_cron does too).
 *
 * Each event's `id` is the cursor (the newest change sent), so a reconnect resumes with Last-Event-ID and misses
 * nothing. Reads overlap by a few seconds, because a change stamped before an earlier commit can land after it, and
 * a row already sent isn't sent twice. The stream ends after four and a half minutes; EventSource reconnects.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TICK_MS = 700;
const LIFETIME_MS = 270_000;
const OVERLAP_MS = 5_000;
const FIRST_LOOK_BACK_MS = 20_000;
const PAGE = 500;
const TYPING_FRESH_S = 6;
const PRESENCE_FRESH_S = 90;
const SEND_DUE_MS = 10_000;

type Change = Pick<MessageRow, "id" | "channelId" | "authorId" | "createdAt" | "editedAt" | "deletedAt"> & { changedAt: string; member: boolean };

export async function GET(request: Request) {
  await connection();
  const viewer = await getViewerOrNull();
  if (!viewer) return new Response(null, { status: 401 });
  const url = new URL(request.url);
  const asked = url.searchParams.get("channel");
  const channel = asked && UUID.test(asked) ? asked : null;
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
  const sent = new Map<string, number>();
  let typingKey = "";
  let presenceKey = "";
  const started = Date.now();
  let lastDue = 0;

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
        if (Date.now() - lastDue > SEND_DUE_MS) {
          lastDue = Date.now();
          await tryAsMember(viewer.id, (q) => q.query("select public.message_send_due()"));
        }
        const r = await tryAsMember(viewer.id, async (q) => {
          const changes = await rows<Change>(
            q,
            `select m.id, m.channel_id as "channelId", m.author_id as "authorId", m.created_at as "createdAt",
                    m.edited_at as "editedAt", m.deleted_at as "deletedAt", m.changed_at as "changedAt",
                    exists (select 1 from public.channel_members cm where cm.channel_id = m.channel_id and cm.user_id = $3) as member
             from public.channel_messages m
             where m.workspace_id = $1 and m.changed_at > $2::timestamptz
             order by m.changed_at, m.id
             limit ${PAGE}`,
            [viewer.firm.id, since, viewer.id],
          );
          // Only the open conversation's messages carry their words, reactions, pins and files.
          const fresh = changes.filter((c) => c.channelId === channel && !sent.has(`${c.id}@${c.changedAt}`)).map((c) => c.id);
          const shown = fresh.length ? await rows<MessageRow>(q, `select ${await messageColumns(q)} from public.channel_messages m where m.id = any($1::uuid[])`, [fresh]) : [];
          const people = await authorsOf(q, shown);
          const typing = channel
            ? await rows<{ id: string; name: string }>(
                q,
                `select t.user_id as id, coalesce(nullif(p.display_name, ''), p.email) as name
                 from public.channel_typing t left join public.profiles p on p.id = t.user_id
                 where t.channel_id = $1 and t.user_id <> $2 and t.at > now() - make_interval(secs => $3)
                 order by t.at`,
                [channel, viewer.id, TYPING_FRESH_S],
              )
            : [];
          const presence = await rows<{ id: string; state: "active" | "away" }>(
            q,
            `select user_id as id, case when state = 'active' and seen_at > now() - make_interval(secs => $2) then 'active' else 'away' end as state
             from public.member_presence where workspace_id = $1 order by user_id`,
            [viewer.firm.id, PRESENCE_FRESH_S],
          );
          return { changes, messages: new Map(shown.map((m) => [m.id, m])), people, typing, presence };
        });
        if (!open || request.signal.aborted) break;
        if (!r.error) {
          full = r.data.changes.length >= PAGE;
          const activity = new Set<string>();
          for (const c of r.data.changes) {
            const key = `${c.id}@${c.changedAt}`;
            if (Date.parse(c.changedAt) > Date.parse(cursor)) cursor = new Date(c.changedAt).toISOString();
            if (sent.has(key)) continue;
            sent.set(key, Date.now());
            const message = r.data.messages.get(c.id);
            if (c.channelId === channel) {
              if (message) emit("message", { message, people: r.data.people }, cursor);
            } else if (c.member && c.authorId !== viewer.id && !c.editedAt && !c.deletedAt && Date.parse(c.createdAt) >= Date.parse(since)) activity.add(c.channelId);
          }
          if (activity.size) emit("activity", { channels: [...activity] }, cursor);
          const tk = JSON.stringify(r.data.typing);
          if (tk !== typingKey) {
            typingKey = tk;
            emit("typing", { people: r.data.typing });
          }
          const pk = JSON.stringify(r.data.presence);
          if (pk !== presenceKey) {
            presenceKey = pk;
            emit("presence", { people: r.data.presence });
          }
          // Forget rows past the overlap.
          for (const [k, at] of sent) if (Date.now() - at > OVERLAP_MS * 3) sent.delete(k);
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
