import { yearDate } from "@spector/core";
import { daysText, messageDay } from "@spector/core/messages";
import type { ChannelView } from "@/server/messages/channel";

/** The top of a conversation's history: what it is, who started it and when, and how long its messages are kept. */
export function ChannelIntro({ channel, timeZone, now }: { channel: ChannelView; timeZone: string; now: Date }) {
  const direct = channel.kind === "dm" || channel.kind === "group_dm";
  const when = messageDay(channel.createdAt, now, timeZone);
  return (
    <div className="px-5 pt-8 pb-4">
      <h2 className="text-[22px] font-semibold text-ink">{channel.title}</h2>
      <p className="mt-1 text-[15px] text-muted">
        {direct
          ? `This is the start of your conversation with ${channel.title}. Only the people in it can see it.`
          : channel.kind === "general"
            ? "This channel is for the whole firm. Everyone is in it."
            : channel.record
              ? `This channel is for ${channel.record.label}. Everyone in the firm who may open the ${channel.record.kind} can read it.`
              : (channel.description ?? "")}
        {!direct && channel.createdBy ? ` ${channel.createdBy} created it on ${when}.` : null}
      </p>
      {channel.limit && !channel.hold ? (
        <p className="mt-1 text-sm text-muted">
          Messages here are deleted after {daysText(channel.limit.days)}
          {Date.parse(channel.limit.startsAt) > now.getTime() ? `, starting ${yearDate(new Date(channel.limit.startsAt), now, timeZone)}` : ""}.
        </p>
      ) : null}
    </div>
  );
}
