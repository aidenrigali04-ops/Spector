"use client";

import { clsx } from "clsx";
import { Lock, Printer } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { Face } from "../frame";
import { MEETING_KINDS, type MeetingKind } from "./meeting-kinds";

/*
 * One meeting's page as Spector keeps it, for the kind of meeting and the reader the visitor picks. All five are there,
 * one on top of another, so the room is as tall as the tallest and choosing a kind moves nothing below it.
 */

type Reader = "you" | "priya" | "guest";

/** The line, with the words that became a task marked. */
function Marked({ line, words }: { line: string; words: string }): ReactNode {
  const at = line.indexOf(words);
  if (at < 0) return line;
  return (
    <>
      {line.slice(0, at)}
      <mark>{words}</mark>
      {line.slice(at + words.length)}
    </>
  );
}

function Sheet({ kind: k, reader, shown }: { kind: MeetingKind; reader: Reader; shown: boolean }) {
  const last = k.notes.length - 1;
  return (
    <article aria-label={k.title} data-reader={reader} className={clsx("note-sheet", shown && "is-shown")}>
      <div className="note-page" inert={reader === "guest"}>
        <h3>{k.title}</h3>
        <p className="note-chips">
          {k.chips.map((c) => (
            <span key={c}>{c}</span>
          ))}
          <b>Privileged</b>
        </p>
        <dl className="note-lines">
          {k.notes.map(([heading, line], i) => (
            <div key={heading}>
              <dt>{heading}</dt>
              <dd>{i === last ? <Marked line={line} words={k.task.words} /> : line}</dd>
              {i === last ? (
                <span aria-hidden="true" className={clsx("note-flag", k.task.client && "is-theirs")}>
                  {k.task.flag}
                </span>
              ) : null}
            </div>
          ))}
        </dl>
        <div className="note-only" inert={reader !== "you"}>
          <div>
            <p>
              <span>
                <Lock aria-hidden="true" /> Only you
              </span>
              {k.only}
            </p>
          </div>
        </div>
        <div className="note-task">
          <i aria-hidden="true" />
          <p>
            <b>{k.task.words}</b>
            <span>
              {k.task.owner}, due {k.task.due}
            </span>
          </p>
          {k.task.client ? <em>Client&rsquo;s promise</em> : null}
        </div>
      </div>
      <p className="note-shut">
        <Lock aria-hidden="true" />
        <b>{k.guest.name} can&rsquo;t open this.</b>
        Meeting notes stay inside your firm.
      </p>
    </article>
  );
}

/** The kind's headings with room to write, for a meeting on paper. Only a printer sees it. */
function BlankSheet({ kind: k }: { kind: MeetingKind }) {
  return (
    <div aria-hidden="true" className="note-print">
      <p className="note-print-top">
        <b>{k.label}</b>
        <span>Privileged and confidential</span>
      </p>
      <p className="note-print-who">
        <span>With</span>
        <span>Matter</span>
        <span>Date</span>
      </p>
      {k.notes.map(([heading]) => (
        <div key={heading}>
          <b>{heading}</b>
          {Array.from({ length: k.notes.length > 5 ? 3 : 4 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Option({ name, checked, onPick, children }: { name: string; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <label>
      <input type="radio" name={name} checked={checked} onChange={onPick} className="sr-only" />
      {children}
    </label>
  );
}

function print() {
  document.body.classList.add("is-printing-note");
  addEventListener("afterprint", () => document.body.classList.remove("is-printing-note"), { once: true });
  window.print();
}

export function MeetingNote() {
  const [at, setAt] = useState(0);
  const [reader, setReader] = useState<Reader>("you");
  const id = useId();
  const kind = MEETING_KINDS[at]!;
  const readers: [Reader, string, string, ReactNode][] = [
    ["you", "You,", "who wrote it", <Face key="you" initials="DH" tint="navy" />],
    ["priya", "Priya,", "on the matter", <Face key="priya" initials="PS" tint="blue" />],
    ["guest", `${kind.guest.name},`, kind.guest.who, <Face key="guest" initials={kind.guest.initials} tint="grey" />],
  ];
  const says = {
    you: "You see all of it. The part under the notes is yours alone.",
    priya: "Priya sees the notes and the task. Nothing says there was more.",
    guest: `${kind.guest.name} was in the meeting, and still can’t open the page.`,
  }[reader];
  return (
    <div className="note-room">
      <fieldset className="note-kinds">
        <legend>The meeting</legend>
        {MEETING_KINDS.map((k, i) => (
          <Option key={k.id} name={`${id}kind`} checked={i === at} onPick={() => setAt(i)}>
            <span>{k.label}</span>
          </Option>
        ))}
      </fieldset>
      <div className="note-stack">
        {MEETING_KINDS.map((k, i) => (
          <Sheet key={k.id} kind={k} reader={reader} shown={i === at} />
        ))}
      </div>
      <div className="note-side">
        <fieldset className="note-readers">
          <legend>Who&rsquo;s reading</legend>
          {readers.map(([value, name, who, face]) => (
            <Option key={value} name={`${id}reader`} checked={value === reader} onPick={() => setReader(value)}>
              <span>
                {face}
                <span>
                  <b>{name}</b> {who}
                </span>
              </span>
            </Option>
          ))}
        </fieldset>
        <p role="status" className="note-says">
          {says}
        </p>
        <div className="note-doors">
          <Link href="/try/meetings" className={siteButton("secondary")}>
            Open sample meetings
          </Link>
          <button type="button" onClick={print}>
            <Printer aria-hidden="true" /> Print this one blank
          </button>
        </div>
      </div>
      <BlankSheet kind={kind} />
    </div>
  );
}
