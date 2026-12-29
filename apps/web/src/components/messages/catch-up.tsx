"use client";

import { messageTime, namesDeclined, type CatchUp, type CaughtUp, type MessageRow } from "@spector/core/messages";
import Link from "next/link";
import { useAsking } from "@/components/ai/asking";
import { Dropped, SpectorFrame } from "@/components/ai/spector-frame";
import { Button, FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { SaidPoints } from "./said-points";

/*
 * Catch me up (Slice 6): what was asked of someone, decided and changed in what's new to them, in one channel from its
 * New line on or in every conversation All unreads has. It marks nothing read, and it's for whoever asked alone: it can't
 * be shared, since it may be about more than one client.
 */

/** Catches one person up: in a channel, or with null everywhere. */
export function useCatchUp(me: string, channelId: string | null) {
  const { asked, send, stop, dismiss } = useAsking<{ since: string | null }, { news: CatchUp }>(`${me}:${channelId ?? "all"}:new`, (body) => (body.status ? { news: body as unknown as CatchUp } : null), channelId ? `${me}:${channelId}:` : undefined);
  /** `since`: in a channel, the message its New line is over. */
  const ask = (since: string | null) => send({ since }, "/api/messages/catch-up", { at: channelId && since ? { channel: channelId, since } : null });
  return { asked, ask, stop, dismiss };
}
export type CatchUpApi = ReturnType<typeof useCatchUp>;

export function CatchUpCard({
  catchUp: { asked, ask, stop, dismiss },
  inChannel = false,
  rows,
  timeZone,
  onDone,
  className,
}: {
  catchUp: CatchUpApi;
  inChannel?: boolean;
  /** The messages on the screen, as they are now. */
  rows: readonly MessageRow[];
  timeZone: string;
  onDone: () => void;
  className?: string;
}) {
  if (!asked) return null;
  const { reply, since } = asked;
  const news = reply.status === "read" ? reply.news : null;
  return (
    <SpectorFrame
      status={reply.status}
      about={news?.status === "read" ? `What's new, as of ${messageTime(news.to, timeZone)}` : "What's new"}
      label={news?.status === "read" ? "What's new" : undefined}
      onStop={stop}
      onDismiss={dismiss}
      onDone={onDone}
      className={className}
      footer={
        reply.status === "stopped" || (reply.status === "failed" && !reply.final) ? (
          <Button
            size="sm"
            onClick={() => {
              void ask(since);
              onDone();
            }}
          >
            Try again
          </Button>
        ) : null
      }
    >
      {news ? (
        <News news={news} inChannel={inChannel} rows={rows} />
      ) : (
        <p className={reply.status === "asking" ? "text-muted" : "text-ink-2"}>{reply.status === "asking" ? "Reading what's new…" : reply.status === "failed" ? reply.message : "Stopped."}</p>
      )}
    </SpectorFrame>
  );
}

const names = new Intl.ListFormat("en-US");

function News({ news, inChannel, rows }: { news: CatchUp; inChannel: boolean; rows: readonly MessageRow[] }) {
  const { direct, declined, further, messages } = news.leftOut;
  const left = [
    direct ? `${direct === 1 ? "A direct message has" : `${direct} direct messages have`} something new too. Spector reads those only when it's asked in them.` : null,
    declined ? `${declined === 1 ? "One conversation was" : `${declined} conversations were`} left out, because the client declined AI use.` : null,
    namesDeclined(messages),
    further ? "There's more in other conversations. Mark some of these as read, and ask again." : null,
  ].filter((x) => x !== null);
  const told = news.status === "read" ? news.places.filter((p) => p.points.length || p.dropped) : [];
  const quiet = news.status === "read" ? news.places.filter((p) => !told.includes(p)) : [];
  return (
    <div className="flex flex-col gap-3">
      {news.status === "nothing" ? <p className="text-ink-2">There&apos;s nothing new here for Spector to read.</p> : null}
      {news.status === "refused" ? <p className="text-ink-2">Spector couldn&apos;t sum this up.</p> : null}
      {news.status === "read"
        ? told.map((p) => (
            <div key={p.id} className="flex flex-col gap-2">
              {inChannel ? null : (
                <h4 className="truncate font-semibold">
                  <Link href={`/messages/${p.id}`} className={cn("rounded-sm leading-6 hover:underline", FOCUS_RING)}>
                    {p.where}
                  </Link>
                </h4>
              )}
              <SaidPoints points={p.points} channelId={p.id} rows={rows} to={news.to} titles={inChannel ? "h4" : "h5"} />
              <Dropped count={p.dropped} full={p.full} />
              <HowMuch place={p} />
            </div>
          ))
        : null}
      {quiet.length ? (
        <div className="flex flex-col gap-1">
          <p className="text-ink-2">Nothing was asked of you, decided or changed{inChannel ? "" : ` in ${names.format(quiet.map((p) => p.where))}`}.</p>
          {quiet.map((p) => (
            <HowMuch key={p.id} place={p} named={!inChannel} />
          ))}
        </div>
      ) : null}
      {left.map((line) => (
        <p key={line} className="text-xs text-muted">
          {line}
        </p>
      ))}
    </div>
  );
}

/** Said when some of what's new in a conversation wasn't read. */
const HowMuch = ({ place: { where, read, of }, named = false }: { place: CaughtUp; named?: boolean }) =>
  read < of ? (
    <p className="text-xs text-muted">
      Spector read the latest {read.toLocaleString("en-US")} of {of.toLocaleString("en-US")} new messages{named ? ` in ${where}` : ""}.
    </p>
  ) : null;
