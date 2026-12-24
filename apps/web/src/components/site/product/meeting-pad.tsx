"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { localToday, weekdayDate } from "@/components/try/dates";
import { siteButton } from "../buttons";
import { SITE_LINKS, START_TRIAL } from "../links";
import { flagDay, hear, LONGEST, type Heard } from "./promise";

/*
 * The Meetings hero: a legal pad with a call on it. Lines that promise something carry a flag with a name and a day.
 * The visitor's own line is penciled in as they type, then written, marked and flagged when they press the button.
 */

interface Flag {
  who: string;
  day: string;
  theirs?: boolean;
}
interface Row {
  text: string;
  tilt: number;
  flag?: Flag;
  /** Written by the visitor: in pencil first, or straight from the button. */
  own?: "typed" | "pressed";
}

const TITLE = "Call with Jordan";
const CALL: Row[] = [
  { text: "notice came April 6, not April 2", tilt: -0.5 },
  { text: "Jordan finds the mail receipt", tilt: -0.9, flag: { who: "Jordan", day: "Wed.", theirs: true } },
  { text: "would sign for 2 more years", tilt: -0.3 },
  { text: "we check the postmark rule", tilt: -0.8, flag: { who: "Priya", day: "Thu." } },
  { text: "I ask them for the June ledger", tilt: -0.6, flag: { who: "Dana", day: "Fri." } },
];
/** What the button writes when the field is empty, one after another. */
const EXAMPLES = ["Sam calls the bank Tuesday", "They send the lease Friday", "I file it on the 14th", "Priya calls back tomorrow"];
const TILTS = [-0.4, -0.9, -0.2, -0.7, -0.5];
/** How many of the visitor's lines fit under the call, and on a page of their own. */
const UNDER = 4;
const PAGE = 9;
const pageOf = (line: number) => (line < UNDER ? 0 : 1 + Math.floor((line - UNDER) / PAGE));
const linesOf = (page: number, own: Row[]) => (page === 0 ? own.slice(0, UNDER) : own.slice(UNDER + (page - 1) * PAGE, UNDER + page * PAGE));

/** What's left of the pages torn off before this one. */
const STUB = (() => {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let d = "M0 0H500V5";
  for (let x = 500; x > 0; ) {
    x = Math.max(0, x - 3 - next() * 9);
    d += `L${x.toFixed(1)} ${(next() < 0.16 ? 1 : 3 + next() * 6).toFixed(1)}`;
  }
  return `${d}V0Z`;
})();

function Line({ row, order }: { row: Row; order: number }) {
  const { text, tilt, flag, own } = row;
  return (
    <li
      className={clsx("pad-line", flag && "is-kept", own && "is-own")}
      style={{ "--r": `${tilt}deg`, "--n": text.length, "--fit": Math.min(1, 31 / text.length).toFixed(3), "--i": order } as CSSProperties}
    >
      <span className="pad-hand">
        {flag ? <i className="pad-mark" /> : null}
        {own === "typed" ? <span className="pad-pencil">{text}</span> : null}
        <span className="pad-ink">{text}</span>
      </span>
      {flag ? (
        <b className={clsx("pad-flag", flag.theirs && "is-theirs")}>
          {flag.who}, {flag.day}
        </b>
      ) : null}
    </li>
  );
}

function Sheet({ page, own, draft, writing, leaving, onGone }: { page: number; own: Row[]; draft?: string; writing?: boolean; leaving?: boolean; onGone?: () => void }) {
  const mine = linesOf(page, own);
  return (
    <div className={clsx("pad-sheet", leaving && "is-leaving")} onAnimationEnd={leaving ? (e) => e.target === e.currentTarget && onGone?.() : undefined}>
      <div className="pad-paper" />
      <ul className="pad-lines">
        <li className="pad-line is-title" style={{ "--r": "-1.1deg" } as CSSProperties}>
          <span className="pad-hand">{page ? `${TITLE}, ${page + 1}` : TITLE}</span>
        </li>
        <li className="pad-line" />
        {page === 0 ? CALL.map((row, i) => <Line key={row.text} row={row} order={CALL.slice(0, i).filter((r) => r.flag).length} />) : null}
        {mine.map((row, i) => (
          <Line key={`own${i}`} row={row} order={0} />
        ))}
        {writing ? (
          <li className="pad-line is-next" style={{ "--r": `${TILTS[own.length % TILTS.length]}deg`, "--fit": Math.min(1, 31 / Math.max(1, draft?.length ?? 1)).toFixed(3) } as CSSProperties}>
            <span className="pad-hand">{draft}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

const long = (h: { who: string; day: string }, today: string) => (h.day === today ? "the end of today" : weekdayDate(h.day));

/** The line under the field: what the words so far amount to. */
function hint(h: Heard, today: string): string {
  if (h.kind === "note") return "No day yet, so it’s only a note.";
  if (h.kind === "vague") return `“${h.word.charAt(0).toUpperCase()}${h.word.slice(1)}” isn’t a day. Which one?`;
  if (h.kind === "nobody") return "A day, but nobody’s name. Start with who.";
  if (h.kind === "promise") return `${h.who}, by ${long(h, today)}.`;
  return "Say who, and by what day.";
}

function answer(h: Heard, today: string): string {
  if (h.kind !== "promise") return "Written down, without a flag. Nobody promised a day.";
  return `Written down. ${h.who} ${/^(?:You|They)$| and /.test(h.who) ? "have" : "has"} until ${long(h, today)}.`;
}

/** The hero's words come from the page. */
export function MeetingPad({ children }: { children: ReactNode }) {
  const [own, setOwn] = useState<Row[]>([]);
  const [draft, setDraft] = useState("");
  const [said, say] = useState(hint({ kind: "nothing" }, ""));
  const [page, setPage] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const id = useId();

  /** The pad turns to its next page when the line needs one, and never back. */
  const makeRoom = () => {
    const needs = pageOf(own.length);
    if (needs <= page) return;
    setLeaving(page);
    setPage(needs);
  };
  const type = (text: string) => {
    setDraft(text);
    const today = localToday();
    say(hint(hear(text, today), today));
    if (text) makeRoom();
  };
  const write = () => {
    const today = localToday();
    const typed = draft.trim();
    const text = typed || EXAMPLES[own.length % EXAMPLES.length]!;
    const heard = hear(text, today);
    makeRoom();
    setOwn((was) => [
      ...was,
      {
        text,
        tilt: TILTS[was.length % TILTS.length]!,
        own: typed ? "typed" : "pressed",
        ...(heard.kind === "promise" ? { flag: { who: heard.who, day: flagDay(heard.day, today), theirs: !heard.ours } } : {}),
      },
    ]);
    setDraft("");
    say(answer(heard, today));
    // Under the words, the pad may be out of sight: put the keyboard away and go to it.
    if (matchMedia("(max-width: 1023px)").matches) {
      field.current?.blur();
      stage.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  };

  return (
    <div className="mtg-in">
      <div className="mtg-words">
        {children}
        <form
          className="mtg-bar"
          onSubmit={(e) => {
            e.preventDefault();
            write();
          }}
        >
          <label htmlFor={id} className="sr-only">
            Something somebody promised
          </label>
          <input
            ref={field}
            id={id}
            value={draft}
            maxLength={LONGEST}
            autoComplete="off"
            placeholder={EXAMPLES[own.length % EXAMPLES.length]}
            onChange={(e) => type(e.target.value)}
            onFocus={() => setWriting(true)}
            onBlur={() => setWriting(false)}
          />
          <button type="submit">Write it down</button>
        </form>
        <p role="status" className="mtg-said">
          {said}
        </p>
        <Link href={SITE_LINKS.startFree} className={siteButton("white", "mt-5")}>
          {START_TRIAL}
        </Link>
      </div>
      <div ref={stage} aria-hidden="true" className="pad-stage" onClick={() => field.current?.focus()}>
        <div className="pad">
          <div className="pad-under" />
          <div className="pad-under" />
          <div className="pad-under" />
          <div className="pad-under" />
          <Sheet key={page} page={page} own={own} draft={draft} writing={(writing || draft !== "") && pageOf(own.length) === page} />
          {leaving !== null ? <Sheet key={`gone${leaving}`} page={leaving} own={own} leaving onGone={() => setLeaving(null)} /> : null}
          <svg className="pad-stub" viewBox="0 0 500 13" preserveAspectRatio="none">
            <path d={STUB} fill="#fff" />
          </svg>
          <div className="pad-tape" />
        </div>
      </div>
    </div>
  );
}
