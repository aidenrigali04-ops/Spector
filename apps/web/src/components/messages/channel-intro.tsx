import { messageDay } from "@spector/core/messages";
import type { ChannelView } from "@/server/messages/channel";

/** The top of a conversation's history: what it is, who started it and when. */
export function ChannelIntro({ channel, timeZone, now }: { channel: ChannelView; timeZone: string; now: Date }) {
  const direct = channel.kind === "dm" || channel.kind === "group_dm";
  const when = messageDay(channel.createdAt, now, timeZone);
  return (
    <div className="px-5 pt-8 pb-4">
      <h2 className="text-[22px] font-semibold text-ink">{direct ? channel.title : channel.title}</h2>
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
    </div>
  );
}
