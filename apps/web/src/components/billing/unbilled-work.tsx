"use client";

import { formatHours, formatMoney } from "@spector/core";
import { Clock } from "lucide-react";
import { useState, useTransition } from "react";
import { readUnbilledWork } from "@/app/(paper)/(app)/invoices/time/actions";
import { formatDay } from "@/lib/billing";
import type { WorkItem } from "@/lib/billing-time";
import { Button, Callout, Sheet } from "../ui";

/*
 * "Add unbilled work" on a draft (M5, Slice 2a): the matter's recorded time and expenses that aren't on an invoice,
 * all ticked, added as lines that remember the work. Saving the draft marks the work as on it, so it can't be billed
 * twice; removing the line frees it again.
 */

interface Linked {
  timeEntryId: string | null;
  expenseId: string | null;
}

const idsOf = (lines: Linked[]) => new Set(lines.flatMap((l) => [l.timeEntryId, l.expenseId]).filter((x): x is string => x !== null));

export function UnbilledWork({ matterId, initial, linked, room, onAdd }: { matterId: string; initial: WorkItem[]; linked: Linked[]; room: number; onAdd: (items: WorkItem[]) => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<WorkItem[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const onDraft = idsOf(linked);
  const count = initial.filter((w) => !onDraft.has(w.id)).length;

  const show = () => {
    setOpen(true);
    setError(null);
    setItems(null);
    startTransition(async () => {
      const r = await readUnbilledWork(matterId);
      if (!r.ok) return setError(r.message);
      const fresh = r.items.filter((w) => !onDraft.has(w.id)).map((w) => ({ ...w, rateCents: Number(w.rateCents), amountCents: Number(w.amountCents) }));
      setItems(fresh);
      setPicked(new Set(fresh.slice(0, room).map((w) => w.id)));
    });
  };

  const chosen = (items ?? []).filter((w) => picked.has(w.id));
  const total = chosen.reduce((s, w) => s + w.amountCents, 0);
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const groups = [
    { title: "Time", list: (items ?? []).filter((w) => w.kind === "time") },
    { title: "Expenses", list: (items ?? []).filter((w) => w.kind === "expense") },
  ].filter((g) => g.list.length > 0);

  return (
    <>
      <Button size="sm" variant="ghost" onClick={show} disabled={room <= 0}>
        <Clock aria-hidden />
        Add unbilled work{count > 0 ? ` (${count})` : ""}
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Add unbilled work"
        description="Recorded time and expenses on this matter that aren't on an invoice."
        footer={
          <div className="flex w-full items-center gap-2">
            <span className="text-sm text-muted tabular-nums">{chosen.length > 0 ? `${chosen.length} selected · ${formatMoney(total)}` : null}</span>
            <span className="flex-1" />
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={chosen.length === 0 || chosen.length > room}
              onClick={() => {
                onAdd(chosen);
                setOpen(false);
              }}
            >
              Add {chosen.length === 1 ? "1 item" : `${chosen.length} items`}
            </Button>
          </div>
        }
      >
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : items === null || pending ? (
          <p className="text-sm text-muted">Reading the matter&apos;s work…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted">Everything recorded on this matter is already on an invoice. New time and expenses show up here.</p>
        ) : (
          <div className="flex flex-col gap-5">
            {chosen.length > room ? <Callout tone="warn" title="Too many lines">An invoice holds up to {room + linked.length} lines. Untick some work.</Callout> : null}
            {groups.map((g) => {
              const all = g.list.every((w) => picked.has(w.id));
              return (
                <fieldset key={g.title} className="flex min-w-0 flex-col gap-1">
                  <legend className="mb-1 flex w-full items-center text-sm font-semibold text-ink">
                    {g.title}
                    <button
                      type="button"
                      className="ml-auto text-xs font-normal text-cta-ink hover:underline"
                      onClick={() =>
                        setPicked((p) => {
                          const n = new Set(p);
                          for (const w of g.list) {
                            if (all) n.delete(w.id);
                            else n.add(w.id);
                          }
                          return n;
                        })
                      }
                    >
                      {all ? "Clear" : "Select all"}
                    </button>
                  </legend>
                  {g.list.map((w) => (
                    <label key={w.id} className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-surface">
                      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-cta)]" checked={picked.has(w.id)} onChange={() => toggle(w.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ink">{w.description || "(no narrative)"}</span>
                        <span className="block text-xs text-muted">
                          {formatDay(w.day)} · {w.personName}
                          {w.kind === "time" && w.minutes ? ` · ${formatHours(w.minutes)} h` : ""}
                          {w.billable === "no_charge" ? " · No charge" : ""}
                        </span>
                      </span>
                      <span className="text-ink tabular-nums">{formatMoney(w.amountCents)}</span>
                    </label>
                  ))}
                </fieldset>
              );
            })}
          </div>
        )}
      </Sheet>
    </>
  );
}
