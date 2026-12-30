"use client";

import { daysBetween, exactTime, shortDate, yearDate, type DateSource } from "@spector/core";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { applyScheduleChange, prepareScheduleChange, rejectScheduleChange } from "@/app/(paper)/(app)/calendar/orders/actions";
import { useShell } from "@/components/shell/shell-context";
import { Badge, Button, Callout, EmptyState, Field, IconButton, Input, Segmented, Skeleton, TBody, TD, TH, THead, Table, Textarea, buttonClass } from "@/components/ui";
import type { MatterDocument } from "@/server/calendar/order-dates";
import type { MatterOrders, OrderRow, ScheduleChange } from "@/server/calendar/orders";
import { CalendarCrumbs } from "./calendar-trash";
import { KIND } from "./kinds";
import { DatesFromDocument, DateSentence, type PickedDate } from "./order-dates";

/*
 * Amended scheduling orders (M2, Slice 7b). An order moves several dates on a matter at once: someone lists what
 * moves and what it adds, and the group waits, every row showing old → new, until someone who may change every
 * event in it approves it (all of it lands together) or it's rejected. A row whose event changed meanwhile is
 * flagged, and the group can't be approved until it's prepared again.
 */

export const OrdersCrumbs = () => <CalendarCrumbs here="Amended orders" />;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "+14 days", "−3 days": how far a row moves. */
function shift(from: string, to: string): string {
  const d = daysBetween(from, to);
  return `${d > 0 ? "+" : "−"}${plural(Math.abs(d), "day")}`;
}

function When({ at, now, timeZone }: { at: string; now: Date; timeZone: string }) {
  const d = new Date(at);
  return (
    <time dateTime={at} title={exactTime(d, timeZone)}>
      {yearDate(d, now, timeZone)}
    </time>
  );
}

// ───────────────────────────── the list ─────────────────────────────

/** A matter's orders: those waiting for approval first, then the history. */
export function AmendedOrders({ data, now, timeZone }: { data: MatterOrders; now: string; timeZone: string }) {
  const pending = data.changes.filter((c) => c.state === "pending");
  const history = data.changes.filter((c) => c.state !== "pending");
  const today = new Date(now);
  return (
    <div className="flex max-w-4xl flex-col gap-8 px-4 pt-4 pb-10 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{data.matter.name}</h2>
        <Link href={`/calendar/orders/new?matter=${data.matter.id}`} className={buttonClass("primary", "sm")}>
          <Plus aria-hidden className="size-4" />
          Prepare changes from an order
        </Link>
      </div>
      <section aria-labelledby="orders-pending" className="flex flex-col gap-3">
        <h3 id="orders-pending" className="text-sm font-semibold text-ink-2">
          Waiting for approval
        </h3>
        {pending.length ? (
          pending.map((c) => <PendingOrder key={c.id} matterId={data.matter.id} change={c} now={today} timeZone={timeZone} />)
        ) : (
          <p className="text-sm text-muted">No order is waiting. When a court amends the schedule, prepare its changes here and another attorney approves them.</p>
        )}
      </section>
      {history.length ? (
        <section aria-labelledby="orders-history" className="flex flex-col gap-3">
          <h3 id="orders-history" className="text-sm font-semibold text-ink-2">
            History
          </h3>
          {history.map((c) => (
            <DecidedOrder key={c.id} matterId={data.matter.id} change={c} now={today} timeZone={timeZone} />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function OrderHeading({ change, id, now, timeZone }: { change: ScheduleChange; id: string; now: Date; timeZone: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h4 id={id} className="font-semibold text-ink">
        {change.orderTitle}
      </h4>
      <p className="text-sm text-muted">
        Order of {shortDate(change.orderDate)} · {change.kind === "supersedes" ? "Supersedes" : "Adds to"} {change.amends ?? "the earlier schedule"} · Prepared by{" "}
        {change.preparedBy?.name ?? "a former member"}, <When at={change.preparedAt} now={now} timeZone={timeZone} />
      </p>
    </div>
  );
}

function RowsTable({ matterId, change, pending }: { matterId: string; change: ScheduleChange; pending: boolean }) {
  return (
    <Table label={`Changes in ${change.orderTitle}`} className="border-y border-line">
      <THead>
        <tr>
          <TH>Event</TH>
          <TH>Was</TH>
          <TH>Becomes</TH>
          {pending ? (
            <TH>
              <span className="sr-only">Notes</span>
            </TH>
          ) : null}
        </tr>
      </THead>
      <TBody>
        {change.rows.map((r, i) => (
          <OrderRowLine key={`${r.eventId ?? "new"}-${i}`} matterId={matterId} row={r} pending={pending} />
        ))}
      </TBody>
    </Table>
  );
}

function OrderRowLine({ matterId, row: r, pending }: { matterId: string; row: OrderRow; pending: boolean }) {
  const Icon = KIND.deadline.icon;
  const title = !pending && r.eventId ? (
    <Link href={`/calendar/event/${r.eventId}`} className="text-ink underline-offset-2 hover:underline">
      {r.title}
    </Link>
  ) : (
    <span className="text-ink">{r.title}</span>
  );
  return (
    <tr data-changed={r.changed || undefined}>
      <TD className="py-2 font-medium">
        <span className="flex min-w-0 items-center gap-2.5">
          {r.adds ? <Icon aria-hidden className="size-4 shrink-0 text-icon" /> : null}
          <span className="min-w-0 break-words">{title}</span>
        </span>
        {r.source ? <DateSentence matterId={matterId} source={r.source} name={r.source.name} /> : null}
      </TD>
      <TD className="whitespace-nowrap text-ink-2 tabular-nums">{r.oldDate ? shortDate(r.oldDate) : <Badge tone="blue">New deadline</Badge>}</TD>
      <TD className="whitespace-nowrap tabular-nums">
        <span className="text-ink">{shortDate(r.newDate)}</span>
        {r.oldDate ? <span className="ml-1.5 text-xs text-muted">{shift(r.oldDate, r.newDate)}</span> : null}
      </TD>
      {pending ? (
        <TD className="whitespace-nowrap">
          {r.changed ? <Badge tone="warn">Changed since it was prepared</Badge> : !r.mayChange ? <Badge tone="outline">You can&apos;t change this</Badge> : null}
        </TD>
      ) : null}
    </tr>
  );
}

function PendingOrder({ matterId, change, now, timeZone }: { matterId: string; change: ScheduleChange; now: Date; timeZone: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const id = useId();
  const [busy, setBusy] = useState<"apply" | "reject" | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const changed = change.rows.filter((r) => r.changed).map((r) => r.title);
  const n = change.rows.length;

  const approve = async () => {
    setBusy("apply");
    setError(null);
    const result = await applyScheduleChange(change.id).catch(() => ({ ok: false as const, message: "Couldn't approve the order. Try again." }));
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      router.refresh();
      return;
    }
    notify(`Order approved: ${plural(n, "change")} on the calendar`);
    router.refresh();
  };

  const reject = async () => {
    setBusy("reject");
    setError(null);
    const note = reason.trim();
    const result = await rejectScheduleChange(change.id, note || undefined).catch(() => ({ ok: false as const, message: "Couldn't reject the order. Try again." }));
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    notify("Order rejected: nothing on the calendar moved");
    router.refresh();
  };

  return (
    <article aria-labelledby={id} data-state="pending" className="overflow-hidden rounded-md border border-line bg-paper">
      <header className="px-4 py-3">
        <OrderHeading change={change} id={id} now={now} timeZone={timeZone} />
      </header>
      <RowsTable matterId={matterId} change={change} pending />
      <footer className="flex flex-col gap-3 px-4 py-3">
        {changed.length ? (
          <Callout tone="warn" title="Changed since it was prepared">
            {changed.join(", ")} changed on the calendar after this order was prepared. Reject it and prepare it again from the calendar as it is now.
          </Callout>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {rejecting ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void reject();
            }}
          >
            <Field label="Why it's rejected" optional hint="Whoever prepared it sees this in the history.">
              {({ id: fieldId, describedBy }) => (
                <Textarea id={fieldId} aria-describedby={describedBy} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
              )}
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" size="sm" loading={busy === "reject"}>
                Reject order
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setRejecting(false)} disabled={busy !== null}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {change.mayApply ? (
              <Button variant="primary" size="sm" loading={busy === "apply"} disabled={busy !== null || changed.length > 0} onClick={() => void approve()}>
                Approve {plural(n, "change")}
              </Button>
            ) : (
              <p className="text-sm text-muted">Someone who may change every event in it approves it.</p>
            )}
            {change.mayReject ? (
              <Button size="sm" disabled={busy !== null} onClick={() => setRejecting(true)}>
                Reject
              </Button>
            ) : null}
          </div>
        )}
      </footer>
    </article>
  );
}

function DecidedOrder({ matterId, change, now, timeZone }: { matterId: string; change: ScheduleChange; now: Date; timeZone: string }) {
  const id = useId();
  const applied = change.state === "applied";
  return (
    <article aria-labelledby={id} data-state={change.state} className="overflow-hidden rounded-md border border-line">
      <header className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
        <OrderHeading change={change} id={id} now={now} timeZone={timeZone} />
        <Badge tone={applied ? "ok" : "neutral"}>{applied ? "Approved" : "Rejected"}</Badge>
      </header>
      <p className="px-4 pb-3 text-sm text-ink-2">
        {applied ? "Approved" : "Rejected"} by {change.decidedBy?.name ?? "a former member"}
        {change.decidedAt ? (
          <>
            , <When at={change.decidedAt} now={now} timeZone={timeZone} />
          </>
        ) : null}
        {change.decidedNote ? `: ${change.decidedNote}` : "."}
      </p>
      <details className="border-t border-line">
        <summary className="cursor-pointer px-4 py-2 text-sm text-ink-2 hover:text-ink">{plural(change.rows.length, "change")}</summary>
        <RowsTable matterId={matterId} change={change} pending={false} />
      </details>
    </article>
  );
}

// ───────────────────────────── preparing ─────────────────────────────

/** Where a date in the form was read. */
interface From {
  source: DateSource;
  name: string;
}
interface Added {
  key: number;
  title: string;
  date: string;
  from?: From;
}

/** The form: the order, then a new date beside each event that moves, and any deadlines it adds. `documents`: the matter's, when their dates can be read into it. */
export function PrepareOrder({ data, today, documents = null }: { data: MatterOrders; today: string; documents?: readonly MatterDocument[] | null }) {
  const router = useRouter();
  const { notify } = useShell();
  const [title, setTitle] = useState("");
  const [orderDate, setOrderDate] = useState(today);
  const [amends, setAmends] = useState("");
  const [kind, setKind] = useState<"supersedes" | "adds">("supersedes");
  const [dates, setDates] = useState<Record<string, string>>({});
  const [froms, setFroms] = useState<Record<string, From>>({});
  const [added, setAdded] = useState<Added[]>([]);
  const [next, setNext] = useState(1);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const moves = data.movable.filter((m) => dates[m.id] && dates[m.id] !== m.day);
  const adds = added.filter((a) => a.title.trim() || a.date);
  const n = moves.length + adds.length;
  const titleError = tried && !title.trim() ? "Name the order." : undefined;
  const dateError = tried && !orderDate ? "Give the order's date." : undefined;
  const addError = (a: Added) => (tried && (a.title.trim() || a.date) ? (!a.title.trim() ? "Name the deadline." : !a.date ? "Give its date." : undefined) : undefined);

  const fill = (picked: PickedDate[], document: MatterDocument) => {
    const from = (p: PickedDate): From => ({ source: p.source, name: document.name });
    const moved = picked.filter((p) => p.event !== null);
    setDates((all) => ({ ...all, ...Object.fromEntries(moved.map((p) => [p.event!, p.date])) }));
    setFroms((all) => ({ ...all, ...Object.fromEntries(moved.map((p) => [p.event!, from(p)])) }));
    const fresh = picked.filter((p) => p.event === null && !added.some((a) => a.date === p.date && a.from?.source.file === p.source.file && a.from.source.sentence === p.source.sentence));
    setAdded((all) => [...all.filter((a) => a.title.trim() || a.date), ...fresh.map((p, i) => ({ key: next + i, title: p.title, date: p.date, from: from(p) }))]);
    setNext((k) => k + fresh.length);
    if (!title.trim()) setTitle(document.name.replace(/\.[a-z0-9]{1,5}$/i, "").slice(0, 300));
  };
  /** The sentence goes with the date it gave: with another typed, whoever approves sees both. Cleared, it goes too. */
  const moveTo = (id: string, date: string) => {
    setDates((all) => ({ ...all, [id]: date }));
    if (!date) setFroms((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
  };

  const submit = async () => {
    setTried(true);
    setError(null);
    if (!title.trim() || !orderDate || adds.some((a) => !a.title.trim() || !a.date)) return;
    if (!n) {
      setError("Nothing changes yet: give at least one new date or add a deadline.");
      return;
    }
    setBusy(true);
    const result = await prepareScheduleChange({
      matterId: data.matter.id,
      title: title.trim(),
      orderDate,
      amends: amends.trim() || null,
      kind,
      changes: [
        ...moves.map((m) => ({ event: m.id, date: dates[m.id]!, ...(froms[m.id] ? { source: froms[m.id]!.source } : {}) })),
        ...adds.map((a) => ({ title: a.title.trim(), date: a.date, ...(a.from ? { source: a.from.source } : {}) })),
      ],
    }).catch(() => ({ ok: false as const, message: "Couldn't prepare the order. Try again." }));
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    notify(`Order prepared: ${plural(n, "change")} waiting for approval`);
    router.push(`/calendar/orders?matter=${data.matter.id}`);
  };

  return (
    <form
      noValidate
      className="flex max-w-4xl flex-col gap-8 px-4 pt-4 pb-10 md:px-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <section aria-labelledby="order-about" className="flex flex-col gap-4">
        <h2 id="order-about" className="text-lg font-semibold text-ink">
          {data.matter.name}
        </h2>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field label="Order" error={titleError} hint="As the court titled it.">
            {({ id, describedBy, invalid }) => (
              <Input id={id} aria-describedby={describedBy} invalid={invalid} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Amended scheduling order" />
            )}
          </Field>
          <Field label="Order date" error={dateError}>
            {({ id, describedBy, invalid }) => <Input id={id} type="date" aria-describedby={describedBy} invalid={invalid} value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Amends" optional>
            {({ id, describedBy }) => (
              <Input id={id} aria-describedby={describedBy} maxLength={300} value={amends} onChange={(e) => setAmends(e.target.value)} placeholder="Scheduling order of Mar 2" />
            )}
          </Field>
          <Segmented
            aria-label="How it relates to the earlier order"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: "supersedes", label: "Supersedes it" },
              { value: "adds", label: "Adds to it" },
            ]}
          />
        </div>
      </section>

      {documents ? <DatesFromDocument matterId={data.matter.id} documents={documents} movable={data.movable} today={today} onFill={fill} /> : null}

      <section aria-labelledby="order-moves" className="flex flex-col gap-2">
        <h3 id="order-moves" className="text-sm font-semibold text-ink-2">
          What moves
        </h3>
        {data.movable.length ? (
          <>
            <p className="text-sm text-muted">Give a new date beside each event or deadline the order moves. Leave the rest blank: they stay where they are.</p>
            <Table label="Events on the matter" className="rounded-md border border-line">
              <THead>
                <tr>
                  <TH>Event</TH>
                  <TH>Now</TH>
                  <TH>New date</TH>
                </tr>
              </THead>
              <TBody>
                {data.movable.map((m) => {
                  const Icon = KIND[m.kind].icon;
                  const to = dates[m.id] ?? "";
                  return (
                    <tr key={m.id} data-moves={(to && to !== m.day) || undefined}>
                      <TD className="py-2 font-medium">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon aria-hidden className="size-4 shrink-0 text-icon" />
                          <span className="min-w-0 break-words text-ink">{m.title}</span>
                        </span>
                        {!m.mayChange ? <span className="mt-0.5 block pl-6.5 text-xs font-normal text-muted">Someone who may change it approves this one.</span> : null}
                        {to && froms[m.id] ? <DateSentence matterId={data.matter.id} source={froms[m.id]!.source} name={froms[m.id]!.name} /> : null}
                      </TD>
                      <TD className="whitespace-nowrap text-ink-2 tabular-nums">{shortDate(m.day)}</TD>
                      <TD className="py-1.5 whitespace-nowrap">
                        <span className="flex items-center gap-2">
                          <Input
                            type="date"
                            inputSize="sm"
                            aria-label={`New date for ${m.title}`}
                            value={to}
                            onChange={(e) => moveTo(m.id, e.target.value)}
                            className="w-40"
                          />
                          {to && to !== m.day ? <span className="text-xs text-muted tabular-nums">{shift(m.day, to)}</span> : null}
                        </span>
                      </TD>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
          </>
        ) : (
          <p className="text-sm text-muted">Nothing on this matter&apos;s calendar from the last 30 days on. Add the deadlines the order sets below.</p>
        )}
      </section>

      <section aria-labelledby="order-adds" className="flex flex-col gap-2">
        <h3 id="order-adds" className="text-sm font-semibold text-ink-2">
          New deadlines
        </h3>
        {added.map((a, i) => (
          <div key={a.key} className="grid items-start gap-2 sm:grid-cols-[1fr_12rem_auto]">
            <Field label={`Deadline ${i + 1}`} error={addError(a) === "Name the deadline." ? addError(a) : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  maxLength={300}
                  value={a.title}
                  onChange={(e) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, title: e.target.value } : x)))}
                  placeholder="Expert disclosures due"
                />
              )}
            </Field>
            <Field label="Due" error={addError(a) === "Give its date." ? addError(a) : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  type="date"
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={a.date}
                  onChange={(e) => setAdded((all) => all.map((x) => (x.key === a.key ? { ...x, date: e.target.value } : x)))}
                />
              )}
            </Field>
            <IconButton label={`Remove deadline ${i + 1}`} className="sm:mt-6.5" onClick={() => setAdded((all) => all.filter((x) => x.key !== a.key))}>
              <Trash2 />
            </IconButton>
            {a.from ? (
              <div className="sm:col-span-3">
                <DateSentence matterId={data.matter.id} source={a.from.source} name={a.from.name} />
              </div>
            ) : null}
          </div>
        ))}
        <div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setAdded((all) => [...all, { key: next, title: "", date: "" }]);
              setNext((k) => k + 1);
            }}
          >
            <Plus aria-hidden className="size-4" />
            Add a deadline
          </Button>
        </div>
      </section>

      <div className="flex flex-col gap-3 border-t border-line pt-4">
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <p className="text-sm text-muted">Nothing moves yet: the changes wait together until someone who may change every event approves them.</p>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" loading={busy}>
            {n ? `Prepare ${plural(n, "change")}` : "Prepare changes"}
          </Button>
          <Link href={`/calendar/orders?matter=${data.matter.id}`} className={buttonClass("ghost")}>
            Cancel
          </Link>
        </div>
      </div>
    </form>
  );
}

// ───────────────────────────── loading ─────────────────────────────

export function OrdersSkeleton() {
  return (
    <div aria-hidden className="flex max-w-4xl flex-col gap-3 px-4 pt-4 md:px-6">
      <Skeleton className="h-7 w-64" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full" />
      ))}
    </div>
  );
}

export function OrdersLoadError() {
  const router = useRouter();
  return (
    <EmptyState title="The orders didn't load" action={<Button onClick={() => router.refresh()}>Try again</Button>}>
      Check your connection and try again.
    </EmptyState>
  );
}

export function OrdersNoMatter() {
  return (
    <EmptyState title="That matter can't be found" action={<Link href="/calendar" className={buttonClass()}>Back to the calendar</Link>}>
      It may have been deleted, or it&apos;s walled off from you.
    </EmptyState>
  );
}
