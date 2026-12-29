"use client";

import type { PageComparison, PageCorrection } from "@spector/db";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { comparePageWithImage, correctPageText } from "@/app/(paper)/(app)/matters/[id]/records/actions";
import { Button, Field, Input, Textarea } from "@/components/ui";

/** A day as "Dec 21, 2026" in the firm's time zone, the same on the server and in the browser. */
const dayIn = (timeZone: string) => {
  const format = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });
  return (iso: string) => format.format(new Date(iso));
};

/** What one comparison covered, in words. */
export function comparedWhat(c: Pick<PageComparison, "start" | "end">, textLength: number, span: { start: number; end: number } | null): string {
  if (c.start === 0 && c.end >= textLength) return "the whole page";
  if (span && c.start === span.start && c.end === span.end) return "the highlighted passage";
  return "a passage on this page";
}

/**
 * Checking a page's text against its image (track D, slice 3), or against the file where there is none: a Word file has
 * no page images. A member says whether the highlighted passage (or, with none, the whole page) matches, and may correct
 * the text. A comparison belongs to the reading it was made of: a correction starts the page with none, and the answers
 * that quoted the earlier text go back to Needs review.
 */
export function PageReading({
  pageId,
  pageNo,
  revision,
  text,
  span,
  against = "image",
  comparisons,
  corrections,
  timeZone,
  readOnly = false,
}: {
  pageId: string;
  pageNo: number;
  revision: number;
  text: string;
  span: { start: number; end: number } | null;
  against?: "image" | "original";
  comparisons: PageComparison[];
  corrections: PageCorrection[];
  /** The firm's time zone: a comparison's date is the firm's day, not the server's. */
  timeZone: string;
  /** The matter was shared with the reader to look at: what others found is shown, and there's nothing to answer. */
  readOnly?: boolean;
}) {
  const day = dayIn(timeZone);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [editing, setEditing] = useState(false);
  // The draft and the reading it was begun on: the page's text can change under somebody who is typing.
  const [draft, setDraft] = useState(text);
  const [begunOn, setBegunOn] = useState(revision);
  const [reason, setReason] = useState("");
  // Closing the editor (saved or canceled) puts focus back on the button that opened it.
  const opener = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) opener.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const scope = span ?? { start: 0, end: text.length };
  const what = span ? "the highlighted passage" : "this page's text";

  function compare(outcome: "matches" | "differs") {
    setMessage(null);
    start(async () => {
      const done = await comparePageWithImage({ pageId, revision, start: scope.start, end: scope.end, outcome });
      if (!done.ok) return setMessage({ tone: "error", text: done.message });
      setMessage({ tone: "ok", text: outcome === "matches" ? `Saved: the text matches the ${against}.` : `Saved: the text differs from the ${against}.` });
      router.refresh();
    });
  }

  function save() {
    setMessage(null);
    start(async () => {
      const done = await correctPageText({ pageId, revision: begunOn, text: draft, reason });
      if (!done.ok) return setMessage({ tone: "error", text: done.message });
      setEditing(false);
      setReason("");
      setMessage({ tone: "ok", text: "Saved the corrected text. The earlier text is kept." });
      router.refresh();
    });
  }

  if (readOnly && comparisons.length === 0 && corrections.length === 0) return null;
  return (
    <section aria-labelledby="reading-heading" className="flex flex-col gap-3 rounded-sm border border-line p-3">
      <h3 id="reading-heading" className="text-sm font-semibold text-ink">
        {readOnly ? `The text and the ${against}` : `Check the text against the ${against}`}
      </h3>
      {readOnly ? null : (
        <>
          <p className="text-sm text-ink-2">
            Does {what} match the {against === "image" ? "page image" : "original"}? Your answer is kept with your name for this version of the text.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending} onClick={() => compare("matches")}>
              It matches
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => compare("differs")}>
              It differs
            </Button>
            {editing ? null : (
              <Button
                ref={opener}
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  setDraft(text);
                  setBegunOn(revision);
                  setEditing(true);
                }}
              >
                Correct the text
              </Button>
            )}
          </div>
          <p role="status" className={message?.tone === "error" ? "text-sm text-danger" : "text-sm text-ink-2"}>
            {message?.text ?? ""}
          </p>
        </>
      )}

      {editing ? (
        <div className="flex flex-col gap-3">
          <Field label={`The text of page ${pageNo}`} hint={`Type what the ${against === "image" ? "page image" : "original"} says. The earlier text is kept, and answers that quoted it go back to Needs review.`}>
            {({ id, describedBy }) => (
              <Textarea id={id} aria-describedby={describedBy} rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />
            )}
          </Field>
          <Field label="Why you're changing it">
            {({ id }) => <Input id={id} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !draft.trim() || !reason.trim() || draft === text} onClick={save}>
              Save the correction
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {comparisons.length > 0 ? (
        <ul aria-label={`Comparisons with the ${against}`} className="flex flex-col gap-1 text-sm text-ink-2">
          {comparisons.map((c, i) => (
            <li key={`${c.at}-${i}`}>
              {c.byName || "A member"} found {comparedWhat(c, text.length, span)} {c.outcome === "matches" ? "matches" : "differs from"} the {against} · {day(c.at)}
            </li>
          ))}
        </ul>
      ) : null}
      {corrections.length > 0 ? (
        <ul aria-label="Corrections to the text" className="flex flex-col gap-2 text-sm text-ink-2">
          {corrections.map((c) =>
            // With no text before it, it wasn't a correction but the page's first text: typed in, or read later than the rest.
            c.typed ? (
              <li key={c.revision}>
                {c.byName || "A member"} typed in this page · {day(c.at)} · Before that: {c.reason}
              </li>
            ) : c.text === "" ? (
              <li key={c.revision}>
                {c.byName || "A member"} had this page read · {day(c.at)} · Before that: {c.reason}
              </li>
            ) : (
            <li key={c.revision}>
              {c.byName || "A member"} corrected the text · {day(c.at)} · {c.reason}
              <details className="mt-1">
                <summary className="cursor-pointer text-cta-ink">The text before this correction (version {c.revision})</summary>
                <pre className="mt-1 max-h-60 overflow-y-auto rounded-sm border border-line bg-card p-2 font-sans whitespace-pre-wrap text-ink">{c.text}</pre>
              </details>
            </li>
            ),
          )}
        </ul>
      ) : null}
    </section>
  );
}
