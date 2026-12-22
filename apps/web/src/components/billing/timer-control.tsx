"use client";

import { formatElapsed, timerMinutes } from "@spector/core";
import { clsx } from "clsx";
import { Clock, Pause, Play, Square } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { timerAction } from "@/app/(paper)/(app)/invoices/time/actions";
import { matterLabel, type TimeMatter, type TimerState } from "@/lib/billing-time";
import { useShell } from "../shell/shell-context";
import { Button, FOCUS_RING, IconButton, Input, Popover } from "../ui";
import { NativeSelect } from "./native-select";

/*
 * The timer in the top bar (M5, Slice 2a): one per person, kept in the database, so it carries on across tabs and
 * reloads. Start it on a matter, pause and resume it, switch matters (the running time is saved first), and stop
 * it into a time entry. Staff, who record no time, don't see it.
 */

/** Sent by any page that changes the timer, so the top bar reads it again. */
export const TIMER_EVENT = "spector:timer";

interface Read {
  canRecord: boolean;
  timer: TimerState | null;
  matters?: TimeMatter[];
}

export function TimerControl() {
  const router = useRouter();
  const pathname = usePathname();
  const { notify } = useShell();
  const [read, setRead] = useState<Read | null>(null);
  const [matters, setMatters] = useState<TimeMatter[] | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [matterId, setMatterId] = useState("");
  const [narrative, setNarrative] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Each read takes the next number and lands only while it is the latest, so a slow read can't undo a change.
  const seq = useRef(0);
  const load = useCallback((withMatters = false) => {
    const mine = ++seq.current;
    void fetch(`/api/billing/timer${withMatters ? "?matters=1" : ""}`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<Read>) : null))
      .catch(() => null)
      .then((body) => {
        if (!body || mine !== seq.current) return;
        setRead(body);
        if (body.matters) setMatters(body.matters);
        setNow(Date.now());
      });
  }, []);

  useEffect(() => {
    load();
    const again = () => load();
    window.addEventListener(TIMER_EVENT, again);
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener(TIMER_EVENT, again);
      window.removeEventListener("focus", again);
    };
  }, [load]);

  const timer = read?.timer ?? null;
  useEffect(() => {
    if (!timer?.running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [timer?.running]);

  if (!read?.canRecord) return null;

  const seconds = timer ? timer.elapsedSeconds + (timer.running ? Math.max(0, Math.floor((now - Date.parse(timer.readAt)) / 1000)) : 0) : 0;

  const openPanel = (o: boolean) => {
    setOpen(o);
    setError(null);
    if (o) {
      setNarrative(timer?.narrative ?? "");
      setMatterId(timer?.matterId ?? "");
      if (!matters) load(true);
    }
  };

  const act = (action: Parameters<typeof timerAction>[0], args: Parameters<typeof timerAction>[1] = {}, done?: string) =>
    startTransition(async () => {
      setError(null);
      const r = await timerAction(action, args);
      if (!r.ok) return setError(r.message);
      seq.current += 1;
      setRead((x) => (x ? { ...x, timer: r.timer } : x));
      setNow(Date.now());
      if (done) notify(done);
      if (action === "stop" || action === "discard") setOpen(false);
      if ((action === "stop" || action === "start") && pathname.startsWith("/invoices")) router.refresh();
    });

  const trigger = timer ? (
    <button
      type="button"
      aria-label={`Timer, ${timer.running ? "running" : "paused"}: ${formatElapsed(seconds)} on ${timer.matterLabel}`}
      className={clsx(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-sm tabular-nums",
        timer.running ? "border-cta/40 bg-cta-soft text-cta-ink" : "border-line bg-card text-ink-2",
        FOCUS_RING,
      )}
    >
      <span aria-hidden className={clsx("size-2 rounded-full", timer.running ? "animate-pulse bg-cta" : "bg-line-strong")} />
      {/* The time alone shows; the name says the rest, and holds the shown text as it must. */}
      {formatElapsed(seconds)}
    </button>
  ) : (
    <IconButton label="Timer">
      <Clock />
    </IconButton>
  );

  return (
    <Popover trigger={trigger} label="Timer" align="end" open={open} onOpenChange={openPanel} className="w-80 p-3">
      <div className="flex flex-col gap-3">
        {timer ? (
          <div>
            <p className="text-2xl font-semibold text-ink tabular-nums">{formatElapsed(seconds)}</p>
            <p className="truncate text-xs text-muted">
              {timer.running ? "Running" : "Paused"} · {timer.matterLabel}
            </p>
          </div>
        ) : (
          <p className="text-sm font-medium text-ink">Start a timer</p>
        )}
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          {timer ? "Switch matter" : "Matter"}
          <NativeSelect
            value={matterId}
            disabled={!matters || pending}
            onChange={(e) => {
              const next = e.target.value;
              setMatterId(next);
              // Switching saves the running time as an entry on the old matter, then starts on the new one.
              if (timer && next && next !== timer.matterId) {
                // The old matter's note stays with the old matter's entry; the new timer starts with none.
                setNarrative("");
                act("start", { matterId: next, narrative: "" }, `Saved ${timerMinutes(seconds)} min on ${timer.matterLabel}`);
              }
            }}
          >
            {matters ? null : <option value="">Loading matters…</option>}
            {!timer ? <option value="">Choose a matter</option> : null}
            {(matters ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {matterLabel(m)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          What you&apos;re doing
          <Input
            value={narrative}
            onChange={(e) => setNarrative(e.target.value)}
            onBlur={() => {
              if (timer && narrative !== timer.narrative) act("note", { narrative });
            }}
            placeholder="Drafting the reply brief"
            maxLength={2000}
          />
        </label>
        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
        {timer ? (
          <div className="flex flex-wrap items-center gap-2">
            {timer.running ? (
              <Button variant="secondary" size="sm" onClick={() => act("pause")} disabled={pending}>
                <Pause aria-hidden className="size-4" />
                Pause
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => act("resume")} disabled={pending}>
                <Play aria-hidden className="size-4" />
                Resume
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => act("stop", { narrative }, `Saved ${timerMinutes(seconds)} min on ${timer.matterLabel}`)} disabled={pending}>
              <Square aria-hidden className="size-3.5" />
              Stop and save
            </Button>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => act("discard", {}, "Timer discarded")} disabled={pending}>
              Discard
            </Button>
          </div>
        ) : (
          <Button variant="primary" size="sm" onClick={() => act("start", { matterId, narrative }, "Timer started")} disabled={pending || !matterId}>
            <Play aria-hidden className="size-4" />
            Start
          </Button>
        )}
      </div>
    </Popover>
  );
}
