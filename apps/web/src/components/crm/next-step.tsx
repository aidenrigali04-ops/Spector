"use client";

import { exactTime, type NextStep as Step, type NextStepAnswer } from "@spector/core";
import { ListPlus, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { useAsking, type Reply } from "@/components/ai/asking";
import { NotRead, RecordLinks } from "@/components/ai/record-links";
import { SpectorFrame } from "@/components/ai/spector-frame";
import { cn } from "@/lib/cn";
import { SpectorMark } from "../brand/logos";
import { Button, Tip } from "../ui";
import { useViewerOrNull } from "../viewer";
import { useTaskActions, type TaskContext } from "./task-sheet";

/*
 * The next step on a matter that has stalled (M1, Slice 6): one thing to do and why, from the firm's records, on its page,
 * in its preview and from its card on the board. It's a suggestion only the person who asked sees. One press makes a
 * task of it, and nothing else does.
 */

const useNextStep = (viewerId: string, matterId: string) => useAsking<{ at: string }, NextStepAnswer>(`${viewerId}:matter:${matterId}:next-step`, (body) => (body.step ? (body as unknown as NextStepAnswer) : null));
type Asking = ReturnType<typeof useNextStep>;
const ask = (send: Asking["send"], id: string) => void send({ at: new Date().toISOString() }, "/api/crm/next-step", { id });

const SAYS: Record<Exclude<Step["status"], "suggested">, string> = {
  nothing: "Nothing on file shows what's holding this matter up.",
  unbacked: "Spector suggested something, but couldn't show where it comes from, so it isn't shown.",
  refused: "Spector couldn't suggest a next step.",
};

export function NextStep({ matterId, viewerId, timeZone, context, className }: { matterId: string; viewerId: string; timeZone: string; context: TaskContext; className?: string }) {
  const { asked, send, stop, dismiss } = useNextStep(viewerId, matterId);
  const tasks = useTaskActions();
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLElement>(null);
  const suggest = () => ask(send, matterId);
  // The card and the box it takes the place of are never both there: the keyboard goes to what is.
  const back = () => requestAnimationFrame(() => (box.current?.querySelector<HTMLElement>("[data-next-step]") ?? box.current?.querySelector("button"))?.focus());
  const reply = asked?.reply;
  const step = reply?.status === "read" ? reply.step : null;
  const found = step?.status === "suggested" ? step : null;
  const start = found && { title: found.task, notes: `Suggested by Spector: ${found.reason}` };

  return (
    <section ref={box} aria-label="Next step" className={className}>
      {asked ? (
        <SpectorFrame
          status={asked.reply.status}
          about={`Next step, ${exactTime(new Date(asked.at), timeZone)}`}
          onStop={stop}
          onDismiss={dismiss}
          onDone={back}
          footer={
            asked.reply.status === "asking" ? null : (
              <>
                {start && !found.open && tasks ? (
                  <>
                    <Button
                      data-next-step
                      size="sm"
                      variant="primary"
                      loading={adding}
                      onClick={async () => {
                        setAdding(true);
                        const added = await tasks.add(context, start);
                        setAdding(false);
                        // Done with: it's on the task list now.
                        if (added) {
                          dismiss();
                          back();
                        }
                      }}
                    >
                      <ListPlus aria-hidden className="size-3.5" />
                      Add as a task
                    </Button>
                    <Button size="sm" onClick={(e) => tasks.create(context, e.currentTarget, start)}>
                      Change it first
                    </Button>
                  </>
                ) : null}
                {again(asked.reply) ? (
                  <Button {...(found && !found.open ? {} : { "data-next-step": true })} size="sm" variant={found ? "ghost" : "secondary"} onClick={suggest}>
                    {found ? "Suggest again" : "Try again"}
                  </Button>
                ) : null}
              </>
            )
          }
        >
          <Read reply={asked.reply} />
        </SpectorFrame>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line px-3 py-2">
          <SpectorMark size={16} />
          <p className="min-w-40 flex-1 text-sm text-ink-2">
            <span className="font-semibold text-ink">This matter has stalled.</span> Spector can suggest what to do next.
          </p>
          <Button data-next-step size="sm" variant="secondary" onClick={suggest}>
            <Sparkles aria-hidden className="size-3.5" />
            Suggest a next step
          </Button>
        </div>
      )}
    </section>
  );
}

/** Asked again, it could come out another way: not when the matter moved, or the client said no. */
const again = (reply: Reply<NextStepAnswer>) => !(reply.status === "failed" && reply.final) && !(reply.status === "read" && reply.step.status === "nothing");

function Read({ reply }: { reply: Reply<NextStepAnswer> }) {
  if (reply.status === "asking") return <p className="text-muted">Reading what&apos;s on file…</p>;
  if (reply.status !== "read") return <p className="text-ink-2">{reply.status === "failed" ? reply.message : "Stopped."}</p>;
  const { step, notRead } = reply;
  if (step.status !== "suggested")
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-ink-2">{SAYS[step.status]}</p>
        <NotRead notRead={notRead} />
      </div>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-semibold break-words">{step.task}</p>
      <p className="break-words text-ink-2">{step.reason}</p>
      <p className="flex flex-wrap gap-x-3 leading-6">
        <RecordLinks records={step.records} />
      </p>
      {step.unsure.length ? <p className="text-xs text-chip-warn-ink">Check against where it comes from: {step.unsure.join(", ")}</p> : null}
      {step.open ? (
        <p className="flex flex-wrap items-baseline gap-x-2 text-ink-2">
          There&apos;s an open task for this already:
          <RecordLinks records={[step.open]} />
        </p>
      ) : null}
      <NotRead notRead={notRead} />
    </div>
  );
}

/** On a stalled card: asks, and opens the preview, where the answer shows. */
export function NextStepButton({ matterId, name, tabStop, onOpen, className }: { matterId: string; name: string; tabStop: boolean; onOpen: () => void; className?: string }) {
  const viewer = useViewerOrNull();
  const { asked, send } = useNextStep(viewer?.id ?? "", matterId);
  if (!viewer) return null;
  return (
    <Tip label="Suggest what to do next" side="top">
      <button
        type="button"
        tabIndex={tabStop ? 0 : -1}
        aria-label={`Next step for ${name}`}
        className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-1 text-xs font-medium text-cta-ink transition-colors hover:bg-cta-soft focus-visible:outline-2 focus-visible:outline-cta", className)}
        onClick={() => {
          onOpen();
          // One that's there already shows as it is.
          if (!asked) ask(send, matterId);
        }}
      >
        <Sparkles aria-hidden className="size-3" />
        Next step
      </button>
    </Tip>
  );
}
