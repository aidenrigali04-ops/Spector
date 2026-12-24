"use client";

import { clsx } from "clsx";
import { Lock, Plus, X } from "lucide-react";
import { useState } from "react";
import { siteButton } from "../buttons";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/* ---------- An hour in tenths ---------- */

const RATE = 400_00;

export function Tenths() {
  const [minutes, setMinutes] = useState(14);
  const tenths = Math.ceil(minutes / 6);
  return (
    <section aria-labelledby="tenths-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="tenths-title" className={clsx(H2, "max-w-[15ch]")}>
            The six minutes <Soft>you forgot to write down.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>Start the timer from any page and stop it when you hang up. It knows the matter, rounds up to a tenth of an hour, and finds the right rate. Drag to change the call.</p>
        </div>
        <div className="mt-12 grid items-end gap-x-6 gap-y-3 sm:grid-cols-[1.15fr_1fr_1.35fr] md:mt-14">
          <p className="text-[52px] leading-none font-medium tracking-[-0.055em] text-ink tabular-nums md:text-[84px]">
            {minutes}
            <span className="ml-2 text-[20px] tracking-[-0.02em] text-ink-2 md:text-[26px]">{minutes === 1 ? "minute" : "minutes"}</span>
          </p>
          <p className="text-[52px] leading-none font-medium tracking-[-0.055em] text-ink tabular-nums md:text-[84px]">
            {(tenths / 10).toFixed(1)}
            <span className="ml-2 text-[20px] tracking-[-0.02em] text-ink-2 md:text-[26px]">hours</span>
          </p>
          <p className="text-[52px] leading-none font-medium tracking-[-0.055em] text-cta tabular-nums sm:text-right md:text-[84px]">{money((RATE / 10) * tenths)}</p>
        </div>
        <div className="mt-10">
          <div aria-hidden="true" className="grid h-20 grid-cols-10 gap-1 md:h-28">
            {Array.from({ length: 10 }, (_, i) => {
              // How much of this six minutes the call used; the rest of it is still billed.
              const used = Math.min(6, Math.max(0, minutes - i * 6)) / 6;
              return (
                <span key={i} className={clsx("relative overflow-hidden rounded-[3px] transition-colors", i < tenths ? "bg-[#b9cbff]" : "bg-[#e6ecf5]")}>
                  <span className="absolute inset-y-0 left-0 bg-cta" style={{ width: `${used * 100}%` }} />
                </span>
              );
            })}
          </div>
          <input type="range" min={1} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Length of the call in minutes" aria-valuetext={`${minutes} minutes, billed as ${(tenths / 10).toFixed(1)} hours`} className="scrub mt-3" />
          <p className="mt-2 flex justify-between text-[14px] text-muted">
            <span>One minute</span>
            <span>One hour, at Priya&rsquo;s {money(RATE).replace(".00", "")}</span>
          </p>
        </div>
      </Shell>
    </section>
  );
}

/* ---------- The invoice, made from the work ---------- */

interface Work {
  id: string;
  date: string;
  who: string;
  what: string;
  tenths?: number;
  rate?: number;
  cents: number;
}
const w = (id: string, date: string, who: string, what: string, tenths: number, rate: number): Work => ({ id, date, who, what, tenths, rate, cents: (tenths * rate) / 10 });
const WORK: Work[] = [
  w("call", "Dec 1", "Dana Hale", "Call with client about the rent increase", 4, 450_00),
  w("lease", "Dec 3", "Priya Shah", "Read the lease and marked the notice clause", 12, 400_00),
  w("letter", "Dec 8", "Priya Shah", "Drafted the letter to Harbor Point", 21, 400_00),
  { id: "fee", date: "Dec 9", who: "Expense", what: "Filing fee, with receipt", cents: 195_00 },
];

export function MakeInvoice() {
  const [on, setOn] = useState<string[]>(["call", "lease"]);
  const [final, setFinal] = useState(false);
  const [note, setNote] = useState("");
  const lines = WORK.filter((x) => on.includes(x.id));
  const total = lines.reduce((s, x) => s + x.cents, 0);
  const left = WORK.length - lines.length;
  return (
    <section aria-labelledby="make-title" className={SECTION_Y}>
      <Shell className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <h2 id="make-title" className={H2}>
            The work is done. <Soft>So is the invoice.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[44ch]")}>Everything unbilled on the matter is waiting in one list. Put it on the draft and it leaves the list, so it can&rsquo;t be billed twice.</p>
          <h3 className="mt-9 flex items-baseline justify-between text-[16px] font-medium text-ink">
            Unbilled on Ellis <span className="text-[14.5px] font-normal text-muted">{left ? `${left} left` : "Nothing left"}</span>
          </h3>
          <ul className="mt-3 border-t border-line-strong">
            {WORK.map((x) => {
              const added = on.includes(x.id);
              return (
                <li key={x.id} className={clsx("flex min-h-[76px] items-center gap-4 border-b border-line-strong py-3", added && "text-muted")}>
                  <span className="min-w-0 flex-1 text-[15.5px] leading-[1.45]">
                    <span className={clsx("block", !added && "text-ink")}>{x.what}</span>
                    <span className="text-[14px] text-muted">
                      {x.who}
                      {x.tenths ? `, ${(x.tenths / 10).toFixed(1)} hours` : ""}
                    </span>
                  </span>
                  {added ? (
                    <span className="text-[14px]">On the draft</span>
                  ) : (
                    <button
                      type="button"
                      disabled={final}
                      onClick={() => {
                        setOn([...on, x.id]);
                        setNote(`Added. The total is now ${money(total + x.cents)}.`);
                      }}
                      aria-label={`Add “${x.what}”`}
                      className="site-lift grid size-11 shrink-0 place-items-center rounded-md bg-paper text-cta-ink hover:bg-[#f8faff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta disabled:opacity-40"
                    >
                      <Plus className="size-5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <article aria-label="The invoice" className="paper flex min-h-[640px] flex-col px-5 py-8 sm:px-12 sm:py-12">
            <header className="flex flex-wrap items-start justify-between gap-4">
              <p className="text-[20px] font-semibold tracking-[-0.025em] text-ink">Hale &amp; Ortiz</p>
              <p className="text-right text-[15px] text-ink-2">
                <b className="flex items-center justify-end gap-2 text-[17px] font-medium text-ink">
                  {final ? <Lock className="size-4 text-cta" aria-hidden="true" /> : null}
                  {final ? "HO-2026-0421" : "Draft"}
                </b>
                {final ? "Issued December 22, due January 21" : "No number until it’s final"}
              </p>
            </header>
            <p className="mt-9 text-[15px] leading-6 text-ink-2">
              Billed to <span className="text-ink">Jordan Ellis</span>
              <br />
              For <span className="text-ink">Ellis lease dispute</span>
            </p>
            <ul className="mt-7 flex-1 border-t border-ink">
              {lines.map((x) => (
                <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto_28px] items-start gap-x-3 border-b border-line py-4 text-[15.5px] leading-[1.45] sm:grid-cols-[58px_minmax(0,1fr)_auto_28px]">
                  <span className="text-muted max-sm:hidden">{x.date}</span>
                  <span className="text-ink">
                    {x.what}
                    <span className="block text-[14px] text-muted">
                      {x.who}
                      {x.tenths && x.rate ? `, ${(x.tenths / 10).toFixed(1)} × ${money(x.rate).replace(".00", "")}` : ""}
                    </span>
                  </span>
                  <span className="text-ink tabular-nums">{money(x.cents)}</span>
                  <button
                    type="button"
                    aria-label={`Take off “${x.what}”`}
                    onClick={() => {
                      if (final) return setNote("It’s final, so its lines can’t change. To correct it, void it. Its number stays on record.");
                      setOn(on.filter((id) => id !== x.id));
                      setNote(`Taken off. The total is now ${money(total - x.cents)}.`);
                    }}
                    className="grid size-7 place-items-center rounded-sm text-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-cta"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
              {lines.length === 0 ? <li className="py-10 text-center text-[15.5px] text-muted">Add some work from the list.</li> : null}
            </ul>
            <p className="mt-6 flex items-baseline justify-between text-ink">
              <span className="text-[17px]">Total</span>
              <span className="text-[34px] font-medium tracking-[-0.045em] tabular-nums sm:text-[44px]">{money(total)}</span>
            </p>
          </article>
          <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
            {final ? (
              <button
                type="button"
                onClick={() => {
                  setFinal(false);
                  setOn(["call", "lease"]);
                  setNote("");
                }}
                className={siteButton("secondary", "shrink-0")}
              >
                Start over
              </button>
            ) : (
              <button
                type="button"
                disabled={!lines.length}
                onClick={() => {
                  setFinal(true);
                  setNote("Dana approved it, so it has a number. Now try taking a line off.");
                }}
                className={siteButton("primary", "shrink-0 disabled:opacity-50")}
              >
                Approve as Dana
              </button>
            )}
            <p aria-live="polite" className="min-h-12 max-w-[46ch] text-[15.5px] leading-6 text-ink-2 sm:flex sm:items-center">
              {note || "Only the matter’s lead attorney, an owner or an admin can make it final."}
            </p>
          </div>
          <SampleNote className="mt-2!">A sample matter. Everyone here is fictional.</SampleNote>
        </div>
      </Shell>
    </section>
  );
}
