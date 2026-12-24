"use client";

import { clsx } from "clsx";
import { CircleCheck } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { ChatAnswerCard } from "@/components/results/chat-answer-card";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import { scrollWithin } from "@/lib/scroll-within";
import { quotesIn } from "./contract-samples";
import { CLIENTS, LETTER, LETTER_ASKS } from "./letter-sample";

const RATE = "Fee.HourlyRate";

/** The letter with its fields drawn: filled ones tinted, a blank one marked, and the passage an answer quotes. */
function Letter({ values, mark }: { values: Record<string, string>; mark: string | null }) {
  return (
    <div className="prose-legal flex flex-col gap-3 text-[14.5px]">
      {LETTER.split(/\n\n+/).map((block, i) => {
        const level = /^(#+) /.exec(block)?.[1]?.length ?? 0;
        const inside = <Words text={block.slice(level ? level + 1 : 0)} mark={mark} values={values} />;
        if (level === 1) return <h2 key={i} className="pb-1 text-[1.45em] leading-tight font-semibold">{inside}</h2>;
        if (level === 2) return <h3 key={i} className="pt-2 text-[1.08em] font-semibold">{inside}</h3>;
        return <p key={i}>{inside}</p>;
      })}
    </div>
  );
}

/** A field tints as it fills (its key holds its value, so a new one draws anew). A quote never runs across a field. */
function Words({ text, mark, values }: { text: string; mark: string | null; values: Record<string, string> }) {
  return text.split(/(\{\{[^}]+\}\})/).map((part, j) => {
    const key = /^\{\{(.+)\}\}$/.exec(part)?.[1];
    if (key !== undefined) {
      const value = values[key];
      return (
        <span key={`${j}-${value ?? ""}`} className={clsx("field", value ? "field-new" : "field-blank")}>
          {value ?? "[Hourly rate]"}
        </span>
      );
    }
    const at = mark ? part.indexOf(mark) : -1;
    if (!mark || at < 0) return <Fragment key={j}>{part}</Fragment>;
    return (
      <Fragment key={j}>
        {part.slice(0, at)}
        <mark data-passage className="rounded-xs bg-warn-soft px-0.5 text-ink shadow-[0_0_0_1px_var(--warn-line)]">
          {mark}
        </mark>
        {part.slice(at + mark.length)}
      </Fragment>
    );
  });
}

/** One firm's letter for any of three clients: the facts fill in, a blank holds it back, and Spector answers about it. */
export function DraftDemo() {
  const [client, setClient] = useState(0);
  const [rate, setRate] = useState<string | null>(null);
  const [ask, setAsk] = useState(0);
  const [mark, setMark] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const preview = usePreviewState("document");
  const { answer } = LETTER_ASKS[ask]!;
  const { values: known, rate: usual } = CLIENTS[client]!;
  const values: Record<string, string> = { ...known, ...(rate ? { [RATE]: rate } : {}) };
  const smooth = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

  useEffect(() => {
    if (mark) scrollWithin(page.current?.querySelector<HTMLElement>("[data-passage]"), { block: "center", behavior: smooth() });
  }, [mark]);

  return (
    <div className="stage-panel grid lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)]">
      <div className="relative z-[1] bg-[#eef2f9] max-lg:sticky max-lg:top-[60px] max-lg:h-[250px] max-lg:shadow-[0_10px_20px_-14px_rgb(16_34_54/0.5)] lg:order-last">
        <div ref={page} tabIndex={0} role="region" aria-label="The engagement letter" className="absolute inset-0 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta">
          <div className="mx-auto min-h-full max-w-[540px] bg-white px-6 py-7 shadow-[0_0_0_1px_rgb(16_34_54/0.05)] sm:px-11 sm:py-11 lg:my-7">
            <Letter values={values} mark={mark} />
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col px-5 pt-6 pb-6 sm:px-9 sm:pt-8 lg:min-h-[700px]">
        <fieldset>
          <legend className="text-[15px] font-medium text-ink">Who is this letter for?</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {CLIENTS.map((c, i) => (
              <label
                key={c.name}
                className={clsx(
                  "flex min-h-12 cursor-pointer flex-col justify-center rounded-md px-3.5 py-2 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cta",
                  i === client ? "bg-[#14284a] text-white" : "bg-surface text-ink hover:bg-[#e6ecf6]",
                )}
              >
                <input
                  type="radio"
                  name="letter-client"
                  checked={i === client}
                  onChange={() => {
                    setClient(i);
                    setRate(null);
                    setMark(null);
                  }}
                  className="sr-only"
                />
                <span className="text-[14.5px] leading-5 font-medium">{c.name}</span>
                <span className={clsx("text-[13px] leading-[18px]", i === client ? "text-white/85" : "text-ink-2")}>{c.matter}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div aria-live="polite" className="mt-6 border-y border-line py-5 text-[15px]">
          {rate ? (
            <p className="flex min-h-11 items-center gap-2 text-ink">
              <CircleCheck className="size-4.5 shrink-0 text-ok-mark" aria-hidden="true" />
              <span>
                Every field is filled. It waits for a lawyer&rsquo;s approval next.{" "}
                <button type="button" onClick={() => setRate(null)} className="rounded-sm font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta focus-visible:outline-2 focus-visible:outline-cta">
                  Clear the rate
                </button>
              </span>
            </p>
          ) : (
            <p className="flex flex-wrap items-center gap-x-4 gap-y-3 text-ink">
              <span>
                One thing is left before it can be sent: <b className="font-medium">Hourly rate is empty.</b>
              </span>
              <button
                type="button"
                onClick={() => {
                  setRate(usual);
                  setMark(null);
                  requestAnimationFrame(() => scrollWithin([...(page.current?.querySelectorAll<HTMLElement>(".field") ?? [])].find((f) => f.textContent === usual), { block: "center", behavior: smooth() }));
                }}
                className="site-blue min-h-10 rounded-md px-4 text-[14.5px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
              >
                Fill in {usual}
              </button>
            </p>
          )}
        </div>

        <p className="mt-6 text-[15px] font-medium text-ink">Ask Spector about this agreement</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {LETTER_ASKS.map((a, i) => (
            <button
              key={a.ask}
              type="button"
              aria-pressed={i === ask}
              onClick={() => {
                setAsk(i);
                setMark(null);
              }}
              className={clsx(
                "min-h-10 rounded-md px-3.5 text-left text-[14.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                i === ask ? "bg-cta-soft text-cta-ink" : "bg-surface text-ink hover:bg-[#e6ecf6]",
              )}
            >
              {a.ask}
            </button>
          ))}
        </div>
        <div aria-live="polite" className="mt-6">
          <PreviewContext.Provider value={preview}>
            <ChatAnswerCard answer={answer} sources={Object.fromEntries(quotesIn(answer).map(({ key }) => [key, { citation: null, quote: "exact" as const }]))} final onOpenQuote={setMark} />
          </PreviewContext.Provider>
        </div>
        <p className="mt-auto pt-6 text-[13px] text-muted">The firm and its clients are fictional, and the answers were written ahead of time.</p>
      </div>
    </div>
  );
}
