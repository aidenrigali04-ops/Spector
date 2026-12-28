"use client";

import { isDirect, untilText, whenDue, type Ask } from "@spector/core/messages";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { setTopic } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import { addPeople } from "@/server/messages/channel-actions";
import { setStatus } from "@/server/messages/people-actions";
import { pauseNotifications, setMuted } from "@/server/messages/sidebar-actions";
import { remindOfNote } from "@/server/messages/thread-actions";
import type { Result } from "@/server/messages/write";
import { AddPeople } from "./add-people";
import { useAsk } from "./ask";
import { TopicDialog } from "./channel-details";
import { askDesktop } from "./desktop";
import { useLeaveChannel } from "./leave-channel";
import { WORDS_ALONE } from "./status-dialog";
import { offline, useMessages } from "./use-messages";

/**
 * What the composer's commands do in a conversation. `run` resolves to why one wasn't done, or null; what one did is
 * said in a toast, to you alone, unless the conversation says it itself. `dialogs` go on the page, and `back` puts the
 * keyboard in the field again when one closes.
 */
export function useCommands(channel: ChannelView, back: (e: Event) => void): { run: (asked: Ask) => Promise<string | null>; dialogs: React.ReactNode } {
  const router = useRouter();
  const { notify } = useShell();
  const { ask } = useAsk();
  const { timeZone } = useMessages();
  const [asking, setAsking] = useState<"topic" | "invite" | null>(null);
  const { leave, dialog } = useLeaveChannel(back);

  const run = async (asked: Ask): Promise<string | null> => {
    const now = new Date();
    /** Does it, and says so. */
    const done = async <T,>(write: Promise<Result<T>>, lost: string, say: (data: T) => string | null): Promise<string | null> => {
      const r = await write.catch(offline(lost));
      if (!r.ok) return r.error;
      const said = say(r.data);
      if (said) notify(said);
      router.refresh();
      return null;
    };
    switch (asked.does) {
      case "explain":
        return asked.why;
      case "open":
        if (asked.what === "topic" || asked.what === "invite") setAsking(asked.what);
        else ask({ what: asked.what }, document.activeElement as HTMLElement | null);
        return null;
      case "remind":
        void askDesktop();
        return done(remindOfNote(asked.text, asked.at), "The reminder wasn’t set.", () => `Reminder set for ${whenDue(asked.at, now, timeZone)}. It’s in Later.`);
      case "topic":
        return done(setTopic(channel.id, asked.topic), "The topic wasn’t changed.", () => null);
      case "invite":
        return done(addPeople(channel.id, asked.people), "No one was added.", (added) => (added.length ? null : `They’re in ${channel.title} already.`));
      case "leave":
        if (!channel.joined) return `You aren’t in ${channel.title}.`;
        await leave({ id: channel.id, kind: channel.kind, title: channel.title, alone: channel.memberCount < 2 });
        return null;
      case "mute": {
        if (!channel.mine) return `You aren’t in ${channel.title}, so it doesn’t notify you.`;
        const muted = !channel.mine.muted;
        return done(setMuted(channel.id, muted), "Nothing changed.", () => `${muted ? "Muted" : "Unmuted"} ${isDirect(channel.kind) ? `your messages with ${channel.title}` : channel.title}`);
      }
      case "status": {
        const { text, clearsAt } = asked;
        const emoji = asked.emoji || (text ? WORDS_ALONE : "");
        return done(setStatus({ emoji, text, clearsAt }), "Your status wasn’t saved.", () => (emoji ? `Your status is ${emoji} ${text}`.trimEnd() + (clearsAt ? `, until ${whenDue(clearsAt, now, timeZone)}` : "") : "Status cleared"));
      }
      case "pause":
        return done(pauseNotifications(asked.until), "Nothing changed.", () => (asked.until ? `Notifications are paused ${untilText(asked.until, now, timeZone)}` : "Notifications are on again"));
    }
  };

  const props = { channel, onClose: () => setAsking(null), onCloseAutoFocus: back };
  return {
    run,
    dialogs: (
      <>
        {asking === "topic" ? <TopicDialog {...props} /> : null}
        {asking === "invite" ? <AddPeople {...props} /> : null}
        {dialog}
      </>
    ),
  };
}
