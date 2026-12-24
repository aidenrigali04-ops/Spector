"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Pen } from "./pen";
import type { Pages } from "./pages";
import { oneRow, placeOf, POOL, REACH, rowFor, standingAt } from "./wall-run";
import { rigWall, shadeAt, sizeOf, stand, type Rig } from "./wall-rig";

export interface Shelved {
  abbr: string;
  last: number;
  volume: number;
}

/**
 * The hero's picture: a ring of law reports standing in the clouds, turned to one volume, which is off the shelf and
 * open above its place. React draws it once, turned to `first`; after that the rig moves the books, and only the open
 * pages (`children`) are React's. It's a picture of the answer, which the hero also says in words.
 */
export function Wall({ first, open, onReady, children }: { first: Shelved; open: boolean; onReady: (rig: Rig) => void; children: ReactNode }) {
  const ring = useRef<HTMLDivElement>(null);
  // The volume in front when the page loaded: the ring is drawn from it once and never again.
  const start = useRef(first);
  const ready = useRef(onReady);
  useEffect(() => {
    const rig = rigWall(ring.current!, start.current);
    ready.current(rig);
    return () => rig.stop();
  }, []);

  return (
    <div aria-hidden="true" className="cites-scene">
      <div className="cites-wall" data-open={open || undefined}>
        <div className="cites-haze">
          <div className="cites-stage">
            <Ring first={first} ringRef={ring} />
          </div>
        </div>
        <div className="cites-spread">{children}</div>
      </div>
    </div>
  );
}

function Ring({ first, ringRef }: { first: Shelved; ringRef: React.RefObject<HTMLDivElement | null> }) {
  const wall = oneRow(rowFor(first.abbr, first.last, first.volume, 0));
  return (
    <div ref={ringRef} className="cites-ring">
      {Array.from({ length: POOL }, (_, book) => {
        const place = placeOf(book, 0);
        const standing = standingAt(place, wall);
        // The last few on the left are only there for the turn the page opens with (`cites-turn-in` in cites.css).
        const waiting = Math.abs(place) > REACH;
        const hand = place === 0;
        return (
          <div
            key={book}
            data-book=""
            data-binding={standing?.binding ?? "state"}
            data-size={sizeOf(first.abbr)}
            data-hand={hand ? "" : undefined}
            data-waiting={waiting && standing ? "" : undefined}
            data-sides={hand || place === -1 || place === 1 ? (place === 1 ? "l" : place === -1 ? "r" : "lr") : ""}
            className="tome"
            style={{ transform: stand(place, hand ? 1 : 0), visibility: waiting || !standing ? "hidden" : undefined }}
          >
            <i className="tome-top" />
            <i className="tome-side tome-r" />
            <i className="tome-side tome-l" />
            <span className="tome-spine">
              <b data-t={first.abbr} />
              <b data-t={standing?.volume ?? ""} />
              <b data-t={standing?.year || ""} />
              <i className="tome-shade" style={{ opacity: hand ? 0 : shadeAt(place) }} />
            </span>
          </div>
        );
      })}
      <div className="tome tome-gap" data-t="" style={{ visibility: "hidden" }} />
    </div>
  );
}

/** Lines of print, as grey strokes. The ends of paragraphs run short and the next begins with an indent. */
function lines(count: number, shorts: Record<number, number>, indent: number, caption: boolean): string {
  // A case starts with its caption, centred, and then the text.
  const top = caption ? ["M18 4H82", "M30 11.4H70", "M45 18.8H55", "M22 26.2H78", "M37 33.6H63"] : [];
  const from = caption ? 6 : 0;
  return [...top, ...Array.from({ length: count - from }, (_, i) => `M${i === 0 || shorts[i - 1] ? indent : 0} ${(4 + (i + from) * 7.4).toFixed(1)}H${shorts[i] ?? 100}`)].join("");
}

/** West sets two columns to a page; official reports set one. */
const Print = ({ columns, caption }: { columns: 1 | 2; caption: boolean }) => (
  <span className="cites-text" data-columns={columns}>
    {Array.from({ length: columns }, (_, i) => (
      <svg key={i} viewBox="0 0 100 172" preserveAspectRatio="none" className="cites-print">
        <path d={columns === 1 ? lines(23, { 5: 64, 12: 31, 19: 82 }, 4, caption) : lines(23, i ? { 2: 71, 8: 40, 15: 88 } : { 4: 58, 9: 81, 13: 34, 18: 66 }, 9, caption && i === 0)} vectorEffect="non-scaling-stroke" />
      </svg>
    ))}
  </span>
);

/** One leaf: its curl into the gutter, and the edges of the leaves under it. Drawn for the right side; the left is its mirror. */
const Leaf = () => (
  <svg viewBox="0 0 342 236" className="cites-leaf" aria-hidden="true">
    <path d="M0 24C46 10 92 9 150 10L340 13V229L150 226C92 225 46 224 0 234Z" fill="#b9c9ec" />
    <path d="M0 22C46 8 92 7 150 8L337 11V226L150 223C92 222 46 221 0 232Z" fill="#fff" />
    <path d="M0 20C46 6 92 5 150 6L334 9V223L150 220C92 219 46 218 0 229Z" fill="#cddaf5" />
    <path d="M0 17C46 3 92 2 150 3L330 6V219L150 216C92 215 46 214 0 226Z" fill="url(#cites-gutter)" />
  </svg>
);

/** The volume, open at the page asked for: headed as that book heads its pages, and marked in pen. */
export function OpenPages({ pages }: { pages: Pages }) {
  return (
    <>
      <svg width="0" height="0" className="absolute">
        <defs>
          <linearGradient id="cites-gutter" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#9fb4e4" />
            <stop offset=".045" stopColor="#c9d6f4" />
            <stop offset=".15" stopColor="#eef3fd" />
            <stop offset=".34" stopColor="#fff" />
          </linearGradient>
        </defs>
      </svg>
      {(["left", "right"] as const).map((side) => {
        const page = pages[side];
        const asked = pages.side === side;
        const number = (
          <span className="cites-no">
            {page > 0 ? page : ""}
            {asked ? <Pen stroke="ring" className="cites-circled" /> : null}
          </span>
        );
        const head = <span className="cites-name">{side === "left" ? pages.leftHead : pages.rightHead}</span>;
        return (
          <div key={side} className={`cites-page cites-${side}`} data-asked={asked || undefined}>
            <Leaf />
            <p className="cites-head">
              {side === "left" ? number : head}
              {side === "left" ? head : number}
            </p>
            <p className="cites-cite">{side === "right" ? pages.citeAs : ""}</p>
            {pages.printed && page > 0 ? <Print columns={pages.columns} caption={pages.starts && asked} /> : null}
            {asked ? <span className="cites-pen">{pages.pen}</span> : null}
          </div>
        );
      })}
    </>
  );
}
