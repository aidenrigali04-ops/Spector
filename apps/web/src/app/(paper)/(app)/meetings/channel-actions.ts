"use server";

import { noCall, recordLink } from "@spector/core/messages";
import { z } from "zod";
import { channelOfMeeting, type MeetingChannel } from "@/server/meetings/channel";
import { postMessage } from "@/server/messages/actions";

/*
 * A meeting posted to the channel of its matter, or of its client. What's posted is its link and what the person writes
 * with it, as their own message: never a note, and never the meeting's title, which the link's card shows to whoever may
 * open the meeting.
 */

const ID = z.uuid();
const GONE = "This meeting's channel can't be found.";
const Post = z.object({ words: z.string().max(4_000), link: z.string().max(500), send: z.uuid() }).strict();

export async function meetingChannel(id: string): Promise<{ ok: true; channel: MeetingChannel } | { ok: false; message: string }> {
  const channel = ID.safeParse(id).success ? await channelOfMeeting(id) : null;
  return channel ? { ok: true, channel } : { ok: false, message: GONE };
}

/** `link` is the meeting's address as the browser has it, and `send` the message's own id: sent twice, it's posted once. */
export async function postMeeting(id: string, raw: unknown): Promise<{ ok: true; channel: { id: string; name: string } } | { ok: false; message: string }> {
  const post = Post.safeParse(raw);
  const at = post.success ? recordLink(post.data.link) : null;
  if (!post.success || !/^https?:\/\//.test(post.data.link) || at?.kind !== "meeting" || at.id !== id) return { ok: false, message: "That couldn't be posted. Close this and try again." };
  const channel = await channelOfMeeting(id);
  if (!channel) return { ok: false, message: GONE };
  const words = noCall(post.data.words.trim());
  const sent = await postMessage(channel.id, { text: `${words ? `${words}\n` : ""}[Open the meeting](${post.data.link})`, mentions: [] }, post.data.send);
  return sent.ok ? { ok: true, channel: { id: channel.id, name: channel.name } } : { ok: false, message: sent.error };
}
