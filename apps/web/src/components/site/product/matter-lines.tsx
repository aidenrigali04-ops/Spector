"use client";

import { clsx } from "clsx";
import { Lock, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { matterChannel } from "./channel-name";

/*
 * A firm's matters on one side and their channels on the other, tied by the hero's twine. Rename a matter and its channel
 * follows, letter by letter; close one and its string goes slack, and a slack string carries nothing.
 */

interface Matter {
  number: string;
  name: string;
  open: boolean;
  /** Opened by the visitor just now. */
  fresh?: boolean;
}

const FIRST: Matter[] = [
  { number: "1041.002", name: "Ellis v. Harbor Point", open: true },
  { number: "1044.001", name: "Chen custody", open: true },
  { number: "1038.001", name: "Marsh estate", open: false },
  { number: "1046.003", name: "Okafor v. Northline", open: true },
];
const NEXT = ["Northgate lease", "Rivera adoption"];
const LONGEST = 34;

/** Each matter's channel, in order: a name that's taken gets the matter's number. */
function channelsOf(matters: Matter[]): string[] {
  const taken = new Set<string>();
  return matters.map((m) => {
    const name = matterChannel(m.name, m.number, taken);
    taken.add(name);
    return name;
  });
}

export function MatterLines() {
  const [matters, setMatters] = useState(FIRST);
  const [said, say] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const channels = channelsOf(matters);
  const change = (i: number, to: Partial<Matter>) => setMatters((was) => was.map((m, at) => (at === i ? { ...m, ...to } : m)));

  const turn = (i: number) => {
    const { name, open } = matters[i]!;
    change(i, { open: !open });
    say(open ? `${name} is closed. Its channel can be read, and nobody can write in it.` : `${name} is open again, and so is its channel.`);
  };
  const add = () => {
    const name = NEXT[matters.length - FIRST.length]!;
    setMatters((was) => [...was, { number: `10${47 + was.length}.001`, name, open: true, fresh: true }]);
    say(`${name} is open, and its channel with it.`);
    // Its name is there to type over.
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>("li:last-child input")?.select());
  };

  return (
    <div className="pair">
      <div aria-hidden="true" className="pair-heads">
        <span>Your matters</span>
        <span>Their channels</span>
      </div>
      <ul ref={list}>
        {matters.map((m, i) => (
          <li key={m.number} className={clsx("pair-row", !m.open && "is-shut", m.fresh && "is-fresh")}>
            <div className="pair-matter">
              <input
                aria-label={`Name of matter ${i + 1}`}
                value={m.name}
                maxLength={LONGEST}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => change(i, { name: e.target.value })}
                onBlur={() => m.name.trim() || change(i, { name: FIRST[i]?.name ?? NEXT[i - FIRST.length]! })}
              />
              <button type="button" onClick={() => turn(i)}>
                {m.open ? "Close" : "Reopen"}
                <span className="sr-only"> {m.name}</span>
              </button>
            </div>
            <div aria-hidden="true" className="pair-tie">
              <svg className="pair-twine" viewBox="0 0 100 40" preserveAspectRatio="none">
                <g>
                  <path d="M0 0Q50 2 100 0" />
                  <path d="M0 0Q50 2 100 0" />
                </g>
              </svg>
            </div>
            <p className="pair-channel">
              <span className="sr-only">Its channel: </span>
              <b>
                <i>#</i>
                {channels[i]}
              </b>
              <small>
                <Lock aria-hidden="true" /> Read-only until you reopen the matter
              </small>
            </p>
          </li>
        ))}
      </ul>
      {matters.length < FIRST.length + NEXT.length ? (
        <button type="button" className="pair-add" onClick={add}>
          <Plus aria-hidden="true" /> Open a matter
        </button>
      ) : null}
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
