"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { boxesOf, missesWords, type Box, type PagePlaces } from "@/lib/page-places";
import { scrollWithin } from "@/lib/scroll-within";
import { useFind, type PassageMark } from "./find-in-record";

/**
 * A page's image, with the cited passage marked on it as it is in the text beside it, and the words being looked for.
 * Where they stand is asked for once the page is shown (`/api/crm/records/[id]/places`), so the image never waits for
 * it. Only a page with its own text can say: `ownText` is false for a scan, whose words were read from the picture.
 *
 * `alone`: the text isn't beside it, so the image goes to the passage itself.
 */
export function PageImage({
  record,
  pageNo,
  revision,
  ownText,
  typed = false,
  src,
  passages,
  lead,
  alone,
}: {
  record: string;
  pageNo: number;
  revision: number;
  ownText: boolean;
  /** A person typed in its text, because nobody could read the page. */
  typed?: boolean;
  src: string;
  passages: PassageMark[];
  lead: number | null;
  alone: boolean;
}) {
  const { spans } = useFind();
  const places = usePlaces(ownText ? `/api/crm/records/${record}/places?page=${pageNo}&r=${revision}` : null);
  const known = typeof places === "object" ? places : null;
  const words = known?.words ?? null;
  const cited = useMemo(() => passages.map((p) => ({ n: p.n, boxes: words ? boxesOf(words, p) : [] })), [words, passages]);
  const found = useMemo(() => (words ? spans.flatMap((s) => boxesOf(words, s)) : []), [words, spans]);

  const first = useRef<HTMLSpanElement>(null);
  const marked = cited.some((c) => c.boxes.length > 0);
  const partly = marked && passages.some((p) => missesWords(known?.unplaced ?? [], p));
  useEffect(() => {
    if (alone && marked) scrollWithin(first.current, { block: "center" });
  }, [alone, marked]);

  return (
    <>
      <div className="relative overflow-hidden rounded-sm border border-line bg-white">
        {/* A signed, short-lived link to a private image: not one for the image optimizer to fetch and cache. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`Image of page ${pageNo}`} className="w-full" />
        <div aria-hidden className="pointer-events-none absolute inset-0 mix-blend-multiply">
          {found.map((b, i) => (
            <span key={`f${i}`} data-testid="found-on-image" className="absolute rounded-xs bg-cta-soft-hover" style={at(b)} />
          ))}
          {cited.map((c, i) =>
            c.boxes.map((b, j) => (
              <span key={`${i}-${j}`} ref={i === (lead ?? 0) && j === 0 ? first : undefined} data-testid="passage-on-image" className="absolute rounded-xs bg-warn-soft" style={at(b)}>
                {c.n > 0 && j === 0 ? <sup className="absolute right-full mr-0.5 text-xs font-semibold text-ink tabular-nums">{c.n}</sup> : null}
              </span>
            )),
          )}
        </div>
      </div>
      <figcaption className="text-xs text-muted">
        The page as it is in the record.
        {known?.printedPage && known.printedPage !== String(pageNo) ? (
          <>
            {" "}
            The number printed on it is <span className="font-medium text-ink-2">{known.printedPage}</span>.
          </>
        ) : null}
        {passages.length ? ` ${said(ownText, typed, places, marked, partly)}` : null}
      </figcaption>
    </>
  );
}

const at = (b: Box) => ({ left: `${b.left / 100}%`, top: `${b.top / 100}%`, width: `${(b.right - b.left) / 100}%`, height: `${(b.bottom - b.top) / 100}%` });

/** Whether the passage is marked on the image, all of it or part, and why not when it isn't. */
function said(ownText: boolean, typed: boolean, places: Places, marked: boolean, partly: boolean): string {
  if (typed) return "A person typed in its text, so the passage is marked only in the text.";
  if (!ownText) return "Its text was read from the image, so the passage is marked only in the text.";
  if (places === "asking") return "Marking the passage on it…";
  if (places !== "none" && places.words === null) return "The page's text was corrected, so the passage is marked only in the text.";
  if (partly) return "Part of the passage is marked on it. All of it is marked in the text.";
  return marked ? "The passage is marked on it." : "The passage couldn't be marked on it. It's marked in the text.";
}

type Places = PagePlaces | "asking" | "none";

function usePlaces(url: string | null): Places {
  const [got, setGot] = useState<{ url: string; places: Places } | null>(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void (async () => {
      let places: Places = "none";
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (res.ok) places = (await res.json()) as PagePlaces;
      } catch {
        // As when it can't be said: the passage is marked in the text either way.
      }
      if (!controller.signal.aborted) setGot({ url, places });
    })();
    return () => controller.abort();
  }, [url]);
  if (!url) return "none";
  return got?.url === url ? got.places : "asking";
}
