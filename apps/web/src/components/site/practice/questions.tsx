"use client";

import { clsx } from "clsx";
import { useId, useState } from "react";

/*
 * Twenty-five questions, the most each side may ask the other under Rule 33, as a board that fills with blue as they're
 * dealt with. The states and the four views are the ones a matter's discovery has in the workspace.
 */

type State = "requested" | "partly" | "disputed" | "answered" | "supplemented" | "reviewed";
const STATES: Record<State, string> = { requested: "Requested", partly: "Partly answered", disputed: "Disputed", answered: "Answered", supplemented: "Supplemented", reviewed: "Reviewed" };

interface Question {
  ask: string;
  state: State;
  now: string;
  late?: true;
}

/** From Harborline Foods to our client, Coldstream Logistics, about the freezer that failed. Fictional. */
const ASKED: Question[] = [
  { ask: "Identify each person who helped answer these questions.", state: "reviewed", now: "Two people, both from Coldstream." },
  { ask: "Identify each person you believe knows something about the event, and say what each knows.", state: "answered", now: "Seven names. Check them against the shift log." },
  { ask: "Identify each person you may call as a witness, and each expert you’ve hired to testify.", state: "partly", now: "The witnesses are in. There’s no expert yet." },
  { ask: "Identify each statement that anyone has given about the event.", state: "disputed", now: "Your side objected that one was taken for its lawyers. An attorney has to settle it." },
  { ask: "Identify each insurance policy that might pay some or all of a judgment.", state: "reviewed", now: "One policy, with its limits." },
  { ask: "Say what you’ve done to keep evidence about this case, and when you did it.", state: "answered", now: "The hold went out on August 3, after Harborline’s letter." },
  { ask: "Identify each document that you say is part of the contract, and each change to it.", state: "reviewed", now: "The contract of March 2, 2026. Nothing changed it." },
  { ask: "State the temperature of freezer 3 at each hour from noon on July 17 to noon on July 19, 2026.", state: "partly", late: true, now: "The freezer’s own log covers July 18. Its maker has the rest." },
  { ask: "Describe every earlier failure or repair of freezer 3.", state: "requested", late: true, now: "Waiting for the repair company’s records." },
  { ask: "Identify each person on duty at the Newark warehouse on the night of July 17, 2026.", state: "reviewed", now: "Tia Mercer and two others, with their hours." },
  { ask: "Say when you first learned that freezer 3 had warmed, and how.", state: "answered", now: "At 5:40 AM on July 18, from the night supervisor." },
  { ask: "Say when and how you told Harborline.", state: "supplemented", now: "Changed when the phone records came in. The first answer is kept." },
  { ask: "Identify the alarm on freezer 3 and each person it calls.", state: "answered", now: "One alarm, two phone numbers." },
  { ask: "Say whether that alarm sounded on July 18, 2026, and who answered it.", state: "supplemented", now: "The alarm company’s log added a time: 2:14 AM. The first answer is kept." },
  { ask: "Identify every product stored in freezer 3 on July 18, 2026.", state: "reviewed", now: "Matched to the inventory, line by line." },
  { ask: "Say what you did with Harborline’s fish after the failure.", state: "answered", now: "It was delivered on July 20. The tickets show it." },
  { ask: "State the cost of each repair to freezer 3 since January 1, 2026.", state: "requested", now: "Waiting for the same records as question 9." },
  { ask: "Identify each company that has serviced freezer 3 since January 1, 2026.", state: "reviewed", now: "Two companies." },
  { ask: "Say whether the warehouse had backup power on July 18, 2026, and whether it ran.", state: "answered", now: "It had a generator. It didn’t start." },
  { ask: "Identify each other customer whose goods were damaged.", state: "disputed", now: "Your side objected that it asks for other customers’ business. An attorney has to settle it." },
  { ask: "If you say that Harborline caused any of its own loss, give every fact behind that.", state: "requested", now: "Yours to draft." },
  { ask: "If you say that the contract limits what you owe, identify the words you rely on.", state: "reviewed", now: "Section 11, quoted in full." },
  { ask: "State each amount you’ve paid or credited to Harborline since July 18, 2026.", state: "answered", now: "$25,000 from the insurer, on September 9, 2026." },
  { ask: "For each defense in your answer, give the facts behind it.", state: "partly", now: "Two of the three are done." },
  { ask: "Identify each document you looked at to answer these questions.", state: "requested", now: "This one gets answered last." },
];

const done = (q: Question) => q.state === "answered" || q.state === "supplemented" || q.state === "reviewed";
const VIEWS = {
  All: () => true,
  Late: (q: Question) => Boolean(q.late),
  Incomplete: (q: Question) => !done(q),
  Disputed: (q: Question) => q.state === "disputed",
} as const;
type View = keyof typeof VIEWS;

export function Questions() {
  const id = useId();
  const [view, show] = useState<View>("All");
  const [picked, pick] = useState(7);
  const q = ASKED[picked]!;
  return (
    <div className="ask">
      <div>
        <fieldset className="ask-views">
          <legend className="sr-only">Show</legend>
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <label key={v}>
              <input
                type="radio"
                name={`${id}-view`}
                checked={v === view}
                onChange={() => {
                  show(v);
                  // Whatever is open has to be one of those shown.
                  if (!VIEWS[v](q)) pick(ASKED.findIndex(VIEWS[v]));
                }}
              />
              <span>
                {v} <b>{ASKED.filter(VIEWS[v]).length}</b>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="ask-board">
          <legend className="sr-only">The 25 questions</legend>
          {ASKED.map((x, i) => (
            <label key={x.ask} className={clsx(`ask-${x.state}`, !VIEWS[view](x) && "is-off")}>
              <input type="radio" name={`${id}-q`} checked={i === picked} onChange={() => pick(i)} disabled={!VIEWS[view](x)} />
              <span className="ask-n">{i + 1}</span>
              <span className="sr-only">
                , {STATES[x.state].toLowerCase()}
                {x.late ? ", late" : ""}
              </span>
              {x.late ? <span aria-hidden="true" className="ask-late" /> : null}
            </label>
          ))}
        </fieldset>
        <ul aria-hidden="true" className="ask-key">
          {(Object.keys(STATES) as State[]).map((k) => (
            <li key={k}>
              <span className={`ask-${k}`} />
              {STATES[k]}
            </li>
          ))}
          <li>
            <span className="ask-late" />
            Late
          </li>
        </ul>
      </div>
      <div className="ask-one" aria-live="polite">
        <p className="ask-of">Question {picked + 1}</p>
        <p className="ask-words">{q.ask}</p>
        <p className="ask-now">
          <span aria-hidden="true" className={`ask-dot ask-${q.state}`} />
          <b>
            {STATES[q.state]}
            {q.late ? ", late" : ""}
          </b>
          <span>{q.now}</span>
        </p>
      </div>
    </div>
  );
}
