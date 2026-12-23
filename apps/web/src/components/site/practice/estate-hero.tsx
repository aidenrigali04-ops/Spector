"use client";

import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import { createContext, useContext, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { along, EVERYONE, inFront, PEOPLE, THINGS, type Person } from "./gifts";

/*
 * Who gets what. A tag for each thing hangs from a line across the sky; the one in front is the headline's last word, and
 * the will beside the headline stands at its line. Changing a name on either changes it on both.
 */

interface Gifts {
  /** Where the line stands. It's a loop, so this can pass either end. */
  at: number;
  /** How the line last moved: which way, and how often it has, so the tags swing again each time. */
  moved: { times: number; way: number };
  to: Record<string, Person>;
  bring: (index: number) => void;
  step: (by: number) => void;
  give: (index: number, person: Person) => void;
}
const GiftsContext = createContext<Gifts | null>(null);

export function WhoGetsWhat({ children }: { children: ReactNode }) {
  const [line, setLine] = useState({ at: 0, times: 0, way: 1 });
  const [to, setTo] = useState<Record<string, Person>>(() => Object.fromEntries(THINGS.map((t) => [t.id, t.for])));
  const value = useMemo<Gifts>(() => {
    const go = (next: number) => next !== line.at && setLine({ at: next, times: line.times + 1, way: Math.sign(next - line.at) });
    return {
      at: line.at,
      moved: { times: line.times, way: line.way },
      to,
      bring: (index) => go(along(line.at, index)),
      step: (by) => go(line.at + by),
      give: (index, person) => setTo((was) => ({ ...was, [THINGS[index]!.id]: person })),
    };
  }, [line, to]);
  return <GiftsContext value={value}>{children}</GiftsContext>;
}

export function useGifts(): Gifts {
  const got = useContext(GiftsContext);
  if (!got) throw new Error("useGifts outside WhoGetsWhat");
  return got;
}

/** The hero's section. Where the line stands is one number, --pos, that the tags and the will both move by. */
export function EstateHero({ children }: { children: ReactNode }) {
  const { at, moved } = useGifts();
  return (
    <section aria-labelledby="page-title" className="est-hero" data-swing={moved.times ? (moved.times % 2 ? "a" : "b") : "in"} style={{ "--pos": at, "--way": moved.way } as CSSProperties}>
      {children}
    </section>
  );
}

/** The headline's last word: whatever hangs in front. */
export function InFront() {
  const { at } = useGifts();
  const { id, word } = THINGS[inFront(at)]!;
  return (
    <em key={id} className="est-word font-serif font-normal tracking-[-0.02em]">
      {word}
    </em>
  );
}

const nextPerson = (p: Person) => EVERYONE[(EVERYONE.indexOf(p) + 1) % EVERYONE.length]!;

/** How each tag hangs when it isn't in front: a tag on a string never faces quite the same way as the next. */
const LEANS = [0, -3.5, 2.4, -1.6, 3.2, -2.8, 1.8, 3.6, -2.2];
const TWISTS = [0, 22, -16, 26, -20, 14, -24, 18, -26];

/** How large a name is written, by its length, as a share of the tag's width. */
const FITS: Record<number, number> = { 4: 0.47, 5: 0.42 };

function Paper() {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 262" className="est-tag-paper">
      <defs>
        <linearGradient id="tag-sheet" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.55" stopColor="#fbfcff" />
          <stop offset="1" stopColor="#e6eefe" />
        </linearGradient>
      </defs>
      <path fillRule="evenodd" fill="url(#tag-sheet)" stroke="#b9cbf3" strokeWidth="0.8" d="M42 1H158L199 45V253a8 8 0 0 1-8 8H9a8 8 0 0 1-8-8V45ZM100 20a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z" />
      <path fillRule="evenodd" fill="#c9d8fb" stroke="#a9c0f5" strokeWidth="0.7" d="M100 9a21 21 0 1 0 0 42a21 21 0 1 0 0-42ZM100 20a10 10 0 1 1 0 20a10 10 0 1 1 0-20Z" />
      <path fill="none" stroke="#2b56b8" strokeOpacity="0.5" strokeWidth="1.6" d="M90.4 28a10 10 0 0 1 19.2 0" />
    </svg>
  );
}

export function TheLine() {
  const { at, to, bring, step, give } = useGifts();
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  const front = inFront(at);
  const press = (index: number) => {
    if (index === front) give(index, nextPerson(to[THINGS[index]!.id]!));
    else bring(index);
  };
  const walk = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    step(by);
    box.current?.querySelectorAll("button")[inFront(at + by)]?.focus({ preventScroll: true });
  };
  // A finger can pull the line along. A pull isn't a press.
  const letGo = (e: PointerEvent) => {
    const x = from.current;
    from.current = null;
    if (x === null || Math.abs(e.clientX - x) < 36) return;
    step(e.clientX < x ? 1 : -1);
  };
  return (
    <div
      ref={box}
      role="group"
      aria-label="What Helen owns, and who it’s for"
      className="est-line"
      onKeyDown={walk}
      onPointerDown={(e) => {
        from.current = e.pointerType === "mouse" ? null : e.clientX;
      }}
      onPointerUp={letGo}
      onPointerCancel={() => {
        from.current = null;
      }}
    >
      <svg aria-hidden="true" viewBox="-10 0 20 100" preserveAspectRatio="none" className="est-cord">
        <path d="M-10 0Q0 200 10 0" />
        <path d="M-10 0Q0 200 10 0" />
      </svg>
      {THINGS.map((t, i) => {
        const person = PEOPLE[to[t.id]!];
        const isFront = i === front;
        return (
          <button
            key={t.id}
            type="button"
            tabIndex={isFront ? 0 : -1}
            aria-current={isFront ? "true" : undefined}
            aria-label={`${t.tag}: ${person.name}, ${person.is}${isFront ? `. Press to give to ${PEOPLE[nextPerson(to[t.id]!)].name}` : ""}`}
            className={clsx("est-tag", isFront && "is-front")}
            style={{ "--i": i, "--lean": `${LEANS[i]}deg`, "--twist": `${TWISTS[i]}deg`, "--lag": `${(i * 47) % 130}ms` } as CSSProperties}
            onClick={() => press(i)}
          >
            <span className="est-tag-hang">
              {/* One strand goes behind the paper and comes up through its hole; the other lies over it. */}
              <svg aria-hidden="true" viewBox="0 0 16 60" preserveAspectRatio="none" className="est-tag-string">
                <path d="M8 1C15 16 15 42 10 58" />
              </svg>
              <span className="est-tag-turn">
                <Paper />
                <span className="est-tag-item">{t.tag}</span>{" "}
                <span key={person.name} className="est-tag-name" style={{ "--fit": FITS[person.name.length] ?? 0.36 } as CSSProperties}>
                  {person.name}
                </span>{" "}
                <span className="est-tag-is">{person.is}</span>
              </span>
              <svg aria-hidden="true" viewBox="0 0 16 60" preserveAspectRatio="none" className="est-tag-string">
                <path d="M8 1C1 16 1 42 7 58" />
              </svg>
              <span className="est-tag-knot" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The will's list of gifts, standing at the one in front. Its name is the one that can change. */
export function TheGifts() {
  const { at, to, give } = useGifts();
  const front = inFront(at);
  return (
    <div className="est-will" role="group" aria-labelledby="gifts-title">
      <p id="gifts-title">Particular gifts</p>
      <p>I give these, if I still own them when I die:</p>
      <div className="est-gifts">
        <ul>
          {THINGS.map((t, i) => {
            const person = to[t.id]!;
            const words = `${PEOPLE[person].is}, ${PEOPLE[person].full}`;
            return (
              <li key={t.id} className={clsx(i === front && "is-front")} style={{ "--i": i } as CSSProperties}>
                <span>
                  {t.mine} to{" "}
                  {i === front ? (
                    <span className="est-who">
                      {words}
                      <ChevronDown aria-hidden="true" />
                      <select aria-label={`Who gets ${t.mine}`} value={person} onChange={(e) => give(i, e.target.value as Person)}>
                        {EVERYONE.map((p) => (
                          <option key={p} value={p}>
                            {PEOPLE[p].is}, {PEOPLE[p].full}
                          </option>
                        ))}
                      </select>
                    </span>
                  ) : (
                    words
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <p role="status" className="sr-only">
        The will gives {THINGS[front]!.mine} to {PEOPLE[to[THINGS[front]!.id]!].full}.
      </p>
    </div>
  );
}
