"use client";

import {
  BILLABLE_KINDS,
  BILLABLE_LABELS,
  WORK_STATE_LABELS,
  formatHours,
  formatMoney,
  parseDuration,
  parseMoney,
  parseQuickEntry,
  weekLabel,
  type BillableKind,
} from "@spector/core";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Clock, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { deleteTimeEntry, saveTimeEntry, timerAction } from "@/app/(paper)/(app)/invoices/time/actions";
import { formatDay } from "@/lib/billing";
import { matterLabel, type TimeMatter, type WorkItem } from "@/lib/billing-time";
import type { Timekeeper } from "@/server/billing/invoice";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Dialog, EmptyState, Field, FOCUS_RING, Input, Segmented, Sheet, Textarea } from "../ui";
import { BillingNav } from "./billing-nav";
import { CheckNarrative } from "./check-descriptions";
import { ActivityOptions, TaskOptions } from "./code-options";
import { DaySheet } from "./day-sheet";
import { ExportButton } from "./export-dialog";
import { NativeSelect } from "./native-select";
import { TIMER_EVENT } from "./timer-control";

/*
 * Time (M5, Slice 2a): QuickBooks' weekly timesheet for lawyers. Quick entry ("1.5 contract drafted the reply") on
 * top, the week as a grid of matters by day, then each entry. Work on an invoice is shown as such and can't change.
 */

const FRAME = "mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6 md:px-6";
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const STATE_TONES = { unbilled: "neutral", on_draft: "blue", billed: "ok" } as const;

interface SheetState {
  /** The entry being edited, or null for a new one. */
  entry: WorkItem | null;
  matterId: string;
  day: string;
}

export function TimeSheet({
  days,
  today,
  prevWeek,
  nextWeek,
  items,
  matters,
  timekeepers,
  viewer,
  seesBilling,
  administers,
  everyone,
  exportsOn = false,
  dayOn = false,
  writesDay = false,
  checksWords = false,
  codeMatters = [],
}: {
  days: string[];
  today: string;
  prevWeek: string;
  nextWeek: string;
  items: WorkItem[];
  matters: TimeMatter[];
  timekeepers: Timekeeper[];
  viewer: { id: string; name: string };
  seesBilling: boolean;
  administers: boolean;
  everyone: boolean;
  /** Whether the database can record an export yet. */
  exportsOn?: boolean;
  /** Whether the database can say what an entry was logged from yet. */
  dayOn?: boolean;
  /** And Spector can write its descriptions. */
  writesDay?: boolean;
  /** And better the words of an entry. */
  checksWords?: boolean;
  /** The matters whose time is asked for a task and an activity code. */
  codeMatters?: string[];
}) {
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const who = everyone ? "&who=all" : "";
  const thisWeek = days.includes(today);
  const defaultDay = thisWeek ? today : days[0]!;

  const byMatter = useMemo(() => {
    const rows = new Map<string, { id: string; label: string; client: string; minutes: number[] }>();
    for (const i of items) {
      const r = rows.get(i.matterId) ?? { id: i.matterId, label: matterLabel({ number: i.matterNumber, name: i.matterName }), client: i.clientName, minutes: days.map(() => 0) };
      const d = days.indexOf(i.day);
      if (d >= 0) r.minutes[d]! += i.minutes ?? 0;
      rows.set(i.matterId, r);
    }
    return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [items, days]);
  const dayTotals = days.map((_, d) => byMatter.reduce((sum, r) => sum + r.minutes[d]!, 0));
  const weekTotal = dayTotals.reduce((a, b) => a + b, 0);
  const billableCents = items.reduce((sum, i) => sum + i.amountCents, 0);

  const byDay = useMemo(() => days.map((day) => ({ day, items: items.filter((i) => i.day === day) })).filter((g) => g.items.length > 0).reverse(), [items, days]);

  return (
    <div className={FRAME}>
      <BillingNav current="time" seesBilling={seesBilling} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Link href={`/invoices/time?week=${prevWeek}${who}`} aria-label="Previous week" className={clsx("rounded-md p-1.5 text-icon hover:bg-surface hover:text-ink", FOCUS_RING)}>
            <ChevronLeft aria-hidden className="size-4" />
          </Link>
          <h2 className="min-w-48 text-center text-base font-semibold text-ink tabular-nums">{weekLabel(days)}</h2>
          <Link href={`/invoices/time?week=${nextWeek}${who}`} aria-label="Next week" className={clsx("rounded-md p-1.5 text-icon hover:bg-surface hover:text-ink", FOCUS_RING)}>
            <ChevronRight aria-hidden className="size-4" />
          </Link>
          {thisWeek ? null : (
            <Link href={`/invoices/time${everyone ? "?who=all" : ""}`} className={clsx("ml-1 rounded-md px-2 py-1 text-sm text-cta-ink hover:underline", FOCUS_RING)}>
              This week
            </Link>
          )}
        </div>
        {seesBilling ? (
          <nav aria-label="Whose time" className="flex rounded-md border border-line p-0.5 text-sm">
            {[
              { label: "My time", href: `/invoices/time?week=${days[0]}`, here: !everyone },
              { label: "Everyone", href: `/invoices/time?week=${days[0]}&who=all`, here: everyone },
            ].map((t) => (
              <Link
                key={t.label}
                href={t.href}
                aria-current={t.here ? "page" : undefined}
                className={clsx("rounded-sm px-2.5 py-1", t.here ? "bg-surface font-medium text-ink" : "text-ink-2 hover:text-ink", FOCUS_RING)}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        ) : null}
        <div className="ml-auto flex items-center gap-4 text-sm max-sm:ml-0 max-sm:flex-wrap max-sm:gap-y-2">
          <span className="text-muted">
            <span className="font-semibold text-ink tabular-nums">{formatHours(weekTotal)}</span> h this week
          </span>
          {seesBilling || !everyone ? (
            <span className="text-muted">
              <span className="font-semibold text-ink tabular-nums">{formatMoney(billableCents)}</span> billable
            </span>
          ) : null}
          {exportsOn ? <ExportButton size="sm" of={{ list: "time", today, everyone, from: days[0]!, to: days.at(-1)! }} /> : null}
          {dayOn && matters.length > 0 ? <DaySheet key={defaultDay} me={viewer.id} day={defaultDay} week={days} writes={writesDay} /> : null}
          <Button variant="primary" size="sm" onClick={() => setSheet({ entry: null, matterId: matters[0]?.id ?? "", day: defaultDay })} disabled={matters.length === 0}>
            <Plus aria-hidden className="size-4" />
            New entry
          </Button>
        </div>
      </div>

      <QuickEntry matters={matters} day={defaultDay} />

      {byMatter.length === 0 ? (
        <EmptyState art={<Clock aria-hidden className="size-8 text-icon" />} title={everyone ? "No time recorded this week" : "No time this week"}>
          Type it above, as &ldquo;1.5 contract drafted the reply&rdquo;, or start the timer from the top bar.
        </EmptyState>
      ) : (
        // A phone has no room for seven days side by side: the entries below say the same, day by day.
        <div className="overflow-x-auto rounded-lg border border-line bg-card max-sm:hidden">
          <table className="w-full min-w-[760px] text-sm" aria-label="Timesheet">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Matter
                </th>
                {days.map((d, i) => (
                  <th key={d} scope="col" className={clsx("w-20 px-2 py-2 text-right font-medium", d === today && "text-cta-ink")}>
                    {DOW[i]} {Number(d.slice(8))}
                  </th>
                ))}
                <th scope="col" className="w-20 px-3 py-2 text-right font-medium">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {byMatter.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <th scope="row" className="max-w-72 px-3 py-1.5 text-left font-normal">
                    <span className="block truncate text-ink">{r.label}</span>
                    <span className="block truncate text-xs text-muted">{r.client}</span>
                  </th>
                  {r.minutes.map((m, d) => (
                    <td key={days[d]} className={clsx("px-1 py-1 text-right", days[d] === today && "bg-cta-soft/30")}>
                      <button
                        type="button"
                        onClick={() => setSheet({ entry: null, matterId: r.id, day: days[d]! })}
                        aria-label={`Add time on ${r.label}, ${formatDay(days[d]!)}${m ? `: ${formatHours(m)} hours so far` : ""}`}
                        className={clsx("h-8 w-full rounded-md px-2 text-right tabular-nums hover:bg-surface", m ? "text-ink" : "text-line-strong", FOCUS_RING)}
                      >
                        {m ? formatHours(m) : "–"}
                      </button>
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right font-medium text-ink tabular-nums">{formatHours(r.minutes.reduce((a, b) => a + b, 0))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-surface/50 text-xs">
                <th scope="row" className="px-3 py-2 text-left font-medium text-muted">
                  Total
                </th>
                {dayTotals.map((m, d) => (
                  <td key={days[d]} className="px-3 py-2 text-right font-medium text-ink tabular-nums">
                    {m ? formatHours(m) : ""}
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-semibold text-ink tabular-nums">{formatHours(weekTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {byDay.map((g) => (
        <section key={g.day} aria-label={formatDay(g.day)}>
          <h3 className="flex items-baseline justify-between border-b border-line pb-1.5 text-sm font-semibold text-ink">
            <span>{formatDay(g.day)}</span>
            <span className="text-xs font-normal text-muted tabular-nums">{formatHours(g.items.reduce((s, i) => s + (i.minutes ?? 0), 0))} h</span>
          </h3>
          <ul className="divide-y divide-line">
            {g.items.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => setSheet({ entry: i, matterId: i.matterId, day: i.day })}
                  className={clsx("flex w-full items-start gap-4 px-1 py-2.5 text-left hover:bg-surface/60", FOCUS_RING)}
                >
                  <span className="w-12 shrink-0 text-right font-medium text-ink tabular-nums">{formatHours(i.minutes ?? 0)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-ink">{i.description || <span className="text-muted">No narrative</span>}</span>
                    <span className="block truncate text-xs text-muted">
                      {matterLabel({ number: i.matterNumber, name: i.matterName })}
                      {everyone || i.personId !== viewer.id ? ` · ${i.personName}` : ""}
                      {i.taskCode ? ` · ${i.taskCode}` : ""}
                      {i.activityCode ? ` · ${i.activityCode}` : ""}
                    </span>
                  </span>
                  {i.billable !== "billable" ? <Badge tone="neutral">{BILLABLE_LABELS[i.billable]}</Badge> : null}
                  <Badge tone={STATE_TONES[i.state]}>{i.state === "billed" && i.invoiceNumber ? `Billed · ${i.invoiceNumber}` : WORK_STATE_LABELS[i.state]}</Badge>
                  <span className="w-24 shrink-0 text-right text-sm text-ink-2 tabular-nums">{formatMoney(i.amountCents)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {sheet ? (
        <EntrySheet
          key={sheet.entry?.id ?? `${sheet.matterId}-${sheet.day}`}
          state={sheet}
          matters={matters}
          codeMatters={codeMatters}
          checksWords={checksWords}
          timekeepers={timekeepers}
          viewer={viewer}
          seesBilling={seesBilling}
          administers={administers}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  );
}

/** One line of text becomes an entry: the time, the matter, the narrative. What it read is shown as it's typed. */
function QuickEntry({ matters, day }: { matters: TimeMatter[]; day: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const parsed = useMemo(() => parseQuickEntry(text, matters), [text, matters]);
  const matterId = picked ?? parsed.matterId;
  const matter = matters.find((m) => m.id === matterId);
  const narrative = parsed.narrative;

  const save = () => {
    if (pending) return;
    setError(null);
    if (parsed.minutes === null) return setError("Start with the time: 1.5, 1h30m or 90m.");
    if (!matter) return setError(parsed.candidates.length > 1 ? "Those words fit more than one matter. Pick one below." : "Name the matter after the time: a word of its name, its number or its client.");
    startTransition(async () => {
      const r = await saveTimeEntry(null, null, { matterId: matter.id, workDate: day, minutes: parsed.minutes!, narrative, billable: "billable" });
      if (!r.ok) return setError(r.message);
      notify(`Recorded ${formatHours(parsed.minutes!)} h on ${matterLabel(matter)}`);
      setText("");
      setPicked(null);
      router.refresh();
    });
  };

  return (
    <div className="rounded-lg border border-line bg-card p-3">
      <label htmlFor="quick-entry" className="text-xs font-medium text-muted">
        Quick entry, for {formatDay(day)}
      </label>
      <div className="mt-1.5 flex gap-2">
        <Input
          id="quick-entry"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPicked(null);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
          }}
          placeholder="1.5 contract drafted the reply to the motion"
          aria-describedby="quick-entry-read"
          className="flex-1"
          disabled={matters.length === 0}
        />
        <Button variant="secondary" onClick={save} disabled={pending || text.trim() === ""}>
          Record
        </Button>
      </div>
      <p id="quick-entry-read" className="mt-1.5 min-h-5 text-xs text-muted" aria-live="polite">
        {error ? (
          <span className="text-danger">{error}</span>
        ) : text.trim() === "" ? (
          "The time first, then a word of the matter, then what you did. Enter records it."
        ) : (
          <>
            <span className={parsed.minutes === null ? "text-danger" : "text-ink"}>{parsed.minutes === null ? "No time yet" : `${formatHours(parsed.minutes)} h`}</span>
            {" · "}
            <span className={matter ? "text-ink" : "text-danger"}>{matter ? matterLabel(matter) : parsed.candidates.length > 1 ? "Which matter?" : "No matter yet"}</span>
            {narrative ? ` · ${narrative}` : ""}
          </>
        )}
      </p>
      {!matter && parsed.candidates.length > 1 ? (
        <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Matters those words fit">
          {parsed.candidates.map((id) => {
            const m = matters.find((x) => x.id === id)!;
            return (
              <button key={id} type="button" onClick={() => setPicked(id)} className={clsx("rounded-full border border-line px-2.5 py-0.5 text-xs text-ink hover:border-cta hover:text-cta-ink", FOCUS_RING)}>
                {matterLabel(m)}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function EntrySheet({
  state,
  matters,
  codeMatters,
  checksWords,
  timekeepers,
  viewer,
  seesBilling,
  administers,
  onClose,
}: {
  state: SheetState;
  matters: TimeMatter[];
  codeMatters: string[];
  checksWords: boolean;
  timekeepers: Timekeeper[];
  viewer: { id: string; name: string };
  seesBilling: boolean;
  administers: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const e = state.entry;
  const locked = e !== null && e.state !== "unbilled";
  const viewed = e?.viewOnly === true;
  const mine = !viewed && (e === null || e.personId === viewer.id || administers);
  const [matterId, setMatterId] = useState(state.matterId);
  const [day, setDay] = useState(state.day);
  const [hours, setHours] = useState(e?.minutes ? formatHours(e.minutes) : "");
  const [narrative, setNarrative] = useState(e?.description ?? "");
  const [billable, setBillable] = useState<BillableKind>(e?.billable ?? "billable");
  const [keeper, setKeeper] = useState(e?.personId ?? viewer.id);
  const initialRate = e && seesBilling ? (e.rateCents / 100).toFixed(2) : "";
  const [rate, setRate] = useState(initialRate);
  // Sent only when typed: otherwise a moved entry takes the rate in force on its new matter, person or day.
  const rateTyped = rate.trim() !== "" && rate !== initialRate;
  const [task, setTask] = useState(e?.taskCode ?? "");
  const [activity, setActivity] = useState(e?.activityCode ?? "");
  // Once shown, the codes stay while the sheet is open, so choosing None doesn't take the field away.
  const [codesShown, setCodesShown] = useState(Boolean(e?.taskCode || e?.activityCode));
  const [codesAsked, setCodesAsked] = useState(false);
  const codesOpen = codesShown || codesAsked || codeMatters.includes(matterId);
  const setCode = (set: (code: string) => void) => (ev: React.ChangeEvent<HTMLSelectElement>) => {
    set(ev.target.value);
    setCodesShown(true);
  };
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();
  const minutes = parseDuration(hours);
  const rateCents = rate.trim() === "" ? null : parseMoney(rate);
  // A matter the entry is on but the list no longer offers (closed since) stays choosable.
  const options = e && !matters.some((m) => m.id === e.matterId) ? [{ id: e.matterId, number: e.matterNumber, name: e.matterName, clientName: e.clientName }, ...matters] : matters;

  const save = () => {
    setError(null);
    if (!matterId) return setError("Choose a matter.");
    if (minutes === null) return setError("Enter the time as 1.5, 1h30m or 90m (up to a day).");
    if (rate.trim() !== "" && rateCents === null) return setError("Enter the rate like 450 or 450.00.");
    startTransition(async () => {
      const r = await saveTimeEntry(e?.id ?? null, e?.version ?? null, {
        matterId,
        workDate: day,
        minutes,
        narrative,
        billable,
        timekeeperId: administers ? keeper : null,
        rateCents: seesBilling && rateTyped ? rateCents : null,
        // Only what was changed: a code from elsewhere that isn't in the lists stays as it is.
        ...(task === (e?.taskCode ?? "") ? {} : { taskCode: task || null }),
        ...(activity === (e?.activityCode ?? "") ? {} : { activityCode: activity || null }),
      });
      if (!r.ok) return setError(r.message);
      notify(e ? "Entry saved" : `Recorded ${formatHours(minutes)} h`);
      onClose();
      router.refresh();
    });
  };

  const remove = () =>
    startTransition(async () => {
      const r = await deleteTimeEntry(e!.id);
      if (!r.ok) {
        setConfirmDelete(false);
        return setError(r.message);
      }
      notify("Entry deleted");
      onClose();
      router.refresh();
    });

  const startTimer = () =>
    startTransition(async () => {
      const r = await timerAction("start", { matterId, narrative });
      if (!r.ok) return setError(r.message);
      window.dispatchEvent(new Event(TIMER_EVENT));
      notify("Timer started");
      onClose();
    });

  return (
    <Sheet
      open
      onOpenChange={(o) => (o ? null : onClose())}
      title={e ? "Time entry" : "New time entry"}
      description={e ? `${e.personName} · ${formatDay(e.day)}` : undefined}
      footer={
        <div className="flex w-full items-center gap-2">
          {e && !locked && mine ? (
            <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={pending}>
              Delete
            </Button>
          ) : null}
          {e === null ? (
            <Button variant="ghost" onClick={startTimer} disabled={pending || !matterId}>
              <Clock aria-hidden className="size-4" />
              <span>
                Start timer<span className="max-sm:hidden"> instead</span>
              </span>
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button variant="secondary" onClick={onClose}>
            {locked || !mine ? "Close" : "Cancel"}
          </Button>
          {locked || !mine ? null : (
            <Button variant="primary" onClick={save} disabled={pending} aria-busy={pending}>
              {e ? "Save" : "Record time"}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {locked ? (
          <Callout tone="info" title={e!.state === "billed" ? `Billed on ${e!.invoiceNumber ?? "an invoice"}` : "On a draft invoice"}>
            Work on an invoice doesn&apos;t change. {e!.state === "on_draft" ? "Remove it from the draft to edit it." : "Void the invoice to bill it again."}
            {seesBilling && e!.invoiceId ? (
              <>
                {" "}
                <Link href={`/invoices/${e!.invoiceId}`} className="text-cta-ink underline">
                  Open the invoice
                </Link>
              </>
            ) : null}
          </Callout>
        ) : null}
        {!mine && !locked ? (
          <Callout tone="info" title={viewed ? "You can view this matter" : `${e!.personName}'s entry`}>
            {viewed ? "Its time is changed by somebody who works on it." : "Only they or an admin can change it."}
          </Callout>
        ) : null}
        <fieldset disabled={locked || !mine || pending} className="flex flex-col gap-4">
          <Field label="Matter">
            {({ id }) => (
              <NativeSelect id={id} value={matterId} onChange={(ev) => setMatterId(ev.target.value)}>
                {options.map((m) => (
                  <option key={m.id} value={m.id}>
                    {matterLabel(m)} ({m.clientName})
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          {administers && timekeepers.length > 0 ? (
            <Field label="Timekeeper">
              {({ id }) => (
                <NativeSelect id={id} value={keeper} onChange={(ev) => setKeeper(ev.target.value)}>
                  {timekeepers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">{({ id }) => <Input id={id} type="date" value={day} onChange={(ev) => setDay(ev.target.value)} required />}</Field>
            <Field label="Time" hint="1.5, 1h30m or 90m" error={hours.trim() !== "" && minutes === null ? "Up to a day: 1.5, 1h30m or 90m" : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} value={hours} onChange={(ev) => setHours(ev.target.value)} inputMode="decimal" aria-describedby={describedBy} aria-invalid={invalid || undefined} className="text-right tabular-nums" autoFocus={e === null} />
              )}
            </Field>
          </div>
          <Field label="Narrative" hint="What was done, as the client will read it on the invoice.">
            {({ id, describedBy }) => <Textarea id={id} rows={3} maxLength={2000} value={narrative} onChange={(ev) => setNarrative(ev.target.value)} aria-describedby={describedBy} />}
          </Field>
          {checksWords && mine && !locked ? <CheckNarrative me={viewer.id} entryId={e?.id ?? null} matterId={matterId} words={narrative} onWords={setNarrative} onNoMatter={() => setError("Choose a matter.")} /> : null}
          {codesOpen ? (
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <Field label="Task code" optional>
                {({ id }) => (
                  <NativeSelect id={id} value={task} onChange={setCode(setTask)} autoFocus={codesAsked}>
                    <TaskOptions current={e?.taskCode ?? ""} />
                  </NativeSelect>
                )}
              </Field>
              <Field label="Activity code" optional>
                {({ id }) => (
                  <NativeSelect id={id} value={activity} onChange={setCode(setActivity)}>
                    <ActivityOptions current={e?.activityCode ?? ""} />
                  </NativeSelect>
                )}
              </Field>
            </div>
          ) : locked || !mine ? null : (
            <Button size="sm" variant="ghost" className="self-start" onClick={() => setCodesAsked(true)}>
              <Plus aria-hidden />
              Add task code
            </Button>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Billing</span>
            <Segmented aria-label="Billing" value={billable} onValueChange={setBillable} options={BILLABLE_KINDS.map((k) => ({ value: k, label: BILLABLE_LABELS[k] }))} fill size="sm" />
          </div>
          {seesBilling ? (
            <Field label="Rate per hour" hint={e ? "As set when the entry was made. Moved to another matter, person or day, it takes the rate in force there unless you type one." : "Leave empty for the rate in force on that day."} optional>
              {({ id, describedBy }) => <Input id={id} value={rate} onChange={(ev) => setRate(ev.target.value)} inputMode="decimal" leading="$" aria-describedby={describedBy} className="text-right tabular-nums" />}
            </Field>
          ) : null}
        </fieldset>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this entry?"
        description="The time is deleted. This can't be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={remove} disabled={pending}>
              Delete entry
            </Button>
          </>
        }
      />
    </Sheet>
  );
}

export function TimeClosed() {
  return (
    <div className={FRAME}>
      <EmptyState title="Time isn't recorded on staff accounts">Attorneys, paralegals and billing staff record their time here.</EmptyState>
    </div>
  );
}
