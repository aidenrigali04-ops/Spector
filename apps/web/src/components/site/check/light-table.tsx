"use client";

import { clsx } from "clsx";
import { Check, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";

/*
 * The check itself, by hand. The lawyer's page is on tracing paper; the visitor slides it over the state's record, and
 * whatever isn't the same shows double. The slider's thumb stays under the sheet it moves. The person, the numbers and
 * the record are invented.
 */

interface Lines {
  name: string;
  number: string;
  status: string;
}
type Line = keyof Lines;

const LINES: { key: Line; label: string; same: string; differs: string }[] = [
  { key: "name", label: "Name", same: "Same name", differs: "Different name" },
  { key: "number", label: "Bar number", same: "Same number", differs: "Different number" },
  { key: "status", label: "Status", same: "Active today", differs: "Not active" },
];

const PAGE: Lines = { name: "Elena Park", number: "5318204", status: "Active" };

const CASES: { id: string; pick: string; page: Lines; record: Lines; title: string; body: string }[] = [
  {
    id: "match",
    pick: "Everything matches",
    page: PAGE,
    record: PAGE,
    title: "All three lines match.",
    body: "The page goes in the directory, with our mark and the date we checked.",
  },
  {
    id: "number",
    pick: "Two digits are swapped",
    page: { ...PAGE, number: "5318240" },
    record: PAGE,
    title: "The number is off.",
    body: "The page isn’t listed. We tell the lawyer, and ask them to check the number.",
  },
  {
    id: "status",
    pick: "The license is suspended",
    page: PAGE,
    record: { ...PAGE, status: "Suspended" },
    title: "The record says Suspended.",
    body: "The page isn’t listed, even with the right name and number.",
  },
];

const GLIDE_MS = 1000;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export function LightTable() {
  const [at, setAt] = useState(0);
  /** How far the page has been slid over the record, 0 to 100. */
  const [over, setOver] = useState(0);
  const table = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const touched = useRef(false);
  const drag = useRef<{ x: number; y: number; over: number } | null>(null);
  const id = useId();
  const shown = CASES[at]!;
  const lined = over >= 99;

  /** Slides the page the rest of the way by itself. */
  const lay = useCallback((from: number) => {
    cancelAnimationFrame(frame.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOver(100);
      return;
    }
    const began = performance.now();
    const time = GLIDE_MS * Math.max(0.25, (100 - from) / 100);
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / time);
      setOver(from + (100 - from) * ease(t));
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);

  // It shows how it works once, when it's on screen, unless the visitor got there first.
  useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        if (!touched.current) lay(0);
      },
      { threshold: 0.6 },
    );
    if (table.current) seen.observe(table.current);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [lay]);

  const take = () => {
    touched.current = true;
    cancelAnimationFrame(frame.current);
  };
  const choose = (i: number) => {
    take();
    setAt(i);
    setOver(0);
    lay(0);
  };
  const grab = (e: PointerEvent<HTMLDivElement>) => {
    // A finger scrolls the page; the slider is right there for it.
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    take();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, over };
  };
  const pull = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !table.current) return;
    // Beside the record on a wide table, above it on a narrow one: the same distances as in check.css.
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    const part = wide ? (e.clientX - drag.current.x) / (table.current.clientWidth * 0.479) : (e.clientY - drag.current.y) / 232;
    setOver(Math.min(100, Math.max(0, drag.current.over + part * 100)));
  };
  const drop = () => {
    if (!drag.current) return;
    drag.current = null;
    if (over > 86 && over < 100) lay(over);
  };

  return (
    <div>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">What the record says</legend>
        {CASES.map((c, i) => (
          <label key={c.id} className="table-pick">
            <input type="radio" name={`${id}-case`} checked={i === at} onChange={() => choose(i)} className="sr-only" />
            {c.pick}
          </label>
        ))}
      </fieldset>

      <div ref={table} className="light-table" data-lined={lined ? "" : undefined} style={{ "--over": over / 100 } as CSSProperties}>
        <div aria-live="polite" className="table-verdict">
          <p className={clsx("grid size-9 place-items-center rounded-[10px] text-white", shown.id === "match" ? "bg-cta" : "bg-danger-mark")}>
            {shown.id === "match" ? <Check aria-hidden="true" className="size-5" strokeWidth={2.6} /> : <X aria-hidden="true" className="size-5" strokeWidth={2.6} />}
          </p>
          <h3 className="mt-5 text-[30px] leading-[1.08] font-medium tracking-[-0.038em] text-balance text-ink md:text-[38px]">{shown.title}</h3>
          <p className="mt-3 max-w-[34ch] text-[16px] leading-[1.6] text-ink-2 md:text-[17px]">{shown.body}</p>
        </div>

        <Sheet className="table-record" title="The state’s record" lines={shown.record} />
        <div className="table-slide" onPointerDown={grab} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop}>
          <Sheet className="table-page" title="The lawyer’s page" lines={shown.page} against={shown.record} />
        </div>

        <div className="table-track">
          <label htmlFor={`${id}-over`} className="block text-center text-[14px] text-ink-2">
            Slide the page over the record
          </label>
          <input
            id={`${id}-over`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(over)}
            aria-valuetext={lined ? "Lined up" : `${Math.round(over)}% of the way`}
            className="scrub"
            onPointerDown={take}
            onChange={(e) => {
              take();
              setOver(Number(e.target.value));
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** One sheet. The page's sheet also says, line by line, whether it's the same as the record under it. */
function Sheet({ className, title, lines, against }: { className: string; title: string; lines: Lines; against?: Lines }) {
  return (
    <div className={clsx("table-sheet", className)}>
      <Mark className="top-3 right-3" />
      <Mark className="bottom-3 left-3" />
      <p className="table-title">{title}</p>
      <dl>
        {LINES.map(({ key, label, same, differs }) => (
          <div key={key} className="table-line" data-differs={against && against[key] !== lines[key] ? "" : undefined}>
            <dt>{label}</dt>
            <dd>
              {lines[key]}
              {against ? <span className="table-note">{against[key] === lines[key] ? same : differs}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A registration mark: printers line two sheets up by laying one of these on the other. */
const Mark = ({ className }: { className: string }) => (
  <svg aria-hidden="true" viewBox="0 0 18 18" className={clsx("absolute size-[18px]", className)} fill="none" stroke="currentColor" strokeWidth="1">
    <circle cx="9" cy="9" r="4.5" />
    <path d="M9 0v18M0 9h18" />
  </svg>
);
