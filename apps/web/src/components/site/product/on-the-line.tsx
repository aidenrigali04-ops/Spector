"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { SITE_LINKS, START_TRIAL } from "../links";
import { Cup, CupDefs, Twine } from "./cup";
import { rigUp, type Rig } from "./wire-rig";
import { COLLEAGUES, KNOT, label, LINES, LONGEST_WORDS, NAMES, pose, VIEW, whoHasIt, whoIsOn, type Colleague } from "./wires";

/*
 * The Messages hero: paper cups and string. The visitor picks a case, says something, and the words run down the string
 * to the people on that case and nobody else. The first message goes by itself once, when the cups come into view.
 */

const FIRST = LINES[0]!;
/** Drawn once, as the first case has it. From there wire-rig.ts moves it. */
const YOU = pose("you");
const THEM = COLLEAGUES.map((who) => ({ who, ...pose(who, FIRST.on.includes(who) ? 1 : 0) }));
const WIDTH: Record<Colleague, number> = { dana: 2.9, priya: 3.1, lee: 3.3, theo: 3 };
const TAG = label();

function Scene({ off }: { off: (who: Colleague) => boolean }) {
  return (
    <>
      <CupDefs />
      {THEM.map(({ who, string }) => (
        <Twine key={who} part={who} id={`wire-${who}`} d={string} width={WIDTH[who]} />
      ))}
      <Twine part="you" id="wire-you" d={YOU.string} width={3.5} />
      <g transform={`translate(${KNOT.join(" ")})`} fill="none" stroke="#6d90e4" strokeWidth="1.5">
        <circle r="8.5" fill="#e9f0ff" stroke="none" />
        <path d="M-7 -2C-3 -8 4 -8 7 -1M-7 3C-2 -2 4 -1 6 5M-3 8C0 3 3 3 5 8" />
      </g>
      {(["you", ...COLLEAGUES] as const).map((who) => (
        <text key={who} className="wire-words" dy="-10">
          <textPath data-part={`words-${who}`} href={`#wire-${who}`} startOffset="-2000" />
        </text>
      ))}
      <g data-part="label" className="wire-label" transform={`translate(${TAG.at.join(" ")}) rotate(${TAG.slope})`}>
        <path d="M-84 -3.4Q-84 -5 -82 -5H82Q84 -5 84 -3.4V30H-84Z" fill="#fff" />
        <path d="M-84 -5H84V3H-84Z" fill="#c9d9fb" />
        <text data-part="label-name" x="0" y="17.5" textAnchor="middle" dominantBaseline="central">
          {FIRST.name}
        </text>
      </g>
      {THEM.map(({ who, cup }) => (
        <g key={who} data-part={`cup-${who}`} transform={cup} className={clsx("wire-cup", off(who) && "is-off")}>
          <Cup name={NAMES[who]} />
        </g>
      ))}
      <g data-part="cup-you" transform={YOU.cup}>
        <Cup name="You" over={YOU.over} />
      </g>
    </>
  );
}

/** The hero's words come from the page. */
export function OnTheLine({ children }: { children: ReactNode }) {
  const [line, setLine] = useState(FIRST);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState(0);
  const [said, say] = useState(whoIsOn(FIRST));
  const [got, setGot] = useState<{ text: string; by: readonly Colleague[] }>({ text: "", by: [] });
  const drawing = useRef<SVGSVGElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const rig = useRef<Rig | null>(null);
  const touched = useRef(false);
  const id = useId();
  const example = line.says[sent % line.says.length]!;

  /** The words come out of each cup in turn: the first one clears what was there before. */
  const hears = (text: string) => {
    let first = true;
    return (who: Colleague) => {
      const fresh = first;
      first = false;
      setGot((was) => ({ text, by: fresh ? [who] : [...was.by, who] }));
    };
  };

  useEffect(() => {
    const svg = drawing.current!;
    const made = rigUp(svg, FIRST.on);
    rig.current = made;
    let wait = 0;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        wait = window.setTimeout(() => {
          if (!touched.current) made.send(FIRST.says[0]!, hears(FIRST.says[0]!));
        }, 900);
      },
      { threshold: 0.4 },
    );
    seen.observe(svg);
    return () => {
      seen.disconnect();
      clearTimeout(wait);
      made.stop();
    };
  }, []);

  const change = (to: string) => {
    const next = LINES.find((l) => l.id === to)!;
    touched.current = true;
    setLine(next);
    setSent(0);
    setGot({ text: "", by: [] });
    say(whoIsOn(next));
    rig.current?.hold(next.on, next.name);
  };
  const send = () => {
    touched.current = true;
    const text = draft.trim() || example;
    const heard = hears(text);
    setGot((was) => ({ ...was, by: [] }));
    rig.current?.send(text, (who, last) => {
      heard(who);
      if (last) say(whoHasIt(line));
    });
    setDraft("");
    setSent((k) => k + 1);
    // Under the words, the cups may be out of sight: put the keyboard away and go to them.
    if (matchMedia("(max-width: 1023px)").matches) {
      field.current?.blur();
      drawing.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  };

  return (
    <div className="wire-in">
      <div className="wire-says">
        {children}
        <form
          className="wire-bar"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label htmlFor={`${id}-line`} className="sr-only">
            Which line
          </label>
          <select id={`${id}-line`} value={line.id} onChange={(e) => change(e.target.value)}>
            {LINES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-words`} className="sr-only">
            What to say
          </label>
          <input
            ref={field}
            id={`${id}-words`}
            value={draft}
            maxLength={LONGEST_WORDS}
            autoComplete="off"
            placeholder={example}
            onChange={(e) => {
              touched.current = true;
              setDraft(e.target.value);
              rig.current?.pluck("you", 2.4);
            }}
          />
          <button type="submit">Send</button>
        </form>
        <p role="status" className="wire-said">
          {said}
        </p>
        <Link href={SITE_LINKS.startFree} className={siteButton("white", "mt-5")}>
          {START_TRIAL}
        </Link>
      </div>
      <div aria-hidden="true" className="wire-stage">
        <div className="wire-box">
          <svg ref={drawing} viewBox={`0 0 ${VIEW.join(" ")}`}>
            <Scene off={(who) => !line.on.includes(who)} />
          </svg>
          {COLLEAGUES.map((who) => (
            <p key={who} className={clsx("wire-got", `is-${who}`, got.by.includes(who) && "is-in")}>
              {got.text}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
