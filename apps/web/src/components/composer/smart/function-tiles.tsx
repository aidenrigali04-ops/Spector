"use client";

import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Example } from "@/lib/smart/examples";
import { functionsUnder, verbOf, VERBS, type FunctionId, type VerbId } from "@/lib/smart/functions";
import type { Readiness } from "@/lib/smart/plan";
import {
  BookOpen,
  CalendarDays,
  Compass,
  FileSearch,
  FileSignature,
  FileText,
  Mic,
  Quote,
  Receipt,
  Send,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { FunctionLogo } from "./function-logo";

/*
 * Under the box on Home: the three things the verb in front does, on a page that turns with the slider. The one Send
 * will do is lit, and says what the sentence has given it and what it still wants.
 */

/*
 * A tile's picture (owner, 2026-12-26): a slice of the landing page's sky (components/site/sky.tsx, the same washed
 * photograph), with the function's sign drawn on it in white. The three tiles of a page show the left, middle and
 * right of one sky; `.smart-sky` in smart.css frames it.
 */
const SIGN: Readonly<Record<FunctionId, LucideIcon>> = {
  ask: Sparkles,
  research: BookOpen,
  strategy: Compass,
  citations: Quote,
  review: FileSearch,
  conflicts: Users,
  draft: FileText,
  agreement: FileSignature,
  message: Send,
  invoice: Receipt,
  event: CalendarDays,
  debrief: Mic,
};
/** Where in the sky each tile looks: the near cloud, the cloud bank, the courthouse. */
const SLICE = ["0% 66%", "24% 100%", "100% 66%"];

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
    <section aria-label="What Spector can do" className="@container -mx-1 -mt-2 overflow-hidden p-1">
      <div className="smart-glide flex" style={{ transform: `translateX(${page * -100}%)` }}>
        {VERBS.map((v) => {
          const here = v.id === verb;
          return (
            <ul
              key={v.id}
              aria-label={v.label}
              inert={!here}
              className={cn(
                "flex w-full shrink-0 flex-wrap items-center justify-center gap-x-14 gap-y-2.5 @max-xl:gap-x-3",
                // Turned away, it goes once it has slid off: nothing to tab into, nothing at the edge.
                here ? "visible" : "invisible transition-[visibility] duration-0 delay-[420ms]",
              )}
            >
              {functionsUnder(v.id)
                .filter((f) => offered.has(f.id))
                .map((f, at) => {
                  const on = f.id === fn;
                  const Sign = SIGN[f.id];
                  const live = on && readiness !== null && f.id !== closed;
                  const status = f.id === closed ? NOT_OPEN : live ? readiness.text : asks(f.id);
                  return (
                    <li key={f.id} className="flex min-w-0">
                      {/* A pill (owner, 2026-12-27): the picture and the name, three across. What it does and what it still
                          needs are its tooltip and are read out; a dot marks one that can't go as it stands. */}
                      <button
                        type="button"
                        aria-pressed={on}
                        title={[live && said ? said : f.about, status].filter(Boolean).join(" · ")}
                        onClick={() => onPick(f.id)}
                        className={cn(
                          "group flex h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-full border py-1 pr-4 pl-1 text-left transition-[background-color,border-color,box-shadow] duration-150 ease-out",
                          on ? "border-cta-line bg-cta-soft" : "border-transparent bg-card shadow-xs hover:bg-surface hover:shadow-raise",
                          FOCUS_RING,
                        )}
                      >
                        <span
                          style={{ backgroundPosition: `0 0, 0 0, ${SLICE[at % SLICE.length]}` }}
                          className={cn("smart-sky flex size-8 shrink-0 items-center justify-center rounded-full text-white", on && "smart-sky-on")}
                        >
                          <Sign aria-hidden strokeWidth={1.75} className="size-4 drop-shadow-[0_1px_2px_rgb(9_40_130/0.45)]" />
                        </span>
                        <span className="truncate text-sm font-medium text-ink">{f.name}</span>
                        <span className="sr-only">{live && said ? said : f.about}</span>
                        {status ? <span className="sr-only">{status}</span> : null}
                        {live && readiness.tone !== "ready" ? <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full bg-current", STATUS[readiness.tone])} /> : null}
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
export function Examples({ examples, verb, day, away, onPick }: { examples: readonly Example[] | null; verb: VerbId; day: number | null; away: boolean; onPick: (example: Example) => void }) {
  // Only the sentences for the tab in front are shown (owner, 2026-12-27), three at most; a tab with none shows the
  // first three. The rest stay in the page, hidden, so a press finds the same button as the page wakes.
  const all = examples ?? [];
  const own = all.filter((e) => verbOf(e.fn) === verb);
  const shown = new Set((own.length > 0 ? own : all).slice(0, 3).map((e) => e.fn));
  return (
    <section aria-label="Sentences to try" inert={away || !examples} className={cn("@container min-h-28 pt-4 transition-opacity duration-[var(--dur-slow)] max-sm:hidden", (away || !examples) && "opacity-0")}>
      <ul className="mx-auto flex max-w-[30rem] flex-col">
        {/* Kept by what each one does, not its words: the server draws the sample's dates from a day of its own, so a
            sentence can change as the page wakes, and a press made in that moment must find the same button. */}
        {all.map((e) => (
          <li key={e.fn} className={cn("min-w-0", !shown.has(e.fn) && "hidden")}>
            <button
              type="button"
              onClick={() => onPick(e)}
              className={cn("flex h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink", FOCUS_RING)}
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
