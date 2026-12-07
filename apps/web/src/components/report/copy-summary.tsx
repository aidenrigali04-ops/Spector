"use client";

import { Button } from "@/components/ui/button";
import { SUMMARY_COPIED_COPY, SUMMARY_COPY_FAILED_COPY } from "@/lib/report";
import { Copy, FileText } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** "Copy summary": writes the report text to the clipboard and says whether it worked (announced, not a popup). */
export function CopySummary({ text }: { text: string }) {
  const [message, setMessage] = useState("");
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
    setMessage(done ? SUMMARY_COPIED_COPY : SUMMARY_COPY_FAILED_COPY);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 6000);
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => void copy()}>
        <Copy aria-hidden />
        Copy summary
      </Button>
      <span role="status" className="text-caption text-muted-foreground">
        {message}
      </span>
    </>
  );
}

/**
 * The quiet row under a finished check's answer: the printable report (a link, where History is on to
 * open it from) and the copied summary. Two ghost actions; the answer card keeps the page's one primary.
 */
export function ReportRow({ checkId, text, reportOn }: { checkId: string; text: string; reportOn: boolean }) {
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
      <CopySummary text={text} />
    </div>
  );
}
