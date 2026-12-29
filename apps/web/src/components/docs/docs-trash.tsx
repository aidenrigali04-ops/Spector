"use client";

import { exactTime, yearDate } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { restoreDocument } from "@/app/(paper)/(app)/docs/actions";
import type { TrashDoc } from "@/server/docs/queries";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, EmptyState, Skeleton, TBody, TD, TH, THead, Table } from "../ui";
import { VIEW_ONLY_DOC } from "./file-calls";
import { filingLabel } from "./filing";

/*
 * Docs' trash: the documents removed in the last 30 days, with where each was filed, who removed it
 * and when, the day it goes for good, and Restore. A restored document leaves the list at once and
 * the keyboard moves to the next Restore. A removed document still opens, read-only, with Restore.
 */

/** "Docs / Trash" in the top bar. */
export function DocsTrashCrumbs() {
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link
          href="/docs"
          className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink"
        >
          <ProductLogo product="docs" size={16} />
          Docs
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        Trash
      </li>
    </TopBarCrumbs>
  );
}

export function DocsTrash({
  docs,
  limited,
  now,
  timeZone,
}: {
  docs: TrashDoc[];
  limited: boolean;
  now: string;
  timeZone: string;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const table = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restored, setRestored] = useState<ReadonlySet<string>>(new Set());
  // A fresh read of the trash is the truth: what was restored is gone from it.
  const [read, setRead] = useState(docs);
  if (docs !== read) {
    setRead(docs);
    setRestored(new Set());
  }
  const shown = docs.filter((d) => !restored.has(d.id));
  const today = new Date(now);

  if (!shown.length) {
    return (
      <EmptyState title="The trash is empty">
        Documents removed in the last 30 days show here, ready to restore.
      </EmptyState>
    );
  }

  const bring = async (doc: TrashDoc, button: HTMLButtonElement) => {
    if (busy) return;
    // The row is going: the keyboard moves to the next row's Restore, or the one before.
    const buttons = [
      ...(table.current?.querySelectorAll<HTMLButtonElement>("[data-restore]") ?? []),
    ];
    const at = buttons.indexOf(button);
    const next = buttons[at + 1] ?? buttons[at - 1] ?? null;
    setBusy(doc.id);
    let result: Awaited<ReturnType<typeof restoreDocument>>;
    try {
      result = await restoreDocument(doc.id);
    } catch {
      result = { error: "failed" };
    }
    setBusy(null);
    if ("error" in result) {
      notify(
        result.error === "expired"
          ? "This document was removed more than 30 days ago, so it can't be restored."
          : result.error === "missing"
            ? "This document isn't there any more."
            : result.error === "view_only"
              ? VIEW_ONLY_DOC
            : "Couldn't restore the document. Try again.",
        { tone: "danger" },
      );
      if (result.error !== "failed") router.refresh();
      return;
    }
    setRestored((all) => new Set(all).add(doc.id));
    notify("Document restored");
    requestAnimationFrame(() => (next?.isConnected ? next : table.current)?.focus());
    router.refresh();
  };

  const day = (iso: string) => {
    const at = new Date(iso);
    return (
      <time dateTime={iso} title={exactTime(at, timeZone)}>
        {yearDate(at, today, timeZone)}
      </time>
    );
  };

  return (
    <div
      ref={table}
      tabIndex={-1}
      className="@container/trash px-4 pt-4 pb-10 outline-none md:px-6"
    >
      <Table label="Trash" className="rounded-md border border-line">
        <THead>
          <tr>
            <TH>Name</TH>
            <TH className="hidden @[640px]/trash:table-cell">Filed under</TH>
            <TH className="hidden @[760px]/trash:table-cell">Removed by</TH>
            <TH className="hidden @[520px]/trash:table-cell">Removed</TH>
            <TH>Removed for good on</TH>
            <TH align="right">
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {shown.map((d) => (
            <tr key={d.id}>
              <TD data-col="title" className="py-2 font-medium">
                <span className="flex min-w-0 items-center gap-2.5">
                  <ProductLogo product="docs" size={18} className="shrink-0" />
                  <Link
                    href={`/docs/${d.id}`}
                    className="min-w-0 rounded-sm break-words text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
                  >
                    {d.title}
                  </Link>
                </span>
              </TD>
              <TD data-col="filed" className="hidden py-2 text-ink-2 @[640px]/trash:table-cell">
                <span
                  className="line-clamp-2 max-w-[260px] min-w-[160px]"
                  title={filingLabel(d.filing)}
                >
                  {filingLabel(d.filing)}
                </span>
              </TD>
              <TD
                data-col="removed-by"
                className="hidden whitespace-nowrap text-ink-2 @[760px]/trash:table-cell"
              >
                {d.removedByName ?? "Someone at your firm"}
              </TD>
              <TD
                data-col="removed"
                className="hidden whitespace-nowrap text-ink-2 tabular-nums @[520px]/trash:table-cell"
              >
                {day(d.removedAt)}
              </TD>
              <TD data-col="purge" className="whitespace-nowrap text-ink-2 tabular-nums">
                {day(d.purgeAt)}
              </TD>
              <TD align="right" className="py-1.5">
                <Button
                  size="sm"
                  data-restore
                  aria-label={`Restore ${d.title}`}
                  loading={busy === d.id}
                  disabled={busy !== null && busy !== d.id}
                  onClick={(e) => void bring(d, e.currentTarget)}
                >
                  Restore
                </Button>
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      {limited ? (
        <p className="mt-3 text-sm text-muted">
          Showing the {shown.length} most recently removed. Restore some to see the rest.
        </p>
      ) : null}
    </div>
  );
}

export function DocsTrashSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2 px-4 pt-4 md:px-6">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function DocsTrashLoadError() {
  const router = useRouter();
  return (
    <EmptyState
      title="The trash didn't load"
      action={<Button onClick={() => router.refresh()}>Try again</Button>}
    >
      Check your connection and try again.
    </EmptyState>
  );
}
