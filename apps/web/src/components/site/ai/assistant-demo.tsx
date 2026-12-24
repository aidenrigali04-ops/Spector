"use client";

import { CHECK_LABELS, isGeneralAnswer, type CheckKind } from "@spector/core";
import { clsx } from "clsx";
import { Check, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChatAnswerCard } from "@/components/results/chat-answer-card";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import type { SourceState } from "@/lib/chat-turns";
import { ASSISTANT, PLACES, TELLABS, type AssistantSample, type Place, type Taken } from "./assistant-samples";
import { Passage, type Pressed } from "./passage";

/** How long each place is looked at before the next. */
const STEP = 700;
const stillWanted = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The places an answer drew on, in the order they're listed. */
const placesOf = (s: AssistantSample) => PLACES.map((p) => p.id).filter((id) => s.took[id]);

/** What each source's check said, for the places reached so far. */
function sourcesFor(s: AssistantSample, reached: Place[]): Record<string, SourceState> {
  if (isGeneralAnswer(s.answer)) return {};
  const items = [...s.answer.why.map((w, i) => [`why:${i}`, w.source] as const), ...s.answer.missing.map((m, i) => [`missing:${i}`, m.source] as const)];
  return Object.fromEntries(
    items.flatMap(([key, source]): [string, SourceState][] => {
      if (source.kind === "document" && reached.includes("file")) return [[key, { citation: null, quote: "exact" }]];
      if (source.kind === "case" && reached.includes("cases")) return [[key, { citation: TELLABS, quote: null }]];
      return [];
    }),
  );
}

/**
 * Three questions, and beside each answer the places Spector can read on a matter: the ones it used come forward with
 * the words it took, and the rest stay flat. Pressing a source in the answer goes to its words.
 */
export function AssistantDemo() {
  const [at, setAt] = useState(0);
  const sample = ASSISTANT[at]!;
  const places = placesOf(sample);
  /** How many places have been looked at. The page arrives with all of them done. */
  const [done, setDone] = useState(places.length);
  const [pressed, setPressed] = useState<(Pressed & { place: Place }) | null>(null);
  const rows = useRef<Partial<Record<Place, HTMLLIElement | null>>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const preview = usePreviewState("document");
  const reached = places.slice(0, done);

  useEffect(() => () => clearTimeout(timer.current), []);

  function play(index: number) {
    clearTimeout(timer.current);
    const total = placesOf(ASSISTANT[index]!).length;
    setAt(index);
    setPressed(null);
    if (stillWanted()) return setDone(total);
    const step = (i: number) => {
      setDone(i);
      if (i < total) timer.current = setTimeout(() => step(i + 1), STEP);
    };
    step(0);
  }

  /** Goes to a place, and rings the words a source quotes there, or the place itself. */
  function show(place: Place, words: string | null = null) {
    clearTimeout(timer.current);
    setDone(places.length);
    setPressed((p) => ({ place, words, n: (p?.n ?? 0) + 1 }));
    requestAnimationFrame(() => rows.current[place]?.scrollIntoView({ block: window.innerWidth < 1024 ? "center" : "nearest", behavior: stillWanted() ? "auto" : "smooth" }));
  }

  return (
    <div className="stage-panel">
      <div role="tablist" aria-label="Sample questions" className="flex gap-5 overflow-x-auto border-b border-line px-5 [scrollbar-width:none] sm:gap-8 sm:px-8">
        {ASSISTANT.map((s, i) => (
          <button
            key={s.tab}
            type="button"
            role="tab"
            id={`assistant-tab-${i}`}
            aria-selected={i === at}
            aria-controls="assistant-panel"
            tabIndex={i === at ? 0 : -1}
            onClick={() => play(i)}
            onKeyDown={(e) => {
              const to = e.key === "ArrowRight" ? (i + 1) % ASSISTANT.length : e.key === "ArrowLeft" ? (i + ASSISTANT.length - 1) % ASSISTANT.length : -1;
              if (to < 0) return;
              e.preventDefault();
              play(to);
              document.getElementById(`assistant-tab-${to}`)?.focus();
            }}
            className={clsx(
              "-mb-px h-[54px] shrink-0 border-b-2 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cta sm:text-[15px]",
              i === at ? "border-cta text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {s.tab}
          </button>
        ))}
      </div>
      <div id="assistant-panel" role="tabpanel" aria-labelledby={`assistant-tab-${at}`} className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        <div className="flex min-w-0 flex-col px-5 pt-6 pb-6 sm:px-9 sm:pt-8 lg:min-h-[690px]">
          <p className="mb-6 ml-auto max-w-[88%] rounded-xl bg-surface px-4 py-2.5 text-[15px] text-ink">{sample.ask}</p>
          <PreviewContext.Provider value={{ ...preview, openCitation: () => show("cases") }}>
            <ChatAnswerCard answer={sample.answer} sources={sourcesFor(sample, reached)} final={done >= places.length} onOpenQuote={(quote) => show("file", quote)} />
          </PreviewContext.Provider>
          <p className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-6 text-[13px] text-muted">
            <span>{sample.note}</span>
            {places.length ? (
              <button
                type="button"
                onClick={() => play(at)}
                className="tap-target inline-flex items-center gap-1.5 rounded-sm font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" /> Watch it look
              </button>
            ) : null}
          </p>
        </div>
        <div className="bg-[#eef2f9] px-4 pt-6 pb-5 sm:px-7 sm:pt-8 lg:order-first">
          <h2 className="px-2 text-[17px] font-medium tracking-[-0.02em] text-ink">What Spector can read on this matter</h2>
          <p aria-live="polite" className="mt-1 min-h-6 px-2 text-[15px] text-ink-2">
            {done >= places.length ? sample.used : "Looking…"}
          </p>
          <ul className="mt-4 flex flex-col">
            {PLACES.map(({ id, name, holds }) => {
              const took = reached.includes(id) ? sample.took[id] : undefined;
              return (
                <li
                  key={id}
                  ref={(el) => {
                    rows.current[id] = el;
                  }}
                  className={clsx("relative scroll-my-24", took ? "my-1.5 rounded-lg bg-white px-4 py-4 shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_10px_24px_-16px_rgb(16_34_54/0.45)] sm:px-5" : "px-2 py-[9px]")}
                >
                  {pressed?.place === id && !pressed.words ? <span key={pressed.n} aria-hidden="true" className="took-ring" /> : null}
                  <p className={clsx("text-[15px] leading-5", took ? "font-medium text-ink" : "text-ink-2")}>{name}</p>
                  {took ? <Took took={took} checks={id === "cases"} pressed={pressed} /> : <p className="text-[13.5px] leading-5 text-muted">{holds}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** The checks a case goes through, in the app's words; one that didn't apply isn't listed. */
const RAN = (Object.keys(CHECK_LABELS) as CheckKind[]).filter((k) => TELLABS.checks[k]?.outcome === "pass");
const SAID: Partial<Record<CheckKind, string>> = { treatment: "No sign it was overruled" };

function Took({ took, checks, pressed }: { took: Taken; checks: boolean; pressed: Pressed | null }) {
  return (
    <div className="took">
      <p className="text-[13.5px] leading-5 text-ink-2">{took.from}</p>
      {"facts" in took ? (
        <ul className="mt-2.5 border-t border-line">
          {took.facts.map((f) => (
            <li key={f} className="border-b border-line py-2 text-[14.5px] leading-5 text-ink last:border-b-0 last:pb-0">
              {f}
            </li>
          ))}
        </ul>
      ) : (
        <Passage text={took.passage} words={took.words} pressed={pressed} className="mt-2.5" />
      )}
      {checks ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-3">
          {RAN.map((k) => (
            <li key={k} className="flex items-center gap-1.5 text-[13.5px] text-ink">
              <Check className="size-3.5 shrink-0 text-ok-mark" aria-hidden="true" /> {SAID[k] ?? CHECK_LABELS[k]}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
