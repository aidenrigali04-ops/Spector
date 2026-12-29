"use server";

import { composeMessage, noCall, recordLink } from "@spector/core/messages";
import { z } from "zod";
import { channelOfMeeting, type MeetingChannel } from "@/server/meetings/channel";
import { postMessage } from "@/server/messages/actions";
import { getViewer } from "@/server/viewer";

/*
 * A meeting posted to the channel of its matter, or of its client. What's posted is its link and what the person writes
 * with it, as their own message: never a note, and never the meeting's title, which the link's card shows to whoever may
 * open the meeting.
 */

const ID = z.uuid();
const GONE = "This meeting's channel can't be found.";
const Post = z.object({ from: z.uuid(), channel: z.uuid(), words: z.string().max(4_000), link: z.string().max(500), send: z.uuid() }).strict();

export async function meetingChannel(id: string): Promise<{ ok: true; channel: MeetingChannel } | { ok: false; message: string }> {
  const channel = ID.safeParse(id).success ? await channelOfMeeting(id) : null;
  return channel ? { ok: true, channel } : { ok: false, message: GONE };
}

/** The words, then the link. Words that would take it in with them (code nobody closed) come after it. */
function withLink(words: string, href: string): string {
  const link = `[Open the meeting](${href})`;
  if (!words) return link;
  const opens = (text: string) => JSON.stringify(composeMessage({ text, mentions: [] }).body).includes(JSON.stringify({ href }));
  const after = `${words}\n${link}`;
  return opens(after) ? after : `${link}\n${words}`;
}

/**
 * `from` is who wrote it and `channel` where they were told it goes, so that it's posted as nobody else and nowhere
 * else. `link` is the meeting's address as the browser has it, and `send` the message's own id: sent twice, it's posted
 * once. `unsure`: it may have been posted all the same.
 */
export async function postMeeting(id: string, raw: unknown): Promise<{ ok: true; channel: { id: string; name: string } } | { ok: false; message: string; unsure?: true }> {
  const post = Post.safeParse(raw);
  const at = post.success ? recordLink(post.data.link) : null;
  if (!post.success || !/^https?:\/\//.test(post.data.link) || at?.kind !== "meeting" || at.id !== id) return { ok: false, message: "That couldn't be posted. Close this and try again." };
  const { from, channel: shown, words, link, send } = post.data;
  if ((await getViewer()).id !== from) return { ok: false, message: "You're signed in as someone else now. Reload the page to post." };
  const channel = await channelOfMeeting(id);
  if (!channel) return { ok: false, message: GONE };
  if (channel.id !== shown) return { ok: false, message: `This meeting was moved, and would go to #${channel.name} now. Close this and open it again.` };
  const sent = await postMessage(channel.id, { text: withLink(noCall(words.trim()), link), mentions: [] }, send);
  return sent.ok ? { ok: true, channel: { id: channel.id, name: channel.name } } : { ok: false, message: sent.error, ...(sent.later && { unsure: true as const }) };
}
