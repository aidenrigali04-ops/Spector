"use client";

import { clsx } from "clsx";
import { ArrowDownToLine, Check, ChevronLeft, ChevronRight, Clock3 } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/*
 * What a client does, as four screens standing in the page's own sky, with no device drawn around them (owner,
 * 2026-12-22). The current one is in front; the others wait beside it. All of them carry the visitor's firm: its name
 * and its color. Nothing typed here is sent.
 */

const COLORS = [
  { name: "Navy", hex: "#14284a", deep: "#0b1830" },
  { name: "Blue", hex: "#2457f5", deep: "#1538b8" },
  { name: "Green", hex: "#1c5b45", deep: "#103a2b" },
  { name: "Burgundy", hex: "#76213a", deep: "#4d1224" },
  { name: "Slate", hex: "#475569", deep: "#2b3646" },
];
const STEPS = [
  { name: "They ask", at: "Sunday, 9:40 PM", body: "The form on your website asks what you’d ask on a first call. By the time you open it, the conflict search has run." },
  { name: "They book", at: "Sunday, 9:43 PM", body: "They pick from the hours you’re open. They never see what else is on your calendar." },
  { name: "They sign", at: "Friday, 8:12 AM", body: "A link in an email opens the letter. They read it, then sign with a finger or a typed name." },
  { name: "They keep it", at: "Friday, 4:30 PM", body: "Once the firm has signed too, everyone gets the finished copy and its certificate." },
] as const;
const TIMES = ["10:00", "11:30", "2:00", "3:30"];
const DAYS = [
  ["Tue", "12"],
  ["Wed", "13"],
  ["Thu", "14"],
  ["Fri", "15"],
];

const initialsOf = (firm: string) =>
  firm
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** One screen: the design alone, rounded, with nothing around it. */
const Panel = ({ children }: { children: ReactNode }) => <div className="portal-panel flex h-[600px] w-[340px] flex-col overflow-hidden rounded-[28px] bg-white text-ink">{children}</div>;

const Crest = ({ firm, onColor = false }: { firm: string; onColor?: boolean }) => (
  <span className={clsx("grid size-10 shrink-0 place-items-center rounded-[9px] font-serif text-[17px]", onColor ? "bg-white text-(--firm)" : "bg-(--firm) text-white")}>{initialsOf(firm)}</span>
);
const Act = ({ children }: { children: ReactNode }) => <span className="flex h-[52px] items-center justify-center gap-2 rounded-xl bg-(--firm) text-[16px] font-medium text-white">{children}</span>;

function Ask({ firm }: { firm: string }) {
  return (
    <Panel>
      <div className="firm-ground px-7 pt-8 pb-8 text-white">
        <Crest firm={firm} onColor />
        <p className="mt-5 text-[17px] leading-6 break-words">{firm}</p>
        <p className="mt-1 text-[34px] leading-[1.02] font-medium tracking-[-0.045em]">How can we help?</p>
      </div>
      <div className="flex flex-1 flex-col px-7 pt-7 pb-7">
        <p className="text-[13.5px] text-ink-2">What&rsquo;s going on?</p>
        <p className="mt-1.5 border-b border-line-strong pb-4 text-[18px] leading-[1.4] tracking-[-0.015em]">I&rsquo;m moving in March and we need to work out the school week.</p>
        <p className="mt-5 text-[13.5px] text-ink-2">Who&rsquo;s on the other side?</p>
        <p className="mt-1.5 border-b-2 border-(--firm) pb-3 text-[18px] tracking-[-0.015em]">
          Aaron Chen
          <span aria-hidden="true" className="ml-0.5 inline-block h-[21px] w-[2px] translate-y-1 bg-(--firm)" />
        </p>
        <div className="mt-auto">
          <Act>Send</Act>
        </div>
      </div>
    </Panel>
  );
}

function Book({ firm, time, setTime }: { firm: string; time: string; setTime: (t: string) => void }) {
  return (
    <Panel>
      <div className="flex flex-1 flex-col px-7 pt-8 pb-7">
        <div className="flex items-center gap-3">
          <Crest firm={firm} />
          <p className="min-w-0 text-[14.5px] leading-5 break-words text-ink-2">{firm}</p>
        </div>
        <p className="mt-6 text-[34px] leading-[1.02] font-medium tracking-[-0.045em]">When can we talk?</p>
        <div aria-hidden="true" className="mt-6 grid grid-cols-4 text-center">
          {DAYS.map(([d, n]) => (
            <span key={n} className={clsx("rounded-xl py-2.5", n === "14" ? "bg-(--firm) text-white" : "text-ink")}>
              <span className="block text-[12.5px]">{d}</span>
              <span className="block text-[21px] leading-7 font-medium tracking-[-0.03em]">{n}</span>
            </span>
          ))}
        </div>
        <div role="group" aria-label="Open times on Thursday" className="mt-5 grid grid-cols-2 gap-2.5">
          {TIMES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === time}
              onClick={() => setTime(t)}
              className={clsx(
                "h-[58px] rounded-xl text-[18px] font-medium tracking-[-0.02em] ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                t === time ? "bg-white text-(--firm) ring-2 ring-(--firm)" : "text-ink ring-1 ring-line-strong hover:bg-surface",
              )}
            >
              {t}
            </button>
          ))}
        </div>
        <p aria-live="polite" className="mt-5 flex gap-2.5 text-[14.5px] leading-[1.45] text-ink-2">
          <Clock3 className="mt-0.5 size-4 shrink-0 text-(--firm)" aria-hidden="true" />
          Thursday at {time}, for 30 minutes
        </p>
        <div className="mt-auto">
          <Act>Book it</Act>
        </div>
      </div>
    </Panel>
  );
}

function Sign({ firm }: { firm: string }) {
  return (
    <Panel>
      <div className="flex flex-1 flex-col bg-[#dfe6f2] pt-6">
        <div className="mx-4 flex-1 rounded-t-[4px] bg-white px-5 pt-6 shadow-[0_10px_30px_-14px_rgb(10_30_90/0.4)]">
          <p className="flex items-center gap-2.5 text-[13px] leading-4 font-medium break-words">
            <Crest firm={firm} /> {firm}
          </p>
          <p className="mt-5 font-serif text-[19px] font-semibold tracking-[-0.015em]">Engagement letter</p>
          <p className="mt-2 font-serif text-[14.5px] leading-[1.65]">We&rsquo;ll represent you in changing the custody schedule. The advance fee is $3,000, held in our trust account until it&rsquo;s earned.</p>
        </div>
        {/* The signing sheet, risen over the letter. */}
        <div className="relative -mt-10 rounded-t-[26px] bg-white px-7 pt-6 pb-7 shadow-[0_-18px_44px_-18px_rgb(10_30_90/0.35)]">
          <p className="text-[22px] font-medium tracking-[-0.035em]">Sign here, Maya</p>
          <div className="relative mt-3 h-[112px] border-b-2 border-(--firm)">
            <span className="absolute bottom-1 left-1 font-signature text-[56px] leading-none whitespace-nowrap text-[#14284a]">Maya Chen</span>
          </div>
          <div className="mt-5">
            <Act>Finish signing</Act>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function Keep({ firm }: { firm: string }) {
  return (
    <Panel>
      <div className="firm-ground flex flex-1 flex-col px-7 pt-9 pb-7 text-white">
        <p className="text-[34px] leading-[1.02] font-medium tracking-[-0.045em]">You&rsquo;re all set, Maya.</p>
        <p className="mt-3 text-[15px] leading-[1.45] break-words">{firm} has signed too.</p>
        {/* The letter, over its certificate. */}
        <div className="relative mt-8 flex-1">
          <div className="absolute inset-x-3 top-6 h-[250px] rotate-[5deg] rounded-[4px] bg-white/45" />
          <div className="absolute inset-x-1 top-0 flex h-[262px] -rotate-2 flex-col rounded-[4px] bg-white px-5 py-6 text-ink shadow-[0_30px_50px_-20px_rgb(0_0_0/0.5)]">
            <p className="font-serif text-[18px] font-semibold">Engagement letter</p>
            <p className="mt-1 text-[13.5px] text-ink-2">Signed January 15, 2027</p>
            <div className="mt-auto flex flex-col gap-3">
              {[
                ["Maya Chen", "font-signature"],
                ["Dana Hale", "font-signature-formal"],
              ].map(([n, f]) => (
                <span key={n} className="flex items-end justify-between gap-3 border-b border-ink pb-1.5">
                  <span className={clsx("text-[32px] leading-[1.1] whitespace-nowrap text-[#14284a]", f)}>{n}</span>
                  <span className="flex items-center gap-1 pb-1 text-[12.5px] text-ink-2">
                    <Check className="size-3.5 text-ok-mark" aria-hidden="true" /> Signed
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
        <span className="flex h-[52px] items-center justify-center gap-2 rounded-xl bg-white text-[16px] font-medium text-(--firm)">
          <ArrowDownToLine className="size-4.5" aria-hidden="true" /> Save my copy
        </span>
      </div>
    </Panel>
  );
}

export function YourName() {
  const [firm, setFirm] = useState("");
  const [color, setColor] = useState(COLORS[0]!);
  const [at, setAt] = useState(1);
  const [time, setTime] = useState("2:00");
  const shown = firm.trim() || "Hale & Ortiz";
  const screens = [<Ask key="a" firm={shown} />, <Book key="b" firm={shown} time={time} setTime={setTime} />, <Sign key="s" firm={shown} />, <Keep key="k" firm={shown} />];
  const arrow = "grid size-12 place-items-center rounded-md bg-white text-ink shadow-[0_10px_24px_-10px_rgb(8_20_80/0.55)] hover:bg-[#f3f6ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-0";
  return (
    <section aria-labelledby="name-title" className={SECTION_Y}>
      <Shell>
        <div className="grid gap-9 lg:grid-cols-[minmax(0,1fr)_500px] lg:items-end lg:gap-16">
          <div>
            <h2 id="name-title" className={clsx(H2, "max-w-[14ch]")}>
              They hired you. <Soft>So they see you.</Soft>
            </h2>
            <p className={clsx(LEDE, "mt-5 max-w-[44ch]")}>Put your firm&rsquo;s name and color on it, then follow Maya from a Sunday night to a signed letter.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div>
              <label htmlFor="firm-name" className="text-[15px] font-medium text-ink">
                Your firm&rsquo;s name
              </label>
              <input
                id="firm-name"
                value={firm}
                onChange={(e) => setFirm(e.target.value)}
                maxLength={32}
                autoComplete="off"
                placeholder="Hale & Ortiz"
                className="mt-2 h-12 w-full rounded-md bg-white px-4 text-[17px] text-ink ring-1 ring-line-strong outline-none ring-inset placeholder:text-muted focus:ring-2 focus:ring-cta"
              />
            </div>
            <div role="group" aria-label="Your color" className="flex gap-1.5">
              {COLORS.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  aria-label={c.name}
                  aria-pressed={c === color}
                  onClick={() => setColor(c)}
                  style={{ background: c.hex }}
                  className="grid size-12 place-items-center rounded-md text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
                >
                  {c === color ? <Check className="size-5" aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Shell>

      <div className="relative mx-auto mt-10 max-w-[1440px] md:mt-12 md:px-8">
        <div className="relative h-[740px] md:h-[690px] overflow-hidden md:rounded-[14px]" style={{ "--firm": color.hex, "--firm-deep": color.deep } as CSSProperties}>
          <div aria-hidden="true" className="absolute inset-0">
            {/* The landing page's sky, framed on its clouds: the courthouse at its right edge stays out of view. */}
            <picture>
              <source type="image/avif" srcSet="/site/sky-1280.avif 1280w, /site/sky-1672.avif 1672w" sizes="(max-width: 767px) 1280px, 150vw" />
              <img src="/site/sky-1280.webp" alt="" width={1672} height={941} loading="lazy" decoding="async" className="absolute top-0 left-0 h-full w-[155%] max-w-none object-cover object-[0%_60%]" />
            </picture>
          </div>
          {screens.map((screen, i) => (
            <div
              key={i}
              inert={i !== at}
              aria-label={STEPS[i]!.name}
              role="group"
              className="portal-slot"
              style={{ "--off": i - at, "--far": Math.abs(i - at), zIndex: 10 - Math.abs(i - at) } as CSSProperties}
            >
              {screen}
            </div>
          ))}
          <div className="absolute inset-x-5 bottom-5 z-20 flex justify-between md:inset-x-8 md:top-1/2 md:bottom-auto md:-translate-y-1/2">
            <button type="button" aria-label="Previous step" disabled={at === 0} onClick={() => setAt(at - 1)} className={arrow}>
              <ChevronLeft className="size-5" />
            </button>
            <button type="button" aria-label="Next step" disabled={at === STEPS.length - 1} onClick={() => setAt(at + 1)} className={arrow}>
              <ChevronRight className="size-5" />
            </button>
          </div>
        </div>
      </div>

      <Shell>
        <ol className="mt-8 grid grid-cols-2 gap-x-6 gap-y-7 lg:grid-cols-4 lg:gap-x-8">
          {STEPS.map((s, i) => (
            <li key={s.name}>
              <button
                type="button"
                aria-pressed={i === at}
                onClick={() => setAt(i)}
                className={clsx("block w-full border-t-[3px] pt-4 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta", i === at ? "border-cta" : "border-line-strong hover:border-[#9db2e8]")}
              >
                <span className={clsx("block text-[22px] leading-tight font-medium tracking-[-0.035em] md:text-[26px]", i === at ? "text-ink" : "text-muted")}>{s.name}</span>
                <span className="mt-1 block text-[14.5px] text-muted">{s.at}</span>
              </button>
              <p className="mt-2.5 text-[15.5px] leading-[1.6] text-ink-2 max-lg:hidden">{s.body}</p>
            </li>
          ))}
        </ol>
        <p aria-live="polite" className="mt-6 min-h-[5em] text-[16px] leading-[1.6] text-ink-2 lg:hidden">
          {STEPS[at]!.body}
        </p>
        <SampleNote>What you type stays on this page. Maya Chen is fictional.</SampleNote>
      </Shell>
    </section>
  );
}
