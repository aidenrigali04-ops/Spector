"use server";

import type { ConversationSpan, Typed } from "@spector/core/messages";
import { call } from "@/server/sql";
import { postMessage } from "./actions";
import { asResult, CLOSED, isId, type Sent } from "./write";

/** A shared answer, and what it was read from. */
export interface SharedAnswer {
  channel: string;
  /** The thread it was read from, which it goes to. */
  thread: string | null;
  typed: Typed;
  clientMsgId: string;
  read: ConversationSpan;
  /** The messages its points rest on. */
  from: string[];
}

const isTime = (at: unknown): at is string => typeof at === "string" && !Number.isNaN(Date.parse(at));

/**
 * Posts Spector's answer as the person's own message, in the conversation it was read from. `stale` when a message it
 * read was edited or deleted since: what it says may no longer be so.
 */
export async function shareAnswer({ channel, thread, typed, clientMsgId, read, from }: SharedAnswer): Promise<Sent | { ok: false; stale: true; error: string }> {
  if (!isId(channel) || (thread !== null && !isId(thread)) || !isTime(read?.to) || (read.from !== null && !isTime(read.from)) || !Array.isArray(from) || !from.every(isId)) return { ok: false, error: CLOSED };
  const changed = await asResult((q) =>
    call<boolean>(
      q,
      `exists (select 1 from public.channel_messages m where m.channel_id = $1 and ($2::uuid is null or m.id = $2 or m.thread_parent_id = $2)
                 and (m.id = $2 or m.created_at >= $3) and m.created_at <= $4 and greatest(m.edited_at, m.deleted_at) > $4)
       or (select count(*) from public.channel_messages m where m.id = any($5::uuid[]) and m.channel_id = $1 and m.deleted_at is null) < cardinality($5::uuid[])`,
      [channel, thread, read.from, read.to, [...new Set(from)]],
    ),
  );
  if (!changed.ok) return changed;
  if (changed.data) return { ok: false, stale: true, error: "A message Spector read has been edited or deleted since. Ask again before you share it." };
  return postMessage(channel, typed, clientMsgId, [], thread ? { to: thread, alsoInChannel: false } : null);
}
