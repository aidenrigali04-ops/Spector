"use client";

import { yearDate } from "@spector/core";
import { daysText, dividerLabel, isDirect } from "@spector/core/messages";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { ChannelView } from "@/server/messages/channel";
import { AddPeople } from "./add-people";
import { EarlierMessages } from "./goes-on";

/** Whom a channel is for, in a sentence. */
function whom(c: ChannelView): string {
  if (c.before) return `This goes on from an earlier group with ${c.title}. Only the people in it can see it.`;
  if (isDirect(c.kind)) return c.memberCount > 1 ? `This is the start of your conversation with ${c.title}. Only the people in it can see it.` : "This is where you keep notes to yourself. Only you can see them.";
  if (c.kind === "general") return "This channel is for the whole firm. Everyone is in it.";
  if (c.record) return `This channel is for ${c.record.label}. Everyone in the firm who may open the ${c.record.kind} can read it.`;
  return c.kind === "private" ? "This channel is private. Only the people in it can find it and read it." : "Anyone in the firm can read this channel and join it.";
}

/** "today", "yesterday", or "on Friday, December 18th". */
function onDay(at: string, now: Date, timeZone: string): string {
  const day = dividerLabel(at, now, timeZone);
  return day === "Today" || day === "Yesterday" ? day.toLowerCase() : `on ${day}`;
}

/** The top of a conversation's history: what it is, who started it and when, how long its messages are kept, and a way to add people. */
export function ChannelIntro({ channel: c, timeZone, now }: { channel: ChannelView; timeZone: string; now: Date }) {
  const [adding, setAdding] = useState(false);
  const made = c.kind === "open" || c.kind === "private";
  return (
    <div className="px-5 pt-8 pb-4">
      <h2 className="text-[22px] font-semibold text-ink">{c.title}</h2>
      {c.description ? <p className="mt-1 text-[15px] text-ink-2 [overflow-wrap:anywhere]">{c.description}</p> : null}
      <p className="mt-1 text-[15px] text-muted">
        {whom(c)} {c.before ? <EarlierMessages before={c.before} /> : null}
        {!isDirect(c.kind) && c.createdBy ? ` ${c.createdBy} created it ${onDay(c.createdAt, now, timeZone)}.` : null}
      </p>
      {c.limit && !c.hold ? (
        <p className="mt-1 text-sm text-muted">
          Messages here are deleted after {daysText(c.limit.days)}
          {Date.parse(c.limit.startsAt) > now.getTime() ? `, starting ${yearDate(new Date(c.limit.startsAt), now, timeZone)}` : ""}.
        </p>
      ) : null}
      {c.canPost && (made || c.record) && (c.joined || c.manages) ? (
        <Button size="sm" className="mt-3" onClick={() => setAdding(true)}>
          <UserPlus aria-hidden />
          Add people
        </Button>
      ) : null}
      {adding ? <AddPeople channel={c} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}
