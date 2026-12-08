import { PX_PER_INCH, type PageBox } from "@spector/core/docs";

/*
 * The ruler's scale over the page, as Google Docs': inches counted from the left margin, a tick every
 * eighth of an inch and a longer one every half, the margins shaded. It's as wide as the page at the
 * zoom, so it moves sideways with it, and it sits at the top of the desk while the page scrolls past
 * under it. No state: the loading page draws it bare, and the ruler (doc-ruler.tsx) puts its markers
 * on it. A narrow window hides it, as the page there has no fixed width. It comes after the page in
 * the document and is drawn above it, so Tab goes from the toolbar to the text, and on to the ruler.
 */

/** The band is 48 pixels tall, the scale the middle 24: each marker's target is 24 pixels square (WCAG 2.5.8). */
export const RULER_HEIGHT = 48;
export const SCALE_TOP = 12;
export const SCALE_HEIGHT = 24;

export function RulerTrack({
  box,
  scale,
  children,
}: {
  box: PageBox;
  scale: number;
  children?: React.ReactNode;
}) {
  const width = box.widthPx * scale;
  const eighth = (PX_PER_INCH / 8) * scale;
  const origin = box.margins.left * scale;
  const textEnd = (box.widthPx - box.margins.right) * scale;
  const first = -Math.floor(box.margins.left / (PX_PER_INCH / 8) + 1e-9);
  const last = Math.floor((box.widthPx - box.margins.left) / (PX_PER_INCH / 8) + 1e-9);

  const ticks: React.ReactNode[] = [];
  for (let k = first; k <= last; k++) {
    const x = Math.round((origin + k * eighth) * 2) / 2;
    if (k % 8 === 0) {
      if (k !== 0) {
        ticks.push(
          <text key={k} x={x} y={16} textAnchor="middle" className="fill-ink-2 text-[10px]">
            {Math.abs(k / 8)}
          </text>,
        );
      }
    } else {
      const half = k % 4 === 0;
      ticks.push(
        <line
          key={k}
          x1={x}
          x2={x}
          y1={half ? 9 : 11}
          y2={half ? 15 : 13}
          className="stroke-ink-2"
          strokeWidth={1}
        />,
      );
    }
  }

  return (
    <div
      // First on screen, after the page in the document: the keyboard goes toolbar, text, then ruler.
      className="sticky top-0 z-[var(--z-raised)] order-first hidden shrink-0 bg-desk @min-[880px]/doc:block"
      style={{ width, height: RULER_HEIGHT }}
      data-doc-ruler=""
    >
      <svg
        aria-hidden
        width={width}
        height={SCALE_HEIGHT}
        className="absolute left-0 block"
        style={{ top: SCALE_TOP }}
      >
        <rect x={0} y={0} width={width} height={SCALE_HEIGHT} className="fill-surface-strong" />
        <rect
          x={origin}
          y={0}
          width={Math.max(0, textEnd - origin)}
          height={SCALE_HEIGHT}
          className="fill-paper"
        />
        <rect
          x={0.5}
          y={0.5}
          width={Math.max(0, width - 1)}
          height={SCALE_HEIGHT - 1}
          className="fill-none stroke-line-strong"
        />
        {ticks}
      </svg>
      {children}
    </div>
  );
}
