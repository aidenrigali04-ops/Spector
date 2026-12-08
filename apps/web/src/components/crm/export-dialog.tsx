"use client";

import type { EditableObject } from "@spector/core";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, DialogClose, Radios } from "../ui";

/*
 * Export, as HubSpot's: Export view in Actions takes every record the view matches, Export in the
 * bulk bar takes the rows selected; either comes as CSV or Excel, with the table's columns in its
 * order. The file downloads at once, and the toast says how many records it holds.
 */

type Format = "csv" | "xlsx";

export interface ExportTarget {
  object: EditableObject;
  /** What one and many of the records are called: ["client", "clients"]. */
  noun: [one: string, many: string];
  /** The index's address as the table reads it. */
  params: string;
}

/* ─────────────────────── the table on screen, for Actions ─────────────────────── */

/** What Actions' Export view exports: the table on screen, and how many records it matches. */
export interface IndexExport extends ExportTarget {
  total: number;
}

let current: IndexExport | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The table on screen offers Export view to the page's Actions, which sits outside the index's state. */
export function useIndexExport(target: IndexExport) {
  const { object, params, total } = target;
  const [one, many] = target.noun;
  useEffect(() => {
    const mine: IndexExport = { object, noun: [one, many], params, total };
    current = mine;
    listeners.forEach((l) => l());
    return () => {
      if (current !== mine) return;
      current = null;
      listeners.forEach((l) => l());
    };
  }, [object, one, many, params, total]);
}

/** What Actions can export on this page, if a table is showing. */
export function useCurrentIndexExport(): IndexExport | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/* ─────────────────────────────── the download ─────────────────────────────── */

type Downloaded = { ok: true; count: number } | { ok: false; message: string };

/** The file's name from its Content-Disposition, UTF-8 first. */
function fileName(disposition: string | null, format: Format): string {
  const utf8 = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8) {
    try {
      return decodeURIComponent(utf8);
    } catch {
      // A malformed name falls through to the plain one.
    }
  }
  return disposition?.match(/filename="([^"]+)"/i)?.[1] ?? `export.${format}`;
}

/** Asks for the file and saves it where the browser saves downloads; null once cancelled. */
async function download(target: ExportTarget, ids: readonly string[] | null, format: Format, signal: AbortSignal): Promise<Downloaded | null> {
  let response: Response;
  try {
    response = await fetch("/api/crm/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ object: target.object, params: target.params, ...(ids ? { ids } : {}), format }),
      signal,
    });
  } catch {
    return signal.aborted ? null : { ok: false, message: "Couldn't reach Spector. Check your connection and try again." };
  }
  const count = response.headers.get("X-Export-Count");
  if (!response.ok || count === null) {
    // Signed out, the request lands on the sign-in page instead of a file.
    if (response.redirected) return { ok: false, message: "Sign in again to export." };
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    return { ok: false, message: body?.message ?? "Couldn't export. Try again." };
  }
  let file: Blob;
  try {
    file = await response.blob();
  } catch {
    return signal.aborted ? null : { ok: false, message: "Couldn't export. Try again." };
  }
  if (signal.aborted) return null;
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName(response.headers.get("Content-Disposition"), format);
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has the file once the click is handled; the address can go a little later.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { ok: true, count: Number(count) };
}

/* ──────────────────────────────── the dialog ──────────────────────────────── */

const FORMATS = [
  { value: "csv", label: "CSV", hint: "Opens in any spreadsheet app" },
  { value: "xlsx", label: "Excel", hint: "An .xlsx workbook, with dates and numbers Excel can sort" },
];

/**
 * Export view, or Export of a selection (`ids`, or every match when the bar says "All N selected").
 * `count` is how many records the person is looking at.
 */
export function ExportDialog({
  target,
  ids,
  count,
  selection,
  onClose,
}: {
  target: ExportTarget;
  ids: readonly string[] | null;
  count: number;
  /** From the bulk bar: the records chosen, rather than the view. */
  selection: boolean;
  onClose: () => void;
}) {
  const { notify } = useShell();
  const [format, setFormat] = useState<Format>("csv");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  // Closed while the file is on its way, the export is cancelled: nothing downloads.
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const [one, many] = target.noun;
  const records = `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
  const run = async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    const done = await download(target, ids, format, controller.signal);
    if (!done) return;
    setBusy(false);
    if (!done.ok) return setError(done.message);
    onClose();
    notify(`Exported ${done.count.toLocaleString("en-US")} ${done.count === 1 ? one : many}`);
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? null : onClose())}
      title={selection ? `Export ${records}` : "Export view"}
      description={
        selection
          ? `The ${records} you selected, with the table's columns.`
          : count
            ? `The ${records} this view shows, with its columns, in its order.`
            : `This view shows no ${many}: the file will hold only the columns' names.`
      }
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={busy} onClick={() => void run()}>
            Export
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        aria-describedby={error ? errorId : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-ink">Format</legend>
          <Radios aria-label="Format" value={format} onValueChange={(v) => setFormat(v as Format)} options={FORMATS} />
        </fieldset>
        {error ? (
          <p id={errorId} role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
