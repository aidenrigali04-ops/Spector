"use client";

import { useEffect, useRef } from "react";
import { scrollWithin } from "@/lib/scroll-within";

/**
 * The Document tab in a chat: the document sent with the questions, with the passage an answer quoted
 * marked and scrolled to. Its text lives in this page's memory only (Choice 5).
 */

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where `quote` is in `text`, whitespace ignored (as grounding compares them); null when it isn't there. */
export function findPassage(text: string, quote: string): { start: number; end: number } | null {
  const words = quote.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const m = new RegExp(words.map(escape).join("\\s+")).exec(text);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

export function QuoteDocument({
  name,
  text,
  passage,
}: {
  name: string;
  text: string;
  passage: string | null;
}) {
  const mark = useRef<HTMLElement>(null);
  const span = passage ? findPassage(text, passage) : null;
  useEffect(() => {
    scrollWithin(mark.current, { block: "center" });
  }, [passage]);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">{name}</p>
      <p data-testid="quote-document" className="text-sm whitespace-pre-wrap">
        {span ? (
          <>
            {text.slice(0, span.start)}
            <mark ref={mark} className="rounded-xs bg-surface px-0.5 text-ink">
              {text.slice(span.start, span.end)}
            </mark>
            {text.slice(span.end)}
          </>
        ) : (
          text
        )}
      </p>
    </div>
  );
}
