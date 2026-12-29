"use client";

import { BRIEF_PART_TITLES, exactTime, inBriefParts, type Brief, type BriefAnswer, type BriefPoint } from "@spector/core";
import { MessageSquarePlus, Sparkles } from "lucide-react";
import { useRef } from "react";
import { useAsking, type Reply } from "@/components/ai/asking";
import { NotRead, RecordLinks } from "@/components/ai/record-links";
import { Dropped, SpectorFrame } from "@/components/ai/spector-frame";
import { cn } from "@/lib/cn";
import { SpectorMark } from "../brand/logos";
import { Button } from "../ui";

/*
 * The Spector brief, at the top of a client's or a matter's Overview (M1, Slice 6): what's next, what's waiting and what
 * changed since the last contact, each sentence going to the record it's from. It's written when someone asks for it and
 * never as the page opens, only they see it, and it's gone with the tab. A question goes on in the chat, with the record.
 */

const SAYS: Record<Exclude<Brief["status"], "answered">, (what: string) => string> = {
  nothing: (what) => `There isn't enough on this ${what} yet to write a brief.`,
  unbacked: () => "Spector wrote a brief, but couldn't show where it comes from, so it isn't shown.",
  refused: () => "Spector couldn't write this brief.",
};

export function SpectorBrief({
  object,
  id,
  viewerId,
  timeZone,
  declined = false,
  onAsk,
  className,
}: {
  object: "client" | "matter";
  id: string;
  viewerId: string;
  timeZone: string;
  /** The client said no to AI use, where the page knows it. */
  declined?: boolean;
  /** Opens a chat with the record in it. */
  onAsk: () => void;
  className?: string;
}) {
  const { asked, send, stop, dismiss } = useAsking<{ at: string }, BriefAnswer>(`${viewerId}:${object}:${id}:brief`, (body) => (body.brief ? (body as unknown as BriefAnswer) : null));
  const box = useRef<HTMLElement>(null);
  const write = () => void send({ at: new Date().toISOString() }, "/api/crm/brief", { object, id });
  // The card and the box it takes the place of are never both there: the keyboard goes to what is.
  const back = () => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("[data-brief]")?.focus());

  const ask = (
    <Button size="sm" variant="ghost" onClick={onAsk}>
      <MessageSquarePlus aria-hidden className="size-3.5" />
      Ask in chat
    </Button>
  );
  return (
    <section ref={box} aria-label="Spector brief" className={className}>
      <h2 className="sr-only">Spector brief</h2>
      {asked ? (
        <SpectorFrame
          status={asked.reply.status}
          about={`Brief of this ${object}, ${exactTime(new Date(asked.at), timeZone)}`}
          label={asked.reply.status === "read" && asked.reply.brief.status === "answered" ? "Brief" : undefined}
          onStop={stop}
          onDismiss={dismiss}
          onDone={back}
          footer={
            asked.reply.status === "asking" ? null : (
              <>
                {again(asked.reply) ? (
                  <Button data-brief size="sm" onClick={write}>
                    {asked.reply.status === "read" && asked.reply.brief.status === "answered" ? "Write it again" : "Try again"}
                  </Button>
                ) : null}
                {ask}
              </>
            )
          }
        >
          <Read reply={asked.reply} object={object} />
        </SpectorFrame>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line px-3 py-2">
          <SpectorMark size={16} />
          <p className={cn("min-w-48 flex-1 text-sm", declined ? "text-muted" : "text-ink-2")}>
            <span className="font-semibold text-ink">Spector brief</span>{" "}
            {declined ? "This client declined AI use, so Spector doesn't read their records." : "What's next, what's waiting and what changed since the last contact."}
          </p>
          {declined ? null : (
            <div className="flex flex-wrap items-center gap-1">
              {ask}
              <Button data-brief size="sm" variant="secondary" onClick={write}>
                <Sparkles aria-hidden className="size-3.5" />
                Write the brief
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Asked again, it could come out another way: not when there's nothing on file, or the client said no. */
const again = (reply: Reply<BriefAnswer>) => (reply.status === "read" ? reply.brief.status === "answered" || reply.brief.status === "unbacked" : !(reply.status === "failed" && reply.final));

function Read({ reply, object }: { reply: Reply<BriefAnswer>; object: "client" | "matter" }) {
  if (reply.status === "asking") return <p className="text-muted">Reading what&apos;s on file…</p>;
  if (reply.status !== "read") return <p className="text-ink-2">{reply.status === "failed" ? reply.message : "Stopped."}</p>;
  const { brief, lastContact, notRead } = reply;
  if (brief.status !== "answered")
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-ink-2">{SAYS[brief.status](object)}</p>
        <NotRead notRead={notRead} />
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {inBriefParts(brief.points).map(({ part, points }) => (
        <div key={part} className="flex flex-col gap-1.5">
          <h4 className="text-xs font-semibold text-ink-2">
            {BRIEF_PART_TITLES[part]}
            {part === "changed" && lastContact ? <span className="font-normal text-muted">{`, ${lastContact.how} on ${lastContact.day}`}</span> : null}
          </h4>
          <ul className="flex flex-col gap-2">
            {points.map((p, i) => (
              <Point key={i} point={p} />
            ))}
          </ul>
        </div>
      ))}
      {lastContact ? null : <p className="text-xs text-muted">No contact with the client is on file, so the brief doesn&apos;t say what changed since.</p>}
      <Dropped count={brief.dropped} />
      <NotRead notRead={notRead} />
    </div>
  );
}

const Point = ({ point }: { point: BriefPoint }) => (
  <li className="flex flex-col gap-0.5">
    <p className="break-words">{point.text}</p>
    <p className="flex flex-wrap gap-x-3 leading-6">
      <RecordLinks records={point.records} />
    </p>
    {point.unsure.length ? <p className="text-xs text-chip-warn-ink">Check against where it comes from: {point.unsure.join(", ")}</p> : null}
  </li>
);
