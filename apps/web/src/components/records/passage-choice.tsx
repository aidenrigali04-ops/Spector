"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { choosePassage } from "@/app/(paper)/(app)/matters/[id]/records/actions";
import { Button } from "@/components/ui";

/** One place the quote's words stand on the page, with a few words either side to tell it from the others. */
export interface PassagePlace {
  start: number;
  end: number;
  before: string;
  quote: string;
  after: string;
}

/**
 * The same words stand on this page more than once (track D, slice 6), so the quote's link can't say which place
 * was meant. A member says which; until then an answer quoting these words stays Needs review. The choice is kept
 * with their name for this version of the page's text, and the newest choice decides.
 */
export function PassageChoice({
  pageId,
  revision,
  places,
  picked,
  timeZone,
  readOnly = false,
}: {
  pageId: string;
  revision: number;
  places: PassagePlace[];
  /** The newest choice: the place, who chose it and when. */
  picked: { start: number; end: number; byName: string; at: string } | null;
  /** The firm's time zone: the choice's date is the firm's day. */
  timeZone: string;
  /** The matter was shared with the reader to look at: the places are listed, and somebody who works on it chooses. */
  readOnly?: boolean;
}) {
  const chosenOn = picked ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(new Date(picked.at)) : "";
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  function choose(place: PassagePlace, n: number) {
    setMessage(null);
    start(async () => {
      const done = await choosePassage({ pageId, revision, quote: place.quote, start: place.start, end: place.end });
      if (!done.ok) return setMessage({ tone: "error", text: done.message });
      setMessage({ tone: "ok", text: `Saved: the quote means place ${n}.` });
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="passage-choice-heading" className="flex flex-col gap-3 rounded-sm border border-line p-3">
      <h3 id="passage-choice-heading" className="text-sm font-semibold text-ink">
        These words appear {places.length} times on this page
      </h3>
      <p className="text-sm text-ink-2">
        {picked
          ? `${picked.byName || "A member"} chose the place the quote means on ${chosenOn}. It is highlighted in the text.${readOnly ? "" : " Choose another place if that is wrong."}`
          : "Which place does the quote mean? Until a member chooses, an answer that quotes these words stays Needs review. The places are numbered in the text."}
      </p>
      <ol className="flex flex-col gap-2">
        {places.map((p, i) => {
          const chosen = picked?.start === p.start && picked.end === p.end;
          return (
            <li key={p.start} className="flex flex-wrap items-start justify-between gap-2 rounded-sm bg-surface p-2 text-sm">
              <p className="min-w-0 flex-1 text-ink-2">
                <span className="font-medium text-ink tabular-nums">Place {i + 1}. </span>
                {p.before}
                <mark className="rounded-sm bg-warn-soft text-ink">{p.quote}</mark>
                {p.after}
              </p>
              {chosen ? (
                <span className="shrink-0 text-sm font-medium text-ink">Chosen</span>
              ) : readOnly ? null : (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => choose(p, i + 1)}>
                  This one<span className="sr-only">(place {i + 1})</span>
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      <p role="status" className={message?.tone === "error" ? "text-sm text-danger" : "text-sm text-ink-2"}>
        {message?.text ?? ""}
      </p>
    </section>
  );
}
