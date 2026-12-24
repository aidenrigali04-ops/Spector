"use client";

import { clsx } from "clsx";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Shell } from "../heading";
import { accept, FIRST, LONGEST, reject, status, type, undo, type Redline } from "./redline";

/*
 * The headline is a redline. A plane strikes the old word out with its trail and the new one stands on the next line until
 * it's accepted; then the trail blows away and the word slides up into the sentence. The page is served with the
 * strike already made, so the headline is whole before any of this runs.
 */

/** A jet from below, flying to the right. Drawn flat and laid over by the CSS, so the near wing comes toward you. */
function Plane() {
  return (
    <svg viewBox="-104 -100 208 200" className="bus-plane" aria-hidden="true">
      <path d="M27-7-34-93-46-94-17-31-23-7Z" className="far" />
      <path d="M-70-5-95-35-104-35-91-4Z" className="far" />
      <path d="M27 7-34 93-46 94-17 31-23 7Z" className="near" />
      <path d="M-70 5-95 35-104 35-91 4Z" className="near" />
      <path d="M22-36H4Q-1-36-1-31.500T4-27H22Q27-27 27-31.500T22-36ZM22 27H4Q-1 27-1 31.500T4 36H22Q27 36 27 31.500T22 27Z" className="engine" />
      <path d="M103 0C101-5 92-8.500 80-8.500L-68-7.500C-86-6-98-3-103 0-98 3-86 6-68 7.500L80 8.500C92 8.500 101 5 103 0Z" className="body" />
      <path d="M103 0C101 5 92 8.500 80 8.500L-68 7.500C-86 6-98 3-103 0-60 3.500 60 4 103 0Z" className="under" />
    </svg>
  );
}

/** The trail as it's laid: two thin lines right behind the engines, and the cloud they turn into. */
const Trail = () => (
  <span className="bus-trail">
    <span className="bus-lines" />
    {/* eslint-disable-next-line @next/next/no-img-element -- one small picture at one size. */}
    <img src="/site/scenes/contrail.webp" alt="" width={2200} height={150} fetchPriority="high" decoding="sync" className="bus-cloud" />
    <Plane />
  </span>
);

interface Gone {
  id: number;
  x: number;
  y: number;
  text: string;
  /** The struck word goes with the trail, or stays. */
  taken: boolean;
}

/** Where each piece of the headline is, from the headline's own corner. */
function places(title: HTMLElement): Map<string, { x: number; y: number }> {
  const o = title.getBoundingClientRect();
  return new Map(
    [...title.querySelectorAll<HTMLElement>("[data-bit]")].map((el) => {
      const r = el.getBoundingClientRect();
      return [el.dataset.bit!, { x: r.left - o.left, y: r.top - o.top }];
    }),
  );
}

const SETTLE = { duration: 760, easing: "cubic-bezier(0.3, 0.9, 0.25, 1)" } as const;

export function RedlineHero({ children }: { children: ReactNode }) {
  const [r, setR] = useState<Redline>(FIRST);
  const [typing, setTyping] = useState(false);
  const [gone, setGone] = useState<Gone | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const from = useRef<ReturnType<typeof places>>(null);

  /** Moves on, remembering where every piece stood so it can slide from there. */
  function go(next: Redline) {
    if (next === r || !title.current) return;
    const settles = r.takes && !next.takes;
    if (Boolean(r.takes) !== Boolean(next.takes)) from.current = places(title.current);
    const at = from.current?.get(`w${r.has.id}`);
    setGone(settles && at && !matchMedia("(prefers-reduced-motion: reduce)").matches ? { id: r.takes!.id, ...at, text: r.has.text, taken: next.last === "accepted" } : null);
    setR(next);
  }

  useLayoutEffect(() => {
    const were = from.current;
    from.current = null;
    if (!were || !title.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const now = places(title.current);
    for (const el of title.current.querySelectorAll<HTMLElement>("[data-bit]")) {
      const a = were.get(el.dataset.bit!);
      const b = now.get(el.dataset.bit!)!;
      if (!a) el.animate([{ opacity: 0 }, { opacity: 1 }], SETTLE);
      else if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 0.5) el.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: "none" }], SETTLE);
    }
  }, [r]);

  const open = r.takes;
  const word = open?.text.trim() ?? "";
  const ready = Boolean(word);

  return (
    <Shell className="bus-in">
      <h1 id="page-title" ref={title} className="bus-title">
        <span className="bus-flow">
          <span data-bit="a" className="bus-bit">
            Business law
          </span>{" "}
          <br className="sm:hidden" />
          <span data-bit="b" className="bus-bit">
            software
          </span>{" "}
          <br className="max-sm:hidden" />
          <span data-bit="c" className="bus-bit">
            that
          </span>{" "}
          <br className="sm:hidden" />
          {open ? (
            <>
              <span key={`${r.has.id}-${open.id}`} aria-hidden="true" data-bit={`w${r.has.id}`} data-was={r.has.text} className="bus-bit bus-was">
                <Trail />
              </span>
              <br />
            </>
          ) : null}
          <span className="bus-last" style={{ "--n": (word || r.has.text).length + 9 } as CSSProperties}>
            {open ? (
              <span key={`w${open.id}`} data-bit={`w${open.id}`} className={clsx("bus-bit bus-new", typing && "is-typing")}>
                {word ? <em>{word}</em> : <span className="bus-blank" />}
              </span>
            ) : (
              <span key={`w${r.has.id}`} data-bit={`w${r.has.id}`} className="bus-bit">
                {r.has.text}
              </span>
            )}{" "}
            <span data-bit="d" className="bus-bit">
              the deal
            </span>
          </span>
        </span>
        {gone ? (
          <span key={gone.id} aria-hidden="true" data-was={gone.text} className={clsx("bus-was bus-gone", gone.taken && "is-taken")} style={{ left: gone.x, top: gone.y }}>
            <Trail />
          </span>
        ) : null}
      </h1>

      <div className="bus-under">
        <div>{children}</div>
        <form
          className="bus-tool"
          onSubmit={(e) => {
            e.preventDefault();
            go(accept(r));
          }}
        >
          <div className="bus-bar">
            <span className="bus-field">
              <label htmlFor="bus-word">Change “{r.has.text}” to</label>
              <input
                id="bus-word"
                value={open?.text ?? ""}
                onChange={(e) => go(type(r, e.target.value))}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                placeholder={open ? undefined : "a better word"}
                maxLength={LONGEST}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="done"
                aria-describedby="bus-status"
              />
            </span>
            <span className="bus-acts">
              {/* One button, so the keyboard stays where it was when Accept turns into Undo. */}
              <button ref={first} type="button" className={clsx("bus-act", open && "is-main")} aria-disabled={open ? !ready : undefined} onClick={() => go(open ? accept(r) : undo(r))}>
                {open ? "Accept" : "Undo"}
              </button>
              {open ? (
                <button
                  type="button"
                  className="bus-act"
                  onClick={() => {
                    go(reject(r));
                    first.current?.focus({ preventScroll: true });
                  }}
                >
                  Reject
                </button>
              ) : null}
            </span>
          </div>
          <p id="bus-status" role="status" className="bus-status">
            {status(r)}
          </p>
        </form>
      </div>
    </Shell>
  );
}
