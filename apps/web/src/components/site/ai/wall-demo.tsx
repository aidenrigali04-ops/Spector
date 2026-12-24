"use client";

import { clsx } from "clsx";
import { Lock, Users } from "lucide-react";
import { useState } from "react";
import { ChatAnswerCard } from "@/components/results/chat-answer-card";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import { Face } from "../frame";
import { quotesIn } from "./contract-samples";
import { Passage, type Pressed } from "./passage";
import { canOpen, DESKS, MATTERS, NOTHING, WALL_ASKS, type Desk } from "./wall-sample";

/**
 * One question from two desks. The matters each person can ask about are on the right; the one behind a wall isn't on
 * Theo's list, and a blue wall stands there for the reader's sake only.
 */
export function WallDemo() {
  const [desk, setDesk] = useState<Desk>("dana");
  const [at, setAt] = useState(0);
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const preview = usePreviewState("document");
  const who = DESKS.find((d) => d.id === desk)!;
  const ask = WALL_ASKS[at]!;
  const open = canOpen(desk, MATTERS.find((m) => m.id === ask.matter)!);
  const answer = open ? ask.answer : NOTHING;
  const count = MATTERS.filter((m) => canOpen(desk, m)).length;

  return (
    <div className="stage-panel">
      <fieldset className="grid grid-cols-2 border-b border-line lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
        <legend className="sr-only">Who’s asking</legend>
        {DESKS.map((d, i) => (
          <label
            key={d.id}
            className={clsx(
              "relative flex min-h-[76px] cursor-pointer items-center gap-3 px-4 py-3.5 transition-colors has-focus-visible:outline-2 has-focus-visible:-outline-offset-4 has-focus-visible:outline-cta max-sm:flex-col max-sm:items-start max-sm:gap-2 sm:px-8",
              i > 0 && "border-l border-line",
              d.id === desk ? "bg-white" : "bg-[#eef2f9] hover:bg-[#f6f8fc]",
            )}
          >
            <input type="radio" name="desk" checked={d.id === desk} onChange={() => { setDesk(d.id); setPressed(null); }} className="sr-only" />
            {d.id === desk ? <span aria-hidden="true" className="absolute inset-x-0 -bottom-px h-0.5 bg-cta" /> : null}
            <Face initials={d.initials} tint={d.tint} className={clsx("size-9! text-[12px]!", d.id !== desk && d.tint === "grey" && "bg-white!")} />
            <span className="min-w-0 leading-[1.3]">
              <b className="block text-[15.5px] font-medium text-ink">{d.name} asks</b>
              <span className="block text-[13.5px] text-ink-2">{d.line}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col px-5 pt-6 pb-6 sm:px-9 sm:pt-8 lg:min-h-[560px]">
          <div role="group" aria-label="The question" className="flex flex-wrap gap-2">
            {WALL_ASKS.map((a, i) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={i === at}
                onClick={() => {
                  setAt(i);
                  setPressed(null);
                }}
                className={clsx(
                  "min-h-10 rounded-md px-3.5 text-left text-[14.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                  i === at ? "bg-cta-soft text-cta-ink" : "bg-surface text-ink hover:bg-[#e6ecf6]",
                )}
              >
                {a.ask}
              </button>
            ))}
          </div>
          <div aria-live="polite" className="mt-7">
            <PreviewContext.Provider value={preview}>
              <ChatAnswerCard
                key={`${desk}-${at}`}
                answer={answer}
                sources={open && !("kind" in ask.answer) ? Object.fromEntries(quotesIn(ask.answer).map(({ key }) => [key, { citation: null, quote: "exact" as const }])) : {}}
                final
                onOpenQuote={(words) => setPressed((p) => ({ words, n: (p?.n ?? 0) + 1 }))}
              />
            </PreviewContext.Provider>
            {open ? null : <p className="mt-6 max-w-[46ch] border-t border-line pt-5 text-[15px] leading-[1.6] text-ink-2">It&rsquo;s the answer Theo would get if there were no such matter. Nothing says a door is closed.</p>}
          </div>
          <p className="mt-auto pt-6 text-[13px] text-muted">A sample firm. The people and matters are fictional, and the answers were written ahead of time.</p>
        </div>
        <div className="min-w-0 overflow-hidden bg-[#eef2f9] px-4 pt-6 pb-6 sm:px-7 sm:pt-8">
          <h2 className="px-2 text-[17px] font-medium tracking-[-0.02em] text-ink">Matters {who.first} can ask about</h2>
          <p className="mt-0.5 px-2 text-[15px] text-ink-2">{["None", "One", "Two", "Three", "Four"][count]} on the list</p>
          <ul className="mt-5 flex flex-col gap-2.5">
            {MATTERS.map((m) => {
              const used = open && m.id === ask.matter;
              const Icon = m.access === "Walled" ? Lock : Users;
              if (!canOpen(desk, m)) {
                return (
                  <li key={m.id} className="wall-block">
                    <span className="block text-[20px] leading-[1.25] font-medium tracking-[-0.025em]">{m.name} is behind this wall.</span>
                    <span className="mt-1.5 block max-w-[38ch] text-[15px] leading-[1.5]">We drew it for you. {who.first} only sees a shorter list.</span>
                  </li>
                );
              }
              return (
                <li key={m.id} className={clsx("rounded-lg px-4 sm:px-5", used ? "bg-white py-4 shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_10px_24px_-16px_rgb(16_34_54/0.45)]" : "bg-white/55 py-3.5")}>
                  <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className={clsx("text-[15.5px]", used ? "font-medium text-ink" : "text-ink-2")}>{m.name}</span>
                    <span className="flex items-center gap-1.5 text-[13.5px] text-ink-2">
                      <Icon className="size-3.5" aria-hidden="true" /> {m.access}
                    </span>
                  </p>
                  {used ? (
                    <div className="took mt-3 border-t border-line pt-3">
                      <p className="text-[13.5px] leading-5 text-ink-2">{ask.from}</p>
                      <Passage text={ask.passage} words={"kind" in ask.answer ? [] : quotesIn(ask.answer).map((q) => q.quote)} pressed={pressed} className="mt-1.5" />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
