"use client";

import { toCsv, yearDate } from "@spector/core";
import { clsx } from "clsx";
import { Download } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { undoImport, type ImportUndone } from "@/app/(paper)/(app)/clients/import-actions";
import type { ImportOutcomeKind, ImportRun, ImportRunRow } from "@/server/crm/imports";
import { ProductLogo } from "../brand/logos";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, Callout, Dialog, DialogClose, EmptyState, Segmented, Skeleton, TBody, TD, TH, THead, Table } from "../ui";
import { counted, IMPORT_NOUN, reasonText } from "./import-parts";
import { useClientListHref } from "./list-memory";
import { recordHref } from "./record-actions";

/*
 * Import history, from the Clients and People indexes' Actions: each run with who ran it, when, the file and its
 * counts; a run's rows by outcome, each naming its record (while the reader can see it) or why it wasn't imported;
 * the rows not imported as a CSV with the file's own columns, to fix and import again; and Undo import, once.
 */

const KIND = { client: "Clients", person: "People" } as const;
const OUTCOME: Record<ImportOutcomeKind, string> = { created: "Created", updated: "Updated", skipped: "Skipped", refused: "Refused" };
const OUTCOME_TONE: Record<ImportOutcomeKind, string> = {
  created: "bg-ok-soft text-ok",
  updated: "bg-cta-soft text-cta-ink",
  skipped: "bg-surface text-ink-2",
  refused: "bg-danger-soft text-danger",
};

/** "Clients / Import history", and the run's file after it on a run's own page. */
export function ImportsCrumbs({ run }: { run?: string }) {
  const listHref = useClientListHref();
  const crumb = "flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink";
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href={listHref} className={crumb}>
          <ProductLogo product="clients" size={16} />
          Clients
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      {run ? (
        <>
          <li className="shrink-0">
            <Link href="/clients/imports" className={crumb}>
              Import history
            </Link>
          </li>
          <li aria-hidden className="text-muted">
            /
          </li>
          <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
            {run}
          </li>
        </>
      ) : (
        <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
          Import history
        </li>
      )}
    </TopBarCrumbs>
  );
}

/** "198 created, 2 skipped": the outcomes a run had, leaving out those it had none of. */
function countsText(run: ImportRun): string {
  const parts = (["created", "updated", "skipped", "refused"] as const).filter((k) => run.counts[k]).map((k) => `${run.counts[k].toLocaleString("en-US")} ${k}`);
  return parts.length ? parts.join(", ") : "Nothing imported";
}

export function ImportHistory({ runs, limited, now, timeZone }: { runs: ImportRun[]; limited: boolean; now: string; timeZone: string }) {
  if (!runs.length) {
    return (
      <EmptyState title="No imports yet">
        Import a client or people list from a CSV or Excel file with Import on Clients or People. Each run shows up here, with every row&apos;s outcome.
      </EmptyState>
    );
  }
  const today = new Date(now);
  const when = (iso: string) => yearDate(new Date(iso), today, timeZone);
  const file = (r: ImportRun) => (
    <Link href={`/clients/imports/${r.id}`} className="rounded-sm text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
      {r.fileName}
    </Link>
  );
  const state = (r: ImportRun) => (r.undoneAt ? `Undone ${when(r.undoneAt)}` : null);
  return (
    <div className="px-4 pt-4 pb-10 md:px-6">
      <ul aria-label="Imports" className="flex flex-col divide-y divide-line rounded-md border border-line sm:hidden">
        {runs.map((r) => (
          <li key={r.id} className="px-3 py-2.5 text-sm">
            <p className="font-medium break-words">{file(r)}</p>
            <p className="mt-0.5 text-xs text-muted">
              {KIND[r.object]}, by {r.createdBy} on {when(r.createdAt)}. {countsText(r)}.{state(r) ? ` ${state(r)}.` : ""}
            </p>
          </li>
        ))}
      </ul>
      <Table label="Imports" className="hidden rounded-md border border-line sm:block">
        <THead>
          <tr>
            <TH>File</TH>
            <TH>Type</TH>
            <TH>Imported by</TH>
            <TH>Imported</TH>
            <TH>Outcome</TH>
          </tr>
        </THead>
        <TBody>
          {runs.map((r) => (
            <tr key={r.id}>
              <TD className="font-medium">{file(r)}</TD>
              <TD className="text-ink-2">{KIND[r.object]}</TD>
              <TD className="whitespace-nowrap text-ink-2">{r.createdBy}</TD>
              <TD className="whitespace-nowrap text-ink-2 tabular-nums">{when(r.createdAt)}</TD>
              <TD className="text-ink-2">
                {countsText(r)}
                {state(r) ? <span className="text-muted">. {state(r)}</span> : null}
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      {limited ? <p className="mt-3 text-sm text-muted">The latest 200 imports are shown.</p> : null}
    </div>
  );
}

export function ImportHistorySkeleton() {
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 md:px-6">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/** What Undo import did, in a sentence. */
function undoneText(undone: ImportUndone, noun: readonly [string, string]): string {
  const parts: string[] = [];
  if (undone.deleted) parts.push(`${counted(undone.deleted, noun)} went to Recently deleted`);
  if (undone.kept.length) parts.push(`${counted(undone.kept.length, noun)} stayed for conflict checks, since they're on a matter now`);
  if (undone.reverted) parts.push(`${counted(undone.reverted, ["value", "values"])} went back`);
  if (undone.unchanged) parts.push(`${counted(undone.unchanged, ["value", "values"])} changed since stayed as ${undone.unchanged === 1 ? "it was" : "they were"}`);
  return parts.length ? `Undid the import: ${parts.join("; ")}.` : "Undid the import. It hadn't made or changed anything that's still here.";
}

/** The rows not imported, as a CSV with the file's own columns: fix them and import the file again. */
function download(run: ImportRun, rows: ImportRunRow[]) {
  const lines = rows.filter((r) => r.cells).map((r) => run.headers.map((_, i) => r.cells![i] ?? ""));
  const blob = new Blob([`﻿${toCsv([run.headers, ...lines])}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${run.fileName.replace(/\.(csv|tsv|txt|xlsx)$/i, "")} - not imported.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportRunView({ run, rows, now, timeZone }: { run: ImportRun; rows: ImportRunRow[]; now: string; timeZone: string }) {
  const router = useRouter();
  const noun = IMPORT_NOUN[run.object];
  const [shown, setShown] = useState<"all" | ImportOutcomeKind>("all");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const today = new Date(now);
  const when = (iso: string) => yearDate(new Date(iso), today, timeZone);
  const notImported = rows.filter((r) => r.cells);
  const kinds = (["created", "updated", "skipped", "refused"] as const).filter((k) => rows.some((r) => r.outcome === k));
  const listed = shown === "all" ? rows : rows.filter((r) => r.outcome === shown);

  const undo = async () => {
    setBusy(true);
    const answer = await undoImport(run.id);
    setBusy(false);
    setConfirming(false);
    setSaid(answer.ok ? { tone: "ok", text: undoneText(answer.undone, noun) } : { tone: "danger", text: answer.message });
    if (answer.ok) router.refresh();
  };

  const made = run.counts.created;
  const keptRule =
    run.object === "client" ? "A client that has gained a matter or a party since stays, for conflict checks." : "Someone who has become a party on a matter since stays, for conflict checks.";

  return (
    <div className="flex flex-col gap-4 px-4 pt-4 pb-10 md:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="text-ink-2">
            Imported by {run.createdBy} on {when(run.createdAt)}, {counted(run.rowCount, run.hubspot ? ["record", "records"] : ["row", "rows"])}. {countsText(run)}.
          </p>
          {run.hubspot && run.onMatch === "update" ? null : (
            <p className="mt-0.5 text-muted">
              {run.hubspot
                ? `Any ${noun[0]} already in Spector was left as it was.`
                : run.onMatch === "update"
                  ? `A row matching a ${noun[0]} in Spector updated it.`
                  : `A row matching a ${noun[0]} in Spector was skipped.`}
            </p>
          )}
          {run.undoneAt ? (
            <p className="mt-0.5 text-muted">
              Undone by {run.undoneBy ?? "a former member"} on {when(run.undoneAt)}
              {run.undo ? `. ${undoneText(run.undo, noun).replace(/^Undid the import: /, "").replace(/^./, (c) => c.toUpperCase())}` : "."}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-2">
          {notImported.length ? (
            <Button onClick={() => download(run, notImported)}>
              <Download aria-hidden />
              {run.hubspot ? "Download those not imported" : "Download rows not imported"}
            </Button>
          ) : null}
          {run.undoneAt ? null : (
            <Dialog
              open={confirming}
              onOpenChange={(next) => !busy && setConfirming(next)}
              trigger={<Button variant="danger">Undo import</Button>}
              title={`Undo the import of ${run.fileName}?`}
              onEscapeKeyDown={(e) => busy && e.preventDefault()}
              onPointerDownOutside={(e) => busy && e.preventDefault()}
              footer={
                <>
                  <DialogClose asChild>
                    <Button disabled={busy}>Keep it</Button>
                  </DialogClose>
                  <Button variant="destructive" loading={busy} onClick={() => void undo()}>
                    Undo import
                  </Button>
                </>
              }
            >
              <div className="flex flex-col gap-2 text-sm text-ink-2">
                {made ? (
                  <p>
                    {made === 1
                      ? `The ${noun[0]} this import created goes to Recently deleted, where it can be restored for 90 days.`
                      : `The ${counted(made, noun)} this import created go to Recently deleted, where they can be restored for 90 days.`}{" "}
                    {keptRule}
                  </p>
                ) : null}
                {run.counts.updated ? <p>The values it updated go back, unless someone has changed them since.</p> : null}
                {!made && !run.counts.updated ? <p>It didn&apos;t create or update anything, so there&apos;s nothing to take back; it&apos;s only marked undone.</p> : null}
                <p>An import is undone once.</p>
              </div>
            </Dialog>
          )}
        </div>
      </div>

      {said ? (
        <div role={said.tone === "danger" ? "alert" : "status"}>
          <Callout tone={said.tone}>{said.text}</Callout>
        </div>
      ) : null}

      {kinds.length > 1 ? (
        <Segmented
          aria-label="Rows to show"
          size="sm"
          value={shown}
          onValueChange={setShown}
          options={[{ value: "all" as const, label: `All ${rows.length.toLocaleString("en-US")}` }, ...kinds.map((k) => ({ value: k, label: `${OUTCOME[k]} ${run.counts[k].toLocaleString("en-US")}` }))]}
          className="self-start"
        />
      ) : null}

      {rows.length < run.rowCount ? (
        <p className="text-sm text-muted">{run.hubspot ? "Records you can’t see aren’t shown." : "Rows about records you can’t see aren’t shown."}</p>
      ) : null}

      <ul aria-label="Rows" className="flex flex-col divide-y divide-line rounded-md border border-line">
        {listed.map((r) => (
          <li key={r.n} data-row className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm">
            {run.hubspot ? null : <span className="w-16 shrink-0 text-muted tabular-nums">Row {r.n}</span>}
            <span className={clsx("inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs font-medium", OUTCOME_TONE[r.outcome])}>{OUTCOME[r.outcome]}</span>
            <span className="min-w-0 flex-1 break-words text-ink-2">
              {r.outcome === "skipped" || r.outcome === "refused" ? reasonText(r.reason, r.column, run.hubspot && r.reason === "duplicate_in_file" ? "HubSpot has them twice" : r.detail) : null}
              {r.recordId && r.recordName ? (
                <>
                  {r.outcome === "skipped" || r.outcome === "refused" ? ": " : null}
                  <Link href={recordHref({ object: run.object, id: r.recordId })} className="text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
                    {r.recordName}
                  </Link>
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
