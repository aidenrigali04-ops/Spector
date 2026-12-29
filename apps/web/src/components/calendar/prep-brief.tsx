"use client";

import { eventWhen, exactTime, inPrepParts, PREP_PART_TITLES, type Prep, type PrepAnswer } from "@spector/core";
import { ArrowUpRight, MessageSquarePlus, Square } from "lucide-react";
import { useEffect } from "react";
import { useAsking, type Reply } from "@/components/ai/asking";
import { NotRead } from "@/components/ai/record-links";
import { RecordPoint } from "@/components/ai/record-point";
import { Dropped } from "@/components/ai/spector-frame";
import { useShell, type ContextRef } from "@/components/shell/shell-context";
import { Button, Sheet } from "@/components/ui";
import type { WeekEvent } from "@/server/calendar/week";
import { eventKey } from "./occurrence";
import { useCalendarPrefs } from "./prefs";

/*
 * The prep brief of a hearing, a deposition or a meeting (Calendar's AI, part 4), opened from the event's card: what's at
 * stake, what's still open and what to have with you, each going to the record it's from, and the last contact with the
 * client. It's written as someone opens it, only they see it, and it's gone with the tab.
 */

const SAYS: Record<Exclude<Prep["status"], "answered">, string> = {
  nothing: "There isn't enough on file yet to prepare from. What you add to the matter is read next time.",
  unbacked: "Spector wrote a brief, but couldn't show where it comes from, so it isn't shown.",
  refused: "Spector couldn't write this brief.",
};

/** What it was written from: an event that has been moved, renamed or filed elsewhere since has none yet. */
const asWritten = ({ kind, title, startsAt, endsAt, startDate, endDate, location, description, court, judge, courtroom, deponent, courtReporter, matter, client }: WeekEvent): string =>
  JSON.stringify([kind, title, startsAt, endsAt, startDate, endDate, location, description, court, judge, courtroom, deponent, courtReporter, matter?.id, client?.id]);

export function PrepBrief({ event, viewerId, timeZone, onClose, onCloseAutoFocus }: { event: WeekEvent; viewerId: string; timeZone: string; onClose: () => void; onCloseAutoFocus?: (e: Event) => void }) {
  const { startChat } = useShell();
  const { clock } = useCalendarPrefs();
  const { asked, now, send, stop } = useAsking<{ at: string }, PrepAnswer>(`${viewerId}:event:${eventKey(event)}:prep:${asWritten(event)}`, (body) => (body.prep ? (body as unknown as PrepAnswer) : null));
  const reply = asked?.reply ?? null;
  const write = () => void send({ at: new Date().toISOString() }, "/api/calendar/prep", { id: event.id, at: event.occurrence });
  // Opening it asks for it, once: one that was read is still there. In an effect, so it isn't asked for twice in a render.
  useEffect(() => {
    const held = now()?.reply.status;
    if (held !== "read" && held !== "asking") write();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { matter, client } = event;
  const about: ContextRef[] = matter ? [{ kind: "matter", id: matter.id, label: matter.name, ...(client ? { clientId: client.id } : {}) }] : client ? [{ kind: "client", id: client.id, label: client.name }] : [];
  const asking = !reply || reply.status === "asking";
  const close = () => {
    // Nobody is waiting for it any more.
    if (reply?.status === "asking") stop();
    onClose();
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => (open ? undefined : close())}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Prep brief"
      description={
        <>
          <span className="block font-medium text-ink-2 [overflow-wrap:anywhere]">{event.title}</span>
          <span className="block tabular-nums">{eventWhen(event, timeZone, clock)}</span>
        </>
      }
      width={480}
      footer={
        asking ? (
          <Button size="sm" onClick={stop}>
            <Square aria-hidden className="size-3 fill-current" />
            Stop
          </Button>
        ) : (
          <>
            {about.length ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onClose();
                  startChat("", about);
                }}
              >
                <MessageSquarePlus aria-hidden className="size-3.5" />
                Ask in chat
              </Button>
            ) : null}
            {again(reply) ? (
              <Button size="sm" onClick={write}>
                {reply.status === "read" && reply.prep.status === "answered" ? "Write it again" : "Try again"}
              </Button>
            ) : null}
          </>
        )
      }
    >
      <div aria-live="polite" aria-busy={asking} className="text-sm leading-[1.55] text-ink">
        {asking ? <p className="text-muted">Reading what&apos;s on file…</p> : <Read reply={reply} at={exactTime(new Date(asked!.at), timeZone)} />}
      </div>
    </Sheet>
  );
}

/** Asked again, it could come out another way: not when the client said no, or the event is gone. */
const again = (reply: Reply<PrepAnswer>) => (reply.status === "read" ? reply.prep.status !== "refused" : !(reply.status === "failed" && reply.final));

function Read({ reply, at }: { reply: Exclude<Reply<PrepAnswer>, { status: "asking" }>; at: string }) {
  if (reply.status !== "read") return <p className="text-ink-2">{reply.status === "failed" ? reply.message : "Stopped."}</p>;
  const { prep, lastContact, notRead } = reply;
  return (
    <div className="flex flex-col gap-5">
      {prep.status === "answered" ? (
        inPrepParts(prep.points).map(({ part, points }) => (
          <section key={part} aria-label={PREP_PART_TITLES[part]} className="flex flex-col gap-2">
            <h3 className="font-semibold">{PREP_PART_TITLES[part]}</h3>
            <ul className="flex flex-col gap-2.5">
              {points.map((p, i) => (
                <RecordPoint key={i} point={p} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="text-ink-2">{SAYS[prep.status]}</p>
      )}
      <section aria-label="Last contact with the client" className="flex flex-col gap-0.5">
        <h3 className="font-semibold">Last contact with the client</h3>
        {lastContact ? (
          <p className="text-ink-2">
            <a href={lastContact.href} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 text-cta-ink underline-offset-2 hover:underline">
              {`${lastContact.how.charAt(0).toUpperCase()}${lastContact.how.slice(1)} on ${lastContact.day}`}
              <ArrowUpRight aria-hidden className="size-3 shrink-0" />
              <span className="sr-only">, opens in a new tab</span>
            </a>
          </p>
        ) : (
          <p className="text-ink-2">None on file.</p>
        )}
      </section>
      <div className="flex flex-col gap-1">
        {prep.status === "answered" ? <Dropped count={prep.dropped} /> : null}
        <NotRead notRead={notRead} />
        <p className="text-xs text-muted">{`Written ${at}. Only you can see this, and it isn't saved.`}</p>
      </div>
    </div>
  );
}
