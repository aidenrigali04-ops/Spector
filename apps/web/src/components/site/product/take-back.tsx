"use client";

import { clsx } from "clsx";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Face } from "../frame";

/*
 * One message to change or take down, and the tape that prints what the firm keeps: every version, and the deletion.
 * The newest line comes out on top and pushes the rest down, as it would from a printer.
 */

const FIRST = "They’ll pay $18,000.";
const LONGEST = 64;
const time = (step: number) => `2:${14 + step * 2} PM`;

interface Entry {
  what: string;
  said: string;
  at: string;
}

export function TakeBack() {
  const [kept, setKept] = useState<Entry[]>([{ what: "You wrote", said: FIRST, at: time(0) }]);
  const [gone, setGone] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [said, say] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const over = useRef<HTMLButtonElement>(null);
  const now = kept[0]!.said;
  const edited = kept.length > 1;

  const record = (what: string, text: string) => setKept((was) => [{ what, said: text, at: time(was.length) }, ...was]);
  const open = () => {
    flushSync(() => setDraft(now));
    field.current?.focus();
    field.current?.setSelectionRange(now.length, now.length);
  };
  const close = () => {
    flushSync(() => setDraft(null));
    edit.current?.focus();
  };
  const save = () => {
    const text = (draft ?? "").trim();
    if (text && text !== now) {
      record("You changed it to", text);
      say(`Saved. The channel shows it was edited, and the firm has ${kept.length + 1} versions.`);
    }
    close();
  };
  const remove = () => {
    flushSync(() => {
      record("You deleted it", now);
      setGone(true);
    });
    say("Deleted. A line stays in its place, and the firm keeps what it said.");
    over.current?.focus();
  };
  const restart = () => {
    flushSync(() => {
      setKept([{ what: "You wrote", said: FIRST, at: time(0) }]);
      setGone(false);
    });
    say("");
    edit.current?.focus();
  };

  return (
    <>
      <div className="back-talk">
        <p className="back-head">#ellis-v-harbor-point</p>
        <div className="back-line">
          <Face initials="PS" tint="blue" />
          <p>
            <b>Priya</b> <span>2:09 PM</span>
            <br />
            Did Harbor Point’s lawyer call back?
          </p>
        </div>
        <div className="back-line is-yours">
          <Face initials="You" tint="navy" className="text-[10px]!" />
          <div>
            <b>You</b> <span>{time(0)}</span>
            {draft !== null ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
                onKeyDown={(e) => e.key === "Escape" && close()}
              >
                <input ref={field} aria-label="Change your message" value={draft} maxLength={LONGEST} autoComplete="off" onChange={(e) => setDraft(e.target.value)} />
                <button type="submit">Save</button>
              </form>
            ) : (
              <p className={clsx(gone && "is-gone")}>
                {gone ? "This message was deleted." : now} {edited && !gone ? <small>(edited)</small> : null}
              </p>
            )}
            <div className="back-doors">
              {gone ? (
                <button ref={over} type="button" onClick={restart}>
                  Start over
                </button>
              ) : draft === null ? (
                <>
                  <button ref={edit} type="button" onClick={open}>
                    Edit
                  </button>
                  <button type="button" onClick={remove}>
                    Delete
                  </button>
                </>
              ) : (
                <button type="button" onClick={close}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="back-line">
          <Face initials="LM" />
          <p>
            <b>Lee</b> <span>2:15 PM</span>
            <br />
            Good. I’ll let Jordan know.
          </p>
        </div>
        <p role="status" className="sr-only">
          {said}
        </p>
      </div>
      <div className="tape">
        <div className="tape-paper">
          <h3>Your firm’s copy</h3>
          <ol reversed>
            {kept.map((e, i) => (
              <li key={kept.length - i}>
                <div>
                  <p>
                    <span>{e.what}</span> <span>{e.at}</span>
                  </p>
                  <b>{e.said}</b>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}
