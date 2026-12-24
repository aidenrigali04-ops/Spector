"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import type { Said } from "./cards";
import type { Shot } from "./types";
import { HelpStill, HelpView } from "./view";

export interface StepView {
  say: Said;
  shot: Shot;
  zoom?: number;
}

const Words = ({ say }: { say: Said }) => say.map(([words, onScreen], i) => (onScreen ? <b key={i}>{words}</b> : words));
const plain = (say: Said) => say.map(([words]) => words).join("");

/**
 * The steps, and the product's screen beside them. Pressing the ringed button on the screen goes on to the next step,
 * the way it would in the product. On a phone and on paper each step has its own picture under it.
 */
export function HelpSteps({ steps, done }: { steps: StepView[]; done: StepView }) {
  const all = [...steps, done];
  const [at, go] = useState(0);
  const on = all[at]!;
  const next = all[at + 1];
  return (
    <div className="help-panel help-walk">
      <ol className="help-steps">
        {all.map((s, i) => (
          <li key={i} data-on={i === at ? "" : undefined}>
            <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => go(i)}>
              <span aria-hidden="true" className="help-n">
                {i < steps.length ? i + 1 : <Check />}
              </span>
              <span>
                {i < steps.length ? null : <span className="sr-only">Done: </span>}
                <Words say={s.say} />
              </span>
            </button>
            <HelpStill shot={s.shot} zoom={s.zoom} alt="" className="help-still" />
          </li>
        ))}
      </ol>
      <HelpView shot={on.shot} zoom={on.zoom} alt={plain(on.say)} eager className="help-big">
        {next ? <button type="button" className="help-ring" aria-label={`Next: ${plain(next.say)}`} onClick={() => go(at + 1)} /> : <span aria-hidden="true" className="help-ring" />}
      </HelpView>
    </div>
  );
}
