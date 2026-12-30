"use client";

import { printedMark, typedMark } from "@spector/core";
import { useState } from "react";
import { Field, Select, Spinner, Textarea } from "../ui";

/** A page a passage can be picked from. */
export interface PassagePage {
  id: string;
  pageNo: number;
  /** A person typed its text in. */
  typed?: boolean;
  /** The number printed on it, where the list says it. */
  printedPage?: string | null;
}

/** A passage of a page: where it starts and ends in the page's text, and its words. */
export interface PickedPassage {
  pageId: string;
  start: number;
  end: number;
  quote: string;
}

/**
 * A page of a record, and a passage selected in its text with the mouse, or Shift and the arrow keys. The span is counted
 * as the Records viewer counts it, so a link to it opens on the passage. Another page starts with nothing selected.
 */
export function PassagePicker({
  pages,
  pageId,
  onPage,
  text,
  hint,
  onPick,
}: {
  pages: readonly PassagePage[];
  pageId: string;
  onPage: (id: string) => void;
  /** The chosen page's text; null while it's read. */
  text: string | null;
  /** What to select, under the passage. */
  hint: string;
  onPick: (passage: PickedPassage | null) => void;
}) {
  const [selected, setSelected] = useState("");
  const pick = (el: HTMLTextAreaElement) => {
    const { selectionStart: start, selectionEnd: end } = el;
    const quote = end > start && text !== null ? text.slice(start, end) : "";
    setSelected(quote);
    onPick(quote ? { pageId, start, end, quote } : null);
  };
  return (
    <>
      <Field label="Page">
        {({ id, describedBy }) => (
          <Select
            id={id}
            aria-describedby={describedBy}
            value={pageId}
            onValueChange={(v) => {
              setSelected("");
              onPick(null);
              onPage(v);
            }}
            options={pages.map((p) => ({ value: p.id, label: `Page ${p.pageNo}${printedMark(p.pageNo, p.printedPage)}${typedMark(p.typed)}` }))}
          />
        )}
      </Field>
      {text === null ? (
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <Spinner /> Loading the page
        </p>
      ) : (
        <Field label="Passage" hint={hint}>
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              readOnly
              rows={10}
              value={text}
              onSelect={(e) => pick(e.currentTarget)}
              onKeyUp={(e) => pick(e.currentTarget)}
              onMouseUp={(e) => pick(e.currentTarget)}
            />
          )}
        </Field>
      )}
      <p className="text-sm text-ink-2" aria-live="polite">
        {selected ? `Selected: “${selected.length > 200 ? `${selected.slice(0, 200)}…` : selected}”` : "Nothing selected yet."}
      </p>
    </>
  );
}
