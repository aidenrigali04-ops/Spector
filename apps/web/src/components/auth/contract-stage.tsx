"use client";

import { clsx } from "clsx";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** The three scenes, in order. `shows` is the picture in words, for someone who can't see it. */
const SCENES = [
  { id: "analyze", name: "Analyze", shows: "A commercial lease being read. Two clauses are marked to fix: it renews itself for three years, and it puts the roof on the tenant." },
  { id: "draft", name: "Draft", shows: "An amendment to the lease being written, with both clauses fixed." },
  { id: "sign", name: "Sign", shows: "The amendment being signed by the landlord, then by the tenant." },
] as const;

/**
 * Plays the scenes in turn, and around again. The motion itself is all in contract.css, so the first scene runs before
 * this script arrives. A scene ends when the line over its name has filled, which is an animation too: pausing the
 * picture stops the line, and with motion turned off there is no line to end, so the scenes change only when picked.
 */
export function ContractStage({ children }: { children: ReactNode }) {
  // `turn` counts the scenes shown, so that each one starts fresh, the same one twice included.
  const [at, setAt] = useState<{ scene: number; turn: number; picked: boolean }>({ scene: 0, turn: 0, picked: false });
  const [paused, setPaused] = useState(false);
  const line = useRef<HTMLSpanElement>(null);
  const scene = SCENES[at.scene]!;

  const next = () => setAt((a) => ({ scene: (a.scene + 1) % SCENES.length, turn: a.turn + 1, picked: false }));
  const pick = (i: number) => {
    setPaused(false);
    setAt((a) => ({ scene: i, turn: a.turn + 1, picked: true }));
  };

  // A slow page can finish the first scene before React is listening for its end.
  useEffect(() => {
    if (line.current?.getAnimations?.()[0]?.playState === "finished") next();
  }, []);

  return (
    <div data-scene={scene.id} data-paused={paused ? "" : undefined} className="contract h-full overflow-hidden rounded-[20px] bg-cta text-white">
      <div role="group" aria-label="What the picture shows" className="contract-steps mx-auto flex items-end gap-3">
        {SCENES.map((s, i) => {
          const on = i === at.scene;
          return (
            <button
              key={s.id}
              type="button"
              aria-current={on ? "step" : undefined}
              onClick={() => pick(i)}
              className={clsx("min-w-0 flex-1 rounded-sm text-left text-[15px] font-medium transition-colors duration-200 focus-visible:outline-white", on ? "text-white" : "text-white/90 hover:text-white")}
            >
              <span className="mb-3 block h-0.5 overflow-hidden rounded-full bg-white/30">
                {on ? <span key={at.turn} ref={line} onAnimationEnd={next} className="contract-line block h-full bg-white" /> : null}
              </span>
              {s.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? "Play the picture" : "Pause the picture"}
          className="-mr-2.5 -mb-1.5 flex size-9 shrink-0 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-white motion-reduce:hidden"
        >
          {paused ? <Play aria-hidden className="size-4 fill-current" /> : <Pause aria-hidden className="size-4 fill-current stroke-none" />}
        </button>
      </div>
      <div key={at.turn} role="img" aria-label={scene.shows} data-turn={at.picked ? "picked" : at.turn ? "next" : "first"} className="contract-stage relative">
        {children}
      </div>
    </div>
  );
}
