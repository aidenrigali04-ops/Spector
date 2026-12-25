"use client";

import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Example } from "@/lib/smart/examples";
import { functionsUnder, verbOf, VERBS, type FunctionId } from "@/lib/smart/functions";
import type { Readiness } from "@/lib/smart/plan";
import { Check, TriangleAlert } from "lucide-react";
import { FunctionLogo } from "./function-logo";

/*
 * Under the box on Home: the three things the verb in front does, on a page that turns with the slider. The one Send
 * will do is lit, and says what the sentence has given it and what it still wants.
 */

/** On a thing that can't be done here yet. */
export const NOT_OPEN = "Not open yet";
const STATUS: Readonly<Record<Readiness["tone"], string>> = { ready: "text-ok", needs: "text-warn", problem: "text-danger" };

export function FunctionTiles({
  fn,
  offered,
  closed,
  said,
  readiness,
  asks,
  day,
  onPick,
}: {
  fn: FunctionId;
  offered: ReadonlySet<FunctionId>;
  /** One that isn't open yet, and says so. */
  closed: FunctionId | null;
  /** What the sentence carries: "To Dana Ellis, with Lease amendment". Empty before anything is typed. */
  said: string;
  /** Whether it can go as it is; null before anything is typed. */
  readiness: Readiness | null;
  /** What the others still need, as the box stands: "Needs a file", and nothing once there is one. */
  asks: (fn: FunctionId) => string | null;
  /** Today's date, on the calendar's logo; null before the page knows it. */
  day: number | null;
  onPick: (fn: FunctionId) => void;
}) {
  const verb = verbOf(fn);
  const page = VERBS.findIndex((v) => v.id === verb);
  return (
    <section aria-label="What Spector can do" className="@container -mx-1 -mt-1 overflow-hidden p-1">
      <div className="smart-glide flex" style={{ transform: `translateX(${page * -100}%)` }}>
        {VERBS.map((v) => {
          const here = v.id === verb;
          return (
            <ul
              key={v.id}
              aria-label={v.label}
              inert={!here}
              className={cn(
                "grid w-full shrink-0 gap-2 @xl:auto-cols-fr @xl:grid-flow-col @xl:gap-3",
                // Turned away, it goes once it has slid off: nothing to tab into, nothing at the edge.
                here ? "visible" : "invisible transition-[visibility] duration-0 delay-[420ms]",
              )}
            >
              {functionsUnder(v.id)
                .filter((f) => offered.has(f.id))
                .map((f) => {
                  const on = f.id === fn;
                  const live = on && readiness !== null && f.id !== closed;
                  const status = f.id === closed ? NOT_OPEN : live ? readiness.text : asks(f.id);
                  return (
                    <li key={f.id} className="flex min-w-0">
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => onPick(f.id)}
                        className={cn(
                          "group flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-2xl border bg-card p-2 text-left transition-[border-color,box-shadow] duration-[var(--dur)] ease-out @xl:flex-col @xl:items-stretch",
                          on ? "border-cta shadow-[inset_0_0_0_0.5px_var(--cta)]" : "border-line-strong hover:border-cta-line hover:shadow-raise",
                          FOCUS_RING,
                        )}
                      >
                        <span
                          className={cn(
                            "flex size-12 shrink-0 items-center justify-center rounded-lg transition-colors duration-[var(--dur)] @xl:h-24 @xl:w-full",
                            on ? "bg-cta-soft" : "bg-surface group-hover:bg-cta-soft",
                          )}
                        >
                          <FunctionLogo fn={f.id} size={46} day={day} className={cn("size-6 transition-transform duration-[var(--dur-slow)] ease-out @xl:size-[46px]", on && "@xl:scale-[1.14]")} />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col @xl:gap-1 @xl:px-2 @xl:pb-2">
                          <span className="text-base font-semibold text-ink @xl:text-lg">{f.name}</span>
                          <span className="line-clamp-1 text-sm break-words text-muted @xl:line-clamp-2 @xl:min-h-11 @xl:text-base">{live && said ? said : f.about}</span>
                          <span className={cn("hidden min-h-5 items-center gap-1.5 text-sm font-medium @xl:flex", live ? STATUS[readiness.tone] : "text-muted")}>
                            {live && readiness.tone === "ready" ? <Check aria-hidden className="size-4" /> : null}
                            {live && readiness.tone === "problem" ? <TriangleAlert aria-hidden className="size-4" /> : null}
                            {status}
                          </span>
                        </span>
                        {live ? <span className={cn("shrink-0 pr-2 text-sm font-medium @xl:hidden", STATUS[readiness.tone])}>{status}</span> : null}
                      </button>
                    </li>
                  );
                })}
            </ul>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Six sentences to try, in the firm's own names: a press writes one into the box. They step aside (`away`) while someone
 * writes words of their own, and their room is kept from the start (null: the names are on their way), so nothing moves.
 */
export function Examples({ examples, day, away, onPick }: { examples: readonly Example[] | null; day: number | null; away: boolean; onPick: (example: Example) => void }) {
  return (
    <section aria-label="Sentences to try" inert={away || !examples} className={cn("@container min-h-32 pt-2 transition-opacity duration-[var(--dur-slow)] max-sm:hidden", (away || !examples) && "opacity-0")}>
      <ul className="grid gap-x-3 @xl:grid-cols-2">
        {/* Kept by what each one does, not its words: the server draws the sample's dates from a day of its own, so a
            sentence can change as the page wakes, and a press made in that moment must find the same button. */}
        {(examples ?? []).map((e) => (
          <li key={e.fn} className="min-w-0">
            <button
              type="button"
              onClick={() => onPick(e)}
              className={cn("flex h-10 w-full min-w-0 cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-base text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink", FOCUS_RING)}
            >
              <FunctionLogo fn={e.fn} size={20} day={day} />
              <span className="truncate">{e.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
