"use client";

import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { useGifts } from "./estate-hero";
import { inFront, PEOPLE, THINGS } from "./gifts";
import { PAPERS, SIGNINGS, STATES, type Chair, type Paper, type State } from "./signing";

/* Is he still named anywhere? ----------------------------------------------------------------------------------------- */

type Name = "walter" | "june" | "peter";
interface FileLine {
  page: number;
  /** Words and names by turns, words first. */
  words: string[];
  names: Name[];
}
/** What the sample client has signed over the years, oldest first, with the lines that name someone. */
const FILE: { id: string; name: string; year: number; lines: FileLine[] }[] = [
  { id: "account", name: "Beneficiary form, retirement account", year: 2009, lines: [{ page: 1, names: ["walter"], words: ["Primary beneficiary: ", "Walter Greer", ", brother, 100 percent."] }] },
  { id: "power", name: "Power of attorney", year: 2014, lines: [{ page: 1, names: ["walter"], words: ["I name ", "Walter Greer", ", my brother, as my Agent to handle my money and property."] }] },
  { id: "proxy", name: "Health care proxy", year: 2014, lines: [{ page: 1, names: ["june"], words: ["I name ", "June Alvarez", ", my daughter, as my Agent for health care."] }] },
  {
    id: "will",
    name: "Will",
    year: 2019,
    lines: [
      { page: 1, names: ["peter", "walter"], words: ["I name my brother, ", "Peter Greer", ", as my Executor. If he can’t or won’t, I name my brother, ", "Walter Greer", "."] },
      { page: 2, names: ["june"], words: ["I give everything else I own to my daughter, ", "June Greer", "."] },
    ],
  },
  { id: "trust", name: "Living trust", year: 2019, lines: [{ page: 2, names: ["june"], words: ["If I can’t manage my affairs, ", "June Greer", " becomes Trustee."] }] },
];
const ANSWERS: Record<Name, { name: string; is: string; more: string }> = {
  walter: { name: "Walter", is: "Yes, in three of the five.", more: "He’s the agent for her money, the backup executor, and the only name on the retirement account. That account goes by its own form, whatever the will says." },
  june: { name: "June", is: "Yes, in three, under two names.", more: "The health care proxy calls her June Alvarez, her name in 2014. The will and the trust say June Greer." },
  peter: { name: "Peter", is: "Yes, once, in the will.", more: "He’s the executor. If he can’t do it, the next name after his is Walter’s." },
};

export function StillNamed() {
  const [who, setWho] = useState<Name>("walter");
  return (
    <>
      <div className="est-file-ask">
        <fieldset>
          <legend>Ask about</legend>
          <div className="est-file-names">
            {(Object.keys(ANSWERS) as Name[]).map((n) => (
              <label key={n}>
                <input type="radio" name="still-named" className="sr-only" checked={who === n} onChange={() => setWho(n)} />
                {ANSWERS[n].name}
              </label>
            ))}
          </div>
        </fieldset>
        <div role="status">
          <p>{ANSWERS[who].is}</p>
          <p>{ANSWERS[who].more}</p>
        </div>
      </div>
      <div className="est-file">
        <span aria-hidden="true" className="est-file-back" />
        <ol>
          {FILE.map((f, i) => (
            <li key={f.id} className={clsx("est-file-paper", f.lines.some((l) => l.names.includes(who)) && "is-up")} style={{ "--i": i } as CSSProperties}>
              <p className="est-file-name">{f.name}</p>
              <p className="est-file-year">Signed in {f.year}</p>
              <div className="est-file-lines">
                <div>
                  {f.lines.map((l) => (
                    <p key={l.page} className={clsx(!l.names.includes(who) && "is-other")}>
                      {l.words.map((w, k) => (k % 2 ? l.names[(k - 1) / 2] === who ? <mark key={k}>{w}</mark> : <span key={k}>{w}</span> : w))}
                      <small>Page {l.page}</small>
                    </p>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div aria-hidden="true" className="est-file-front">
          <span>Greer, Helen</span>
        </div>
      </div>
    </>
  );
}

/* Who has to be in the room -------------------------------------------------------------------------------------------- */

const SEATS: { id: string; is: "client" | "witnesses" | "notary" | "agent"; card: Record<Exclude<Chair, "no">, string> }[] = [
  { id: "agent", is: "agent", card: { yes: "Agent", or: "Agent", better: "Agent" } },
  { id: "one", is: "witnesses", card: { yes: "Witness", or: "or a witness", better: "Witness" } },
  { id: "two", is: "witnesses", card: { yes: "Witness", or: "and another", better: "Witness" } },
  { id: "notary", is: "notary", card: { yes: "Notary", or: "or a notary", better: "Notary, if you can" } },
  { id: "client", is: "client", card: { yes: "Your client", or: "", better: "" } },
];

function Choose<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <span className="est-room-pick">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((o) => (
          <option key={o} value={o}>
            {options[o]}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

export function Room() {
  const [paper, setPaper] = useState<Paper>("will");
  const [state, setState] = useState<State>("fl");
  const s = SIGNINGS[paper][state];
  const chair = (is: (typeof SEATS)[number]["is"]): Chair => (is === "client" ? "yes" : is === "agent" ? (s.agent ? "yes" : "no") : s[is]);
  return (
    <>
      <div className="est-room-words">
        <div role="group" aria-label="What’s being signed, and where" className="est-room-bar">
          <Choose label="The paper" value={paper} options={PAPERS} onChange={setPaper} />
          <Choose label="The state" value={state} options={STATES} onChange={setState} />
        </div>
        <div role="status">
          <p>{s.who}</p>
          <p>{s.note}</p>
        </div>
        <p className="est-room-law">
          {s.law.map((l, i) => (
            <span key={l.href}>
              {i ? ", " : null}
              <a href={l.href} target="_blank" rel="noopener">
                {l.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </span>
          ))}
        </p>
      </div>
      <div aria-hidden="true" className="est-room">
        {SEATS.map((seat) => (
          <span key={seat.id} className="est-room-chair" data-at={seat.id} data-is={chair(seat.is)} />
        ))}
        <span className="est-room-table" />
        <span key={paper} className="est-room-paper">
          <b>{PAPERS[paper]}</b>
          <i>Helen Greer</i>
        </span>
        {SEATS.map((seat) => {
          const is = chair(seat.is);
          return (
            <span key={seat.id} className="est-room-card" data-at={seat.id} data-is={is}>
              {is === "no" ? null : seat.card[is]}
            </span>
          );
        })}
      </div>
    </>
  );
}

/* The closing card's letter --------------------------------------------------------------------------------------------- */

/** A note to whoever gets the thing the visitor left in front. */
export function Letter() {
  const { at, to } = useGifts();
  const thing = THINGS[inFront(at)]!;
  const person = PEOPLE[to[thing.id]!];
  return (
    <div className="est-letter">
      <p>{person.name},</p>
      <p>
        {thing.yours.split(/(?<=\.) /).map((s) => (
          <span key={s}>{s}</span>
        ))}
      </p>
      <p>{person.bye}</p>
    </div>
  );
}
