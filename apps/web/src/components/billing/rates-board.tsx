"use client";

import { formatMoney, parseMoney } from "@spector/core";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { deleteRate, setRate } from "@/app/(paper)/(app)/invoices/time/actions";
import { formatDay } from "@/lib/billing";
import { matterLabel, type RateRow, type TimeMatter } from "@/lib/billing-time";
import type { Timekeeper } from "@/server/billing/invoice";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Dialog, EmptyState, Field, IconButton, Input, Segmented, Sheet } from "../ui";
import { BillingNav } from "./billing-nav";
import { NativeSelect } from "./native-select";

/*
 * Rates (M5, Slice 2a): a card per timekeeper with their standard rate, then any client or matter rate, each with
 * the day it takes effect. A matter rate beats a client rate, which beats the standard one; the newest that has
 * started applies. Raising a rate from January is one new row, and entries already made keep theirs.
 */

const FRAME = "mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-4 py-6 md:px-6";
type Scope = RateRow["scope"];
const SCOPE_LABEL: Record<Scope, string> = { default: "Standard", client: "Client", matter: "Matter" };

export function RatesBoard({
  today,
  rates,
  timekeepers,
  clients,
  matters,
  seesBilling,
  administers,
}: {
  today: string;
  rates: RateRow[];
  timekeepers: Timekeeper[];
  clients: { id: string; name: string }[];
  matters: TimeMatter[];
  seesBilling: boolean;
  administers: boolean;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [sheet, setSheet] = useState<{ timekeeperId: string } | null>(null);
  const [removing, setRemoving] = useState<RateRow | null>(null);
  const [pending, startTransition] = useTransition();

  const people = useMemo(() => {
    const by = new Map<string, { id: string; name: string; rows: (RateRow & { status: "current" | "upcoming" | "earlier" })[] }>();
    for (const t of timekeepers) by.set(t.id, { id: t.id, name: t.name, rows: [] });
    // Rows come newest first within each scope; the first that has started is the one in force.
    const started = new Set<string>();
    for (const r of rates) {
      const p = by.get(r.timekeeperId) ?? { id: r.timekeeperId, name: r.timekeeperName, rows: [] };
      const key = `${r.timekeeperId}:${r.scope}:${r.scopeId ?? ""}`;
      const status = r.effectiveFrom > today ? "upcoming" : started.has(key) ? "earlier" : "current";
      if (status === "current") started.add(key);
      p.rows.push({ ...r, status });
      by.set(r.timekeeperId, p);
    }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rates, timekeepers, today]);

  const remove = () =>
    startTransition(async () => {
      const r = await deleteRate(removing!.id);
      setRemoving(null);
      if (!r.ok) return notify(r.message);
      notify("Rate deleted");
      router.refresh();
    });

  return (
    <div className={FRAME}>
      <BillingNav current="rates" seesBilling={seesBilling} />
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Hourly rates</h2>
          <p className="text-sm text-muted">A matter rate comes first, then a client rate, then the standard rate. Entries keep the rate they were recorded at.</p>
        </div>
        {administers ? (
          <Button variant="primary" className="ml-auto" onClick={() => setSheet({ timekeeperId: timekeepers[0]?.id ?? "" })}>
            <Plus aria-hidden />
            Set a rate
          </Button>
        ) : null}
      </div>

      {people.length === 0 ? (
        <EmptyState title="No rates yet">{administers ? "Set each timekeeper's standard hourly rate so their time is priced as it's recorded." : "An admin sets the firm's hourly rates."}</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {people.map((p) => (
            <section key={p.id} aria-label={p.name} className="rounded-lg border border-line bg-card">
              <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                <h3 className="text-sm font-semibold text-ink">{p.name}</h3>
                {administers ? (
                  <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setSheet({ timekeeperId: p.id })}>
                    <Plus aria-hidden />
                    Rate
                  </Button>
                ) : null}
              </header>
              {p.rows.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted">No rate: their time is recorded at $0 until one is set.</p>
              ) : (
                <ul>
                  {p.rows.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 border-b border-line px-4 py-2 text-sm last:border-0">
                      <div className="min-w-0 flex-1">
                        <p className={r.status === "earlier" ? "text-muted" : "text-ink"}>
                          <span className="font-medium">{SCOPE_LABEL[r.scope]}</span>
                          {r.scopeName ? <span className="text-ink-2"> · {r.scopeName}</span> : null}
                        </p>
                        <p className="text-xs text-muted">From {formatDay(r.effectiveFrom)}</p>
                      </div>
                      {r.status === "current" ? <Badge tone="ok">In force</Badge> : r.status === "upcoming" ? <Badge tone="blue">Upcoming</Badge> : <Badge tone="neutral">Earlier</Badge>}
                      <span className={r.status === "earlier" ? "w-24 text-right text-muted tabular-nums" : "w-24 text-right font-medium text-ink tabular-nums"}>{formatMoney(r.rateCents)}/h</span>
                      {administers ? (
                        <IconButton label={`Delete the ${SCOPE_LABEL[r.scope].toLowerCase()} rate from ${formatDay(r.effectiveFrom)}`} onClick={() => setRemoving(r)} disabled={pending}>
                          <Trash2 />
                        </IconButton>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
      {sheet ? <RateSheet key={sheet.timekeeperId} timekeeperId={sheet.timekeeperId} timekeepers={timekeepers} clients={clients} matters={matters} today={today} onClose={() => setSheet(null)} /> : null}
      <Dialog
        open={removing !== null}
        onOpenChange={(o) => (o ? null : setRemoving(null))}
        title="Delete this rate?"
        description="Entries already recorded keep their rate. New time falls back to the next rate that applies."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={remove} disabled={pending}>
              Delete rate
            </Button>
          </>
        }
      />
    </div>
  );
}

function RateSheet({
  timekeeperId,
  timekeepers,
  clients,
  matters,
  today,
  onClose,
}: {
  timekeeperId: string;
  timekeepers: Timekeeper[];
  clients: { id: string; name: string }[];
  matters: TimeMatter[];
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [keeper, setKeeper] = useState(timekeeperId);
  const [scope, setScope] = useState<Scope>("default");
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [matterId, setMatterId] = useState(matters[0]?.id ?? "");
  const [rate, setRateText] = useState("");
  const [from, setFrom] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const cents = parseMoney(rate);

  const save = () => {
    setError(null);
    if (!keeper) return setError("Choose a timekeeper.");
    if (cents === null || cents < 0) return setError("Enter the rate like 450 or 450.00.");
    startTransition(async () => {
      const r = await setRate({ timekeeperId: keeper, clientId: scope === "client" ? clientId : null, matterId: scope === "matter" ? matterId : null, rateCents: cents, from });
      if (!r.ok) return setError(r.message);
      notify(`Rate set: ${formatMoney(cents)}/h from ${formatDay(from)}`);
      onClose();
      router.refresh();
    });
  };

  return (
    <Sheet
      open
      onOpenChange={(o) => (o ? null : onClose())}
      title="Set a rate"
      description="Setting a rate for a day that already has one replaces it."
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={pending} aria-busy={pending}>
            Set rate
          </Button>
        </div>
      }
    >
      <fieldset disabled={pending} className="flex flex-col gap-4">
        <Field label="Timekeeper">
          {({ id }) => (
            <NativeSelect id={id} value={keeper} onChange={(e) => setKeeper(e.target.value)}>
              {timekeepers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Applies to</span>
          <Segmented
            aria-label="Applies to"
            value={scope}
            onValueChange={setScope}
            options={[
              { value: "default" as const, label: "All their work" },
              ...(clients.length > 0 ? [{ value: "client" as const, label: "A client" }] : []),
              ...(matters.length > 0 ? [{ value: "matter" as const, label: "A matter" }] : []),
            ]}
            fill
            size="sm"
          />
        </div>
        {scope === "client" ? (
          <Field label="Client">
            {({ id }) => (
              <NativeSelect id={id} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
        {scope === "matter" ? (
          <Field label="Matter">
            {({ id }) => (
              <NativeSelect id={id} value={matterId} onChange={(e) => setMatterId(e.target.value)}>
                {matters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {matterLabel(m)} ({m.clientName})
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Rate per hour">{({ id }) => <Input id={id} value={rate} onChange={(e) => setRateText(e.target.value)} inputMode="decimal" leading="$" className="text-right tabular-nums" autoFocus />}</Field>
          <Field label="From">{({ id }) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />}</Field>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </fieldset>
    </Sheet>
  );
}
