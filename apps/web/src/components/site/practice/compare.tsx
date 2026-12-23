"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { around, BACK, byCost, changes, letters, SENT, THEY_SAID, type Change } from "./versions";

/*
 * Two versions of a contract on a light table. Each change is a thread from where it was to where it is now, and the one
 * you're reading stands over the sheets in one large line. Both sheets can be typed in or pasted over.
 */

const MOST = 400_000;

/** The change up close, with the words on each side of it running out to the edges. */
function Line({ change, back, way }: { change: Change; back: string; way: number }) {
  const near = around(back, change);
  const flat = (s: string) => s.replace(/\s+/g, " ");
  const was = flat(change.was);
  const now = flat(change.now);
  const one = letters(was, now);
  const long = was.length + now.length > 54;
  const joined = !was || !now ? near.before.endsWith(" ") || !near.before : true;
  return (
    <p className={clsx("cmp-line", long && "is-long")} style={{ "--way": way } as React.CSSProperties}>
      <span className="cmp-near is-before">
        <span>{near.before}</span>
      </span>
      <span className="cmp-it">
        {one ? (
          <>
            {one.head}
            {one.out ? <del className="is-letter">{one.out}</del> : null}
            {one.in ? <ins>{one.in}</ins> : null}
            {one.tail}
          </>
        ) : (
          <>
            {joined ? null : " "}
            {was ? <del>{was}</del> : null}
            {was && now ? " " : null}
            {now ? <ins>{now}</ins> : null}
          </>
        )}
      </span>
      <span className="cmp-near">
        <span>{near.after}</span>
      </span>
    </p>
  );
}

/** A version's words with its changes marked, under a field that types over them. */
function Sheet({
  side,
  label,
  text,
  onChange,
  list,
  now,
  onPick,
  scroller,
  field,
  placeholder,
  children,
}: {
  side: "out" | "in";
  label: string;
  text: string;
  onChange: (text: string) => void;
  /** In reading order, for the text as it was last compared. */
  list: readonly Change[];
  now: number | undefined;
  onPick: (id: number) => void;
  scroller: RefObject<HTMLDivElement | null>;
  field?: RefObject<HTMLTextAreaElement | null>;
  placeholder: string;
  children?: ReactNode;
}) {
  return (
    <div className="cmp-sheet">
      <div className="cmp-top">
        <p className="cmp-label">{label}</p>
        {children}
      </div>
      <div ref={scroller} className="cmp-text">
        <p aria-hidden="true">
          {list.map((c, i) => {
            const [from, to] = c[side];
            return (
              <Fragment key={c.id}>
                {text.slice(list[i - 1]?.[side][1] ?? 0, from)}
                {to > from ? (
                  <mark data-c={c.id} className={clsx(side === "out" ? "is-out" : "is-in", c.id === now && "is-now")}>
                    {text.slice(from, to)}
                  </mark>
                ) : (
                  <i data-c={c.id} className={clsx("cmp-here", c.id === now && "is-now")} />
                )}
              </Fragment>
            );
          })}
          {text.slice(list.at(-1)?.[side][1] ?? 0)}
          {/* A last empty line still takes its height. */}
          {"​"}
        </p>
        <textarea
          ref={field}
          aria-label={label}
          value={text}
          maxLength={MOST}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onClick={(e) => {
            const p = e.currentTarget.selectionStart;
            if (p !== e.currentTarget.selectionEnd) return;
            const hit = list.find((c) => p >= c[side][0] && p <= c[side][1]);
            if (hit) onPick(hit.id);
          }}
        />
      </div>
    </div>
  );
}

interface Thread {
  id: number;
  d: string;
}

/** From each mark along the foot of its line to the sheet's edge, across the gap, and along the other sheet to its mark. */
function threads(table: HTMLElement, left: HTMLElement, right: HTMLElement): Thread[] {
  const o = table.getBoundingClientRect();
  const l = left.getBoundingClientRect();
  const r = right.getBoundingClientRect();
  if (r.left < l.right) return [];
  const out: Thread[] = [];
  for (const from of left.querySelectorAll<HTMLElement>("[data-c]")) {
    const to = right.querySelector<HTMLElement>(`[data-c="${from.dataset.c}"]`);
    const a = from.getClientRects();
    const b = to?.getClientRects();
    const p = a[a.length - 1];
    const q = b?.[0];
    if (!p || !q) continue;
    if (p.bottom < l.top + 8 || p.bottom > l.bottom - 4 || q.bottom < r.top + 8 || q.bottom > r.bottom - 4) continue;
    const [x1, y1, x2, y2] = [p.right - o.left, p.bottom - o.top - 1.5, q.left - o.left, q.bottom - o.top - 1.5];
    const edge = l.right - o.left + 14;
    const over = r.left - o.left - 14;
    const half = (over - edge) / 2;
    out.push({ id: Number(from.dataset.c), d: `M${x1} ${y1}H${edge}C${edge + half} ${y1} ${over - half} ${y2} ${over} ${y2}H${x2}` });
  }
  return out;
}

export function Compare() {
  const [text, setText] = useState({ sent: SENT, back: BACK });
  // Typing never waits for a long contract to be compared.
  const read = useDeferredValue(text);
  const list = useMemo(() => changes(read.sent, read.back), [read]);
  const order = useMemo(() => byCost(list), [list]);
  const [at, setAt] = useState(0);
  const [way, setWay] = useState(0);
  const [lines, setLines] = useState<Thread[]>([]);
  const table = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const place = order.length ? Math.min(at, order.length - 1) : 0;
  const now = order[place];
  const sample = read.sent === SENT && read.back === BACK;
  const settled = read === text;

  useLayoutEffect(() => {
    if (table.current && left.current && right.current) setLines(settled ? threads(table.current, left.current, right.current) : []);
  }, [list, settled]);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (table.current && left.current && right.current) setLines(threads(table.current, left.current, right.current));
      });
    };
    const size = new ResizeObserver(draw);
    size.observe(table.current!);
    const sheets = [left.current!, right.current!];
    for (const s of sheets) s.addEventListener("scroll", draw, { passive: true });
    void document.fonts.ready.then(draw);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      for (const s of sheets) s.removeEventListener("scroll", draw);
    };
  }, []);

  /** Brings a change to the big line, and both sheets to where it is. */
  function show(to: number, step: number) {
    setAt(to);
    setWay(step);
    const id = order[to]?.id;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const s of [left.current, right.current]) {
      const mark = s?.querySelector<HTMLElement>(`[data-c="${id}"]`);
      if (s && mark && s.scrollHeight > s.clientHeight + 2) s.scrollTo({ top: mark.offsetTop - s.clientHeight / 2 + 16, behavior: still ? "auto" : "smooth" });
    }
  }
  const turn = (step: number) => show((place + step + order.length) % order.length, step);
  const pick = (id: number) => {
    const to = order.findIndex((c) => c.id === id);
    if (to >= 0 && to !== place) show(to, to > place ? 1 : -1);
  };
  const put = (next: { sent: string; back: string }) => {
    setText(next);
    setAt(0);
    setWay(0);
  };

  const said = !sample ? "" : now?.now === THEY_SAID.about ? " It’s the one they told you about." : " They didn’t mention it.";
  const missing = !read.sent.trim() ? (read.back.trim() ? "Now paste the version you sent." : "Paste the version you sent, then the one that came back.") : !read.back.trim() ? "Now paste the one that came back." : null;

  return (
    <div className="cmp">
      <div className="cmp-reader">
        <div className="cmp-bar">
          <p className="cmp-count">
            {missing ? null : list.length === 0 ? "No changes" : `${list.length.toLocaleString("en-US")} ${list.length === 1 ? "change" : "changes"}`}
            {missing || (list.length < 2 && !sample) ? null : <span className="max-sm:hidden">{sample ? ", and they mentioned one" : ", the riskiest first"}</span>}
          </p>
          {order.length > 1 ? (
            <div className="cmp-turn">
              <button type="button" onClick={() => turn(-1)} aria-label="Previous change">
                <ChevronLeft aria-hidden="true" />
              </button>
              <span aria-hidden="true">
                {place + 1} of {order.length.toLocaleString("en-US")}
              </span>
              <button type="button" onClick={() => turn(1)}>
                <span>
                  Next<span className="max-sm:sr-only"> change</span>
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
        <div role="status" className="cmp-now">
          {missing ? (
            <p className="cmp-ask">{missing}</p>
          ) : now ? (
            <>
              <Line key={`${now.id}-${now.was}-${now.now}`} change={now} back={read.back} way={way} />
              <p className="cmp-note">
                {now.note}
                {said}
              </p>
            </>
          ) : (
            <>
              <p className="cmp-ask">They match, word for word.</p>
              <p className="cmp-note">Line breaks, quotation marks and dashes weren’t counted.</p>
            </>
          )}
        </div>
      </div>

      <div ref={table} className="cmp-table">
        <svg aria-hidden="true" className="cmp-threads">
          {[...lines].sort((a, b) => Number(a.id === now?.id) - Number(b.id === now?.id)).map((t) => (
            <path key={t.id} d={t.d} className={clsx(t.id === now?.id && "is-now")} />
          ))}
        </svg>
        <Sheet side="out" label="What you sent" text={text.sent} onChange={(sent) => put({ ...text, sent })} list={settled ? list : []} now={now?.id} onPick={pick} scroller={left} field={field} placeholder="Paste it here" />
        <Sheet side="in" label="What came back" text={text.back} onChange={(back) => put({ ...text, back })} list={settled ? list : []} now={now?.id} onPick={pick} scroller={right} placeholder="Paste it here">
          {sample ? <p className="cmp-said">“{THEY_SAID.words}”</p> : null}
        </Sheet>
      </div>
      <div className="cmp-foot">
        <button
          type="button"
          onClick={() => {
            if (!sample) return put({ sent: SENT, back: BACK });
            put({ sent: "", back: "" });
            field.current?.focus();
          }}
        >
          {sample ? "Compare your own" : "Back to the sample"}
        </button>
      </div>
    </div>
  );
}
