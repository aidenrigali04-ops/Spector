"use client";

import { yearDate } from "@specter/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { DeletedRecord } from "@/server/crm/deleted";
import { ProductLogo } from "../brand/logos";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, EmptyState, Skeleton, TBody, TD, TH, THead, Table } from "../ui";
import { EmptyCell } from "./cells";
import { useClientListHref } from "./list-memory";
import { useRestore } from "./record-actions";

/*
 * Recently deleted's list: name, type, who deleted it and when, when it's removed for good, and
 * Restore. A restored row leaves the list at once, and the keyboard moves to the next row's Restore.
 * On a phone the rows stack, so Restore is never scrolled out of reach.
 */

const TYPE = { client: "Client", person: "Person" } as const;

/** "Clients / Recently deleted" in the top bar: back to the list as it was left. */
export function DeletedCrumbs() {
  const listHref = useClientListHref();
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href={listHref} className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
          <ProductLogo product="clients" size={16} />
          Clients
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        Recently deleted
      </li>
    </TopBarCrumbs>
  );
}

export function RecentlyDeleted({ records, limited, now, timeZone }: { records: DeletedRecord[]; limited: boolean; now: string; timeZone: string }) {
  const router = useRouter();
  const restore = useRestore();
  const table = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restored, setRestored] = useState<ReadonlySet<string>>(new Set());
  // A fresh read of the list is the truth: what was restored is gone from it.
  const [read, setRead] = useState(records);
  if (records !== read) {
    setRead(records);
    setRestored(new Set());
  }
  const shown = records.filter((r) => !restored.has(r.id));
  const today = new Date(now);

  if (!shown.length) {
    return <EmptyState title="Nothing to restore">Nothing deleted in the last 90 days.</EmptyState>;
  }

  const bring = async (record: DeletedRecord, button: HTMLButtonElement) => {
    if (busy) return;
    // The row is going: the keyboard moves to the next row's Restore, or the one before. Only the
    // layout on screen counts (the table, or the phone's list).
    const buttons = [...(table.current?.querySelectorAll<HTMLButtonElement>("[data-restore]") ?? [])].filter((b) => b.offsetParent !== null);
    const at = buttons.indexOf(button);
    const next = buttons[at + 1] ?? buttons[at - 1] ?? null;
    setBusy(record.id);
    const back = await restore({ object: record.object, id: record.id }, record.name);
    setBusy(null);
    if (!back) return;
    setRestored((all) => new Set(all).add(record.id));
    requestAnimationFrame(() => (next?.isConnected ? next : table.current)?.focus());
    router.refresh();
  };

  const when = (iso: string) => yearDate(new Date(iso), today, timeZone);
  const restoreButton = (r: DeletedRecord) => (
    <Button
      size="sm"
      data-restore
      aria-label={`Restore ${r.name}`}
      loading={busy === r.id}
      disabled={busy !== null && busy !== r.id}
      onClick={(e) => void bring(r, e.currentTarget)}
    >
      Restore
    </Button>
  );
  const name = (r: DeletedRecord) =>
    // People's records come with the People index; until then, a person's name is plain.
    r.object === "client" ? (
      <Link href={`/clients/${r.id}`} className="rounded-sm text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
        {r.name}
      </Link>
    ) : (
      r.name
    );

  return (
    <div ref={table} tabIndex={-1} className="px-4 pt-4 pb-10 outline-none md:px-6">
      <ul aria-label="Recently deleted" className="flex flex-col divide-y divide-line rounded-md border border-line sm:hidden">
        {shown.map((r) => (
          <li key={`${r.object}:${r.id}`} className="flex items-start gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium break-words">{name(r)}</p>
              <p className="mt-0.5 text-xs text-muted">
                {TYPE[r.object]}, deleted {when(r.deletedAt)}
                {r.deletedByName ? ` by ${r.deletedByName}` : ""}. Removed for good on {when(r.purgeAfter)}.
              </p>
            </div>
            {restoreButton(r)}
          </li>
        ))}
      </ul>
      <Table label="Recently deleted" className="hidden rounded-md border border-line sm:block">
        <THead>
          <tr>
            <TH>Name</TH>
            <TH>Type</TH>
            <TH>Deleted by</TH>
            <TH>Deleted</TH>
            <TH>Removed for good on</TH>
            <TH align="right">
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {shown.map((r) => (
            <tr key={`${r.object}:${r.id}`}>
              <TD className="font-medium">{name(r)}</TD>
              <TD className="text-ink-2">{TYPE[r.object]}</TD>
              <TD className="whitespace-nowrap text-ink-2">{r.deletedByName ?? <EmptyCell />}</TD>
              <TD className="whitespace-nowrap text-ink-2 tabular-nums">{when(r.deletedAt)}</TD>
              <TD className="whitespace-nowrap text-ink-2 tabular-nums">{when(r.purgeAfter)}</TD>
              <TD align="right" className="py-1.5">
                {restoreButton(r)}
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      {limited ? <p className="mt-3 text-sm text-muted">Showing the {shown.length} most recently deleted. Restore some to see the rest.</p> : null}
    </div>
  );
}

export function RecentlyDeletedSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2 px-4 pt-4 md:px-6">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function RecentlyDeletedLoadError() {
  const router = useRouter();
  return (
    <EmptyState title="Recently deleted didn't load" action={<Button onClick={() => router.refresh()}>Try again</Button>}>
      Check your connection and try again.
    </EmptyState>
  );
}
