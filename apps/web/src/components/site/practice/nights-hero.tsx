"use client";

import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { SITE_LINKS, START_TRIAL } from "../links";
import { MONTHS, NIGHTS, nightName, ringOf, SUMMERS, USUAL, weekOf, WEEKS, YEAR, yearOf, type Summer, type Usual } from "./nights";

/*
 * The year the family page is about: which nights the children sleep at whose home. The hero's sky draws it, a night a
 * moon, and the lines and the plan further down follow it.
 */

/** The sample firm's own family matter (components/try). */
export const PARENTS = ["Noor", "Adil"] as const;
const who = (his: boolean) => PARENTS[his ? 1 : 0];

interface Year {
  usual: Usual;
  summer: Summer;
  nights: boolean[];
  /** How many of them are his. */
  his: number;
  handed: number;
  plan: (next: { usual?: Usual; summer?: Summer }) => void;
  hand: (night: number) => void;
  undo: () => void;
}
const YearContext = createContext<Year | null>(null);

export function ANightlyYear({ children }: { children: ReactNode }) {
  const [plan, setPlan] = useState<{ usual: Usual; summer: Summer }>({ usual: "wednesdays", summer: 2 });
  const [handed, setHanded] = useState<ReadonlySet<number>>(new Set());
  const value = useMemo<Year>(() => {
    const nights = yearOf(plan.usual, plan.summer, handed);
    return {
      ...plan,
      nights,
      his: nights.filter(Boolean).length,
      handed: handed.size,
      plan: (next) => {
        setPlan((was) => ({ ...was, ...next }));
        setHanded(new Set());
      },
      hand: (night) =>
        setHanded((was) => {
          const next = new Set(was);
          if (!next.delete(night)) next.add(night);
          return next;
        }),
      undo: () => setHanded(new Set()),
    };
  }, [plan, handed]);
  return <YearContext value={value}>{children}</YearContext>;
}

export function useYear(): Year {
  const got = useContext(YearContext);
  if (!got) throw new Error("useYear outside ANightlyYear");
  return got;
}

/* The dome ---------------------------------------------------------------------------------------------------------- */

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Where a point of the dome is, in hundredths of its width: a week along (0 to 1), and how far out from its middle. */
const at = (along: number, out: number) => ({ x: r2(50 - out * Math.cos(Math.PI * along)), y: r2(out * Math.sin(Math.PI * along)) });
const INNER = 32;
const STEP = 2.55;
const PLACES = Array.from({ length: NIGHTS }, (_, n) => at((weekOf(n) + 0.5) / WEEKS, INNER + STEP * ringOf(n)));

/** Arrow keys walk the dome as it's drawn: a week along, or a day in and out. */
const WALK: Record<string, number> = { ArrowRight: 7, ArrowLeft: -7, ArrowUp: 1, ArrowDown: -1 };

function Dome() {
  const { nights, hand } = useYear();
  const box = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(0);
  const [over, setOver] = useState<number | null>(null);
  const [small, setSmall] = useState(false);
  // On a phone the moons are a picture: too small to press, so the counts say it and the schedule changes it.
  useEffect(() => {
    const wide = matchMedia("(min-width: 1024px)");
    const read = () => setSmall(!wide.matches);
    read();
    wide.addEventListener("change", read);
    return () => wide.removeEventListener("change", read);
  }, []);
  const nightAt = (target: EventTarget) => {
    const n = (target as HTMLElement).closest<HTMLElement>("[data-n]")?.dataset.n;
    return n === undefined ? null : Number(n);
  };
  const walk = (e: KeyboardEvent) => {
    const step = WALK[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = Math.min(NIGHTS - 1, Math.max(0, on + step));
    setOn(next);
    box.current?.querySelector<HTMLElement>(`[data-n="${next}"]`)?.focus();
  };
  return (
    <>
      <div
        ref={box}
        role="group"
        aria-label={`The nights of ${YEAR}`}
        inert={small}
        className="dome-nights"
        onKeyDown={walk}
        onPointerOver={(e) => setOver(nightAt(e.target))}
        onPointerLeave={() => setOver(null)}
        onClick={(e) => {
          const n = nightAt(e.target);
          if (n === null) return;
          setOn(n);
          hand(n);
        }}
      >
        {nights.map((his, n) => (
          <button
            key={n}
            type="button"
            data-n={n}
            tabIndex={n === on ? 0 : -1}
            aria-label={`${nightName(n)}, ${who(his)}`}
            className={clsx("moon", his && "is-his")}
            style={{ "--x": PLACES[n]!.x, "--y": PLACES[n]!.y, "--w": weekOf(n) } as CSSProperties}
          >
            <span />
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="dome-months">
        {MONTHS.map((m) => {
          const along = (weekOf(m.night + 14) + 0.5) / WEEKS;
          const { x, y } = at(along, INNER + STEP * 6 + 2.35);
          return (
            <span key={m.name} style={{ "--x": x, "--y": y, "--turn": `${r2(180 * along - 90)}deg` } as CSSProperties}>
              {m.name}
            </span>
          );
        })}
      </div>
      <Hint over={over} />
    </>
  );
}

function Hint({ over }: { over: number | null }) {
  const { nights, handed, undo } = useYear();
  return (
    <p className="dome-hint">
      {over !== null ? (
        <>
          {nightName(over)}, with {who(nights[over]!)}
        </>
      ) : handed ? (
        <>
          {handed === 1 ? "One night" : `${handed} nights`} changed by hand.{" "}
          <button type="button" onClick={undo}>
            Undo
          </button>
        </>
      ) : (
        <>One moon for each night of {YEAR}. Press one to hand it over.</>
      )}
    </p>
  );
}

function Pick<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <span className="fam-pick">
      <select aria-label={label} value={value} onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

const USUALS = (Object.keys(USUAL) as Usual[]).map((u) => ({ value: u, label: USUAL[u].label }));
const SUMMER_NAMES: Record<Summer, string> = { 0: "The same all summer", 2: "Two summer weeks each", 3: "Three summer weeks each", 4: "Four summer weeks each" };
const SUMMER_OPTIONS = SUMMERS.map((s) => ({ value: s, label: SUMMER_NAMES[s] }));

/** The schedule, in one line: the same one wherever it stands on the page. */
export function Schedule() {
  const { usual, summer, plan } = useYear();
  return (
    <div role="group" aria-label={`When the children are with ${PARENTS[1]}`} className="fam-bar">
      <Pick label="The usual schedule" value={usual} options={USUALS} onChange={(u) => plan({ usual: u })} />
      <Pick label="Summer" value={summer} options={SUMMER_OPTIONS} onChange={(s) => plan({ summer: s })} />
    </div>
  );
}

/** The hero's words come from the page. The dome stands over them on a wide screen and under them on a phone. */
export function NightsHero({ children }: { children: ReactNode }) {
  const { his } = useYear();
  return (
    <div className="dome">
      <div className="dome-words">
        {children}
        <Schedule />
        <div className="mt-3 flex flex-wrap justify-center gap-3">
          <Link href={SITE_LINKS.startFree} className={siteButton("white")}>
            {START_TRIAL}
          </Link>
          <a href="#plan" className={siteButton("glass")}>
            Put it in a parenting plan
          </a>
        </div>
      </div>
      <Dome />
      <p className="dome-count is-hers">
        <b>{NIGHTS - his}</b> nights with {PARENTS[0]}
      </p>
      <p className="dome-count is-his">
        <b>{his}</b> nights with {PARENTS[1]}
      </p>
      <p role="status" className="sr-only">
        {NIGHTS - his} nights with {PARENTS[0]}, {his} with {PARENTS[1]}.
      </p>
    </div>
  );
}
