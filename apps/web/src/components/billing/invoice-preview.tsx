"use client";

import { useEffect, useRef, useState } from "react";
import type { InvoiceDocData } from "@/lib/billing";

/*
 * The draft as the PDF it will become, drawn in the browser (M5, slice 1). The PDF library and the document
 * load only here, inside an effect, so neither is in the editor's first bundle nor ever runs on the server.
 * It re-draws half a second after the draft last changed, and only the newest drawing reaches the frame.
 */

const REDRAW_MS = 500;

export function InvoicePreview({ data, hidden = false }: { data: InvoiceDocData; hidden?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The newest drawing asked for: an older one that finishes late is dropped. */
  const newest = useRef(0);
  const shown = useRef<string | null>(null);
  const drawnOnce = useRef(false);

  useEffect(() => {
    if (hidden) return;
    const mine = ++newest.current;
    const timer = window.setTimeout(
      () => {
        void (async () => {
          try {
            const [{ pdf }, { InvoiceDocument }] = await Promise.all([import("@react-pdf/renderer"), import("./invoice-document")]);
            const blob = await pdf(<InvoiceDocument data={data} />).toBlob();
            if (newest.current !== mine) return;
            const next = URL.createObjectURL(blob);
            if (shown.current) URL.revokeObjectURL(shown.current);
            shown.current = next;
            setUrl(next);
            setFailed(false);
          } catch (err) {
            if (newest.current !== mine) return;
            console.error("The invoice preview couldn't be drawn:", err);
            setFailed(true);
          }
        })();
      },
      drawnOnce.current ? REDRAW_MS : 0,
    );
    drawnOnce.current = true;
    return () => window.clearTimeout(timer);
  }, [data, hidden]);

  useEffect(
    () => () => {
      newest.current += 1;
      if (shown.current) URL.revokeObjectURL(shown.current);
      shown.current = null;
    },
    [],
  );

  if (hidden) return null;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {failed ? <p className="text-sm text-muted">The preview couldn&apos;t be drawn. The invoice is unaffected.</p> : null}
      {url ? (
        <iframe title="Invoice preview" src={`${url}#toolbar=0&navpanes=0&view=FitH`} className="min-h-0 w-full flex-1 rounded-md border border-line bg-paper" />
      ) : failed ? null : (
        <p className="text-sm text-muted">Drawing the preview…</p>
      )}
    </div>
  );
}
