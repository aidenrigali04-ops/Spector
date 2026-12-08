"use client";

import { Button, Textarea } from "@/components/ui";
import {
  SUMMARY_COPIED_COPY,
  SUMMARY_COPY_BY_HAND_COPY,
  SUMMARY_COPY_FAILED_COPY,
} from "@/lib/report";
import { Copy, FileText } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * "Copy summary": writes the report text to the clipboard and says whether it worked (announced, not a
 * popup). When copying fails: with the report link beside it, the line points there; without it
 * (`reportOn` false) the summary text is shown to select by hand.
 */
export function CopySummary({ text, reportOn = true }: { text: string; reportOn?: boolean }) {
  const [shown, setShown] = useState<{ n: number; message: string; failed: boolean }>({
    n: 0,
    message: "",
    failed: false,
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function copy() {
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      // Say how to get the text instead.
    }
    const message = done
      ? SUMMARY_COPIED_COPY
      : reportOn
        ? SUMMARY_COPY_FAILED_COPY
        : SUMMARY_COPY_BY_HAND_COPY;
    setShown((s) => ({ n: s.n + 1, message, failed: !done }));
    if (timer.current) clearTimeout(timer.current);
    // The by-hand text stays up: it is the only way to the summary.
    if (done || reportOn)
      timer.current = setTimeout(
        () => setShown((s) => ({ ...s, message: "", failed: false })),
        6000,
      );
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => void copy()}>
        <Copy aria-hidden />
        Copy summary
      </Button>
      {/* A new element each time, so a repeated "Summary copied" is announced again; no gap when empty. */}
      <span role="status" className="text-xs text-muted empty:-ml-2">
        {shown.message ? <span key={shown.n}>{shown.message}</span> : null}
      </span>
      {shown.failed && !reportOn ? (
        <Textarea
          readOnly
          aria-label="Summary"
          rows={8}
          value={text}
          onFocus={(e) => e.currentTarget.select()}
          className="basis-full text-sm"
        />
      ) : null}
    </>
  );
}

/**
 * The quiet row under a finished check's answer: the printable report (a link, where History is on to
 * open it from) and the copied summary, then any more quiet actions. All ghost; the answer card keeps the page's one primary.
 */
export function ReportRow({
  checkId,
  text,
  reportOn,
  children,
}: {
  checkId: string;
  text: string;
  reportOn: boolean;
  /** More quiet actions after these two (the check page's Delete). */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {reportOn ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={`/checks/${encodeURIComponent(checkId)}/report`}>
            <FileText aria-hidden />
            Print or save as PDF
          </Link>
        </Button>
      ) : null}
      <CopySummary text={text} reportOn={reportOn} />
      {children}
    </div>
  );
}
