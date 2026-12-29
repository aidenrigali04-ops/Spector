"use client";

import { messageTime, type ConversationReading, type FoundAnswer } from "@spector/core/messages";
import { useAsking } from "@/components/ai/asking";
import { Dropped, SpectorFrame } from "@/components/ai/spector-frame";
import { Button } from "@/components/ui";
import { SaidPoints } from "./said-points";

/*
 * Answer from these messages (Slice 6): what was typed in the search box, answered from what the search finds, for
 * whoever asked alone. It can't be shared, since it may be about more than one client.
 */

const SAYS: Record<Exclude<ConversationReading["status"], "answered">, string> = {
  not_said: "The messages Spector read don't answer that.",
  unbacked: "Spector had an answer, but couldn't point to who said it, so it isn't shown. Try a narrower search.",
  empty: "There's nothing here for Spector to read.",
  refused: "Spector couldn't answer that. Try other words.",
};

/** One person's answer to one search. */
export function useFoundAnswer(me: string, text: string) {
  const { asked, send, stop, dismiss } = useAsking<object, { found: FoundAnswer }>(`${me}:found:${text}`, (body) => (body.reading ? { found: body as unknown as FoundAnswer } : null));
  return { text, asked, ask: () => send({}, "/api/messages/search-answer", { text }), stop, dismiss };
}

export function FoundAnswerCard({ answer: { text, asked, ask, stop, dismiss }, timeZone, onDone }: { answer: ReturnType<typeof useFoundAnswer>; timeZone: string; onDone: () => void }) {
  if (!asked) return null;
  const { reply } = asked;
  const found = reply.status === "read" ? reply.found : null;
  const again = reply.status === "stopped" || (reply.status === "failed" && !reply.final) || found?.reading.status === "unbacked";
  return (
    <SpectorFrame
      status={reply.status}
      about={found ? `${text}\nFrom the messages found, as of ${messageTime(found.to, timeZone)}` : text}
      label={found?.reading.status === "answered" ? "Answer" : undefined}
      onStop={stop}
      onDismiss={dismiss}
      onDone={onDone}
      footer={
        again ? (
          <Button
            size="sm"
            onClick={() => {
              void ask();
              onDone();
            }}
          >
            Try again
          </Button>
        ) : null
      }
    >
      {found ? (
        <Said found={found} />
      ) : (
        <p className={reply.status === "asking" ? "text-muted" : "text-ink-2"}>{reply.status === "asking" ? "Reading the messages found…" : reply.status === "failed" ? reply.message : "Stopped."}</p>
      )}
    </SpectorFrame>
  );
}

const many = (n: number) => n.toLocaleString("en-US");

function Said({ found: { reading, to, read, of, leftOut } }: { found: FoundAnswer }) {
  const { direct, declined } = leftOut;
  const about = [
    read && read < of ? `Spector read ${many(read)} of the ${many(of)} messages found, the closest matches first.` : null,
    direct ? `${direct === 1 ? "One is" : `${many(direct)} are`} in direct messages, which Spector reads only when it's asked in them.` : null,
    declined ? `${declined === 1 ? "One was left out, because it's" : `${many(declined)} were left out, because they're`} about a client who declined AI use.` : null,
  ].filter((x) => x !== null);
  return (
    <div className="flex flex-col gap-2.5">
      {reading.status === "answered" ? (
        <>
          <SaidPoints points={reading.points} channelId={null} rows={[]} to={to} />
          <Dropped count={reading.dropped} full={reading.full} />
        </>
      ) : (
        <p className="text-ink-2">{SAYS[reading.status]}</p>
      )}
      {about.map((line) => (
        <p key={line} className="text-xs text-muted">
          {line}
        </p>
      ))}
    </div>
  );
}
