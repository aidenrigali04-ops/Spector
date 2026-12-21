"use client";

import {
  addDays,
  describeRepeat,
  isCalendarDate,
  MAX_REPEAT_COUNT,
  MAX_REPEAT_INTERVAL,
  parseRule,
  repeatPresets,
  ruleText,
  withDefaults,
  type MonthlyOn,
  type Repeat,
  type RepeatFreq,
} from "@spector/core";
import { CircleAlert } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { useId, useState } from "react";
import { Button, Dialog, Input, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useCalendarPrefs } from "./prefs";

/*
 * The editor's Repeat (M2, Slice 4b), as Google Calendar's: "Does not repeat", the menu built from the start day
 * (Weekly on Tuesday, Monthly on the third Tuesday, …), and Custom…, a dialog for any rule the database keeps. A rule
 * the menu doesn't have shows as its description. The value is the rule's text, or "" for none.
 */

const NONE = "none";
const CUSTOM = "custom";
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const UNITS: Record<RepeatFreq, string> = { daily: "day", weekly: "week", monthly: "month", yearly: "year" };
const NEVER = { never: true } as const;

/** Two rules the same once what each leaves to the start day is spelled out. */
const same = (a: Repeat, b: Repeat, startDay: string) => ruleText(withDefaults(a, startDay)) === ruleText(withDefaults(b, startDay));

export function RepeatField({
  value,
  startDay,
  onChange,
  id,
  invalid,
  disabled,
  "aria-describedby": describedBy,
  "aria-label": ariaLabel,
}: {
  /** The rule's text, or "" when it doesn't repeat. */
  value: string;
  /** The event's first day: the menu is built from it. */
  startDay: string;
  onChange: (rule: string) => void;
  id?: string;
  invalid?: boolean;
  disabled?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
}) {
  // Counted, so each Custom… starts from the rule as it is.
  const [custom, setCustom] = useState({ n: 0, open: false });
  const day = isCalendarDate(startDay) ? startDay : null;
  const rule = value ? parseRule(value) : null;
  const presets = day ? repeatPresets(day) : [];
  const preset = rule && day ? presets.find((p) => same(p.rule, rule, day)) : undefined;
  const options = [{ value: NONE, label: "Does not repeat" }, ...presets.map((p) => ({ value: ruleText(p.rule), label: p.label }))];
  if (value && !preset) options.push({ value, label: rule && day ? describeRepeat(rule, day) : "Custom" });
  options.push({ value: CUSTOM, label: "Custom…" });
  return (
    <>
      <Select
        id={id}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        invalid={invalid}
        disabled={disabled}
        value={preset ? ruleText(preset.rule) : value || NONE}
        onValueChange={(v) => (v === CUSTOM ? setCustom((c) => ({ n: c.n + 1, open: true })) : onChange(v === NONE ? "" : v))}
        options={options}
      />
      {custom.open && day ? (
        <CustomRepeat
          key={custom.n}
          rule={rule}
          startDay={day}
          onDone={(r) => {
            setCustom((c) => ({ ...c, open: false }));
            onChange(ruleText(r));
          }}
          onCancel={() => setCustom((c) => ({ ...c, open: false }))}
        />
      ) : null}
    </>
  );
}

type Ends = "never" | "until" | "count";

/** Custom…: every N days, weeks, months or years; which weekdays; monthly on a date or a weekday; and when it ends. */
function CustomRepeat({ rule, startDay, onDone, onCancel }: { rule: Repeat | null; startDay: string; onDone: (rule: Repeat) => void; onCancel: () => void }) {
  const { weekStart } = useCalendarPrefs();
  const start = withDefaults(rule ?? { freq: "weekly", interval: 1, ends: NEVER }, startDay);
  const [freq, setFreq] = useState<RepeatFreq>(start.freq);
  const [interval, setInterval] = useState(String(start.interval));
  const [days, setDays] = useState<number[]>(start.days ?? withDefaults({ freq: "weekly", interval: 1, ends: NEVER }, startDay).days!);
  const monthlies = monthlyChoices(startDay);
  const [monthly, setMonthly] = useState(() => {
    const on = start.monthly ?? monthlies[0]!.on;
    return String(Math.max(0, monthlies.findIndex((m) => JSON.stringify(m.on) === JSON.stringify(on))));
  });
  const [ends, setEnds] = useState<Ends>("until" in start.ends ? "until" : "count" in start.ends ? "count" : "never");
  const [until, setUntil] = useState("until" in start.ends ? start.ends.until : addDays(startDay, 91));
  const [count, setCount] = useState("count" in start.ends ? String(start.ends.count) : "13");
  const [problem, setProblem] = useState<string | null>(null);
  const endsLabel = useId();
  const n = Number(interval);
  const unit = UNITS[freq];

  const done = () => {
    if (!Number.isInteger(n) || n < 1 || n > MAX_REPEAT_INTERVAL) return setProblem(`Repeat every 1 to ${MAX_REPEAT_INTERVAL} ${unit}s.`);
    if (freq === "weekly" && days.length === 0) return setProblem("Choose at least one day.");
    const times = Number(count);
    if (ends === "count" && (!Number.isInteger(times) || times < 1)) return setProblem("Repeat it at least once.");
    if (ends === "count" && times > MAX_REPEAT_COUNT) return setProblem(`Repeat it up to ${MAX_REPEAT_COUNT} times.`);
    if (ends === "until" && (!isCalendarDate(until) || until < startDay)) return setProblem("End it on or after its first day.");
    onDone({
      freq,
      interval: n,
      ...(freq === "weekly" ? { days: [...days].sort((a, b) => a - b) } : {}),
      ...(freq === "monthly" ? { monthly: monthlies[Number(monthly)]!.on } : {}),
      ends: ends === "never" ? NEVER : ends === "until" ? { until } : { count: times },
    });
  };
  const change = (run: () => void) => {
    run();
    setProblem(null);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onCancel())}
      title="Custom repeat"
      width={400}
      showClose={false}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={done}>Done</Button>
        </>
      }
    >
      <div className="grid gap-5 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-ink">Repeat every</span>
          <Input
            type="number"
            aria-label="Repeat every"
            min={1}
            max={MAX_REPEAT_INTERVAL}
            value={interval}
            onChange={(e) => change(() => setInterval(e.target.value))}
            className="w-16"
          />
          <Select
            aria-label="Unit"
            value={freq}
            onValueChange={(v) => change(() => setFreq(v as RepeatFreq))}
            options={(Object.keys(UNITS) as RepeatFreq[]).map((f) => ({ value: f, label: n === 1 ? UNITS[f] : `${UNITS[f]}s` }))}
            className="w-28"
          />
        </div>

        {freq === "weekly" ? (
          <div className="grid gap-2" role="group" aria-label="Repeat on">
            <span className="text-ink">Repeat on</span>
            <div className="flex gap-1.5">
              {Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7).map((d) => {
                const on = days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-label={WEEKDAYS[d]}
                    aria-pressed={on}
                    onClick={() => change(() => setDays(on ? days.filter((x) => x !== d) : [...days, d]))}
                    className={cn(
                      "grid size-8 place-items-center rounded-full text-xs font-medium transition-colors",
                      on ? "bg-cta text-white" : "bg-surface text-ink-2 hover:bg-surface-2",
                    )}
                  >
                    {WEEKDAYS[d]![0]}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {freq === "monthly" ? (
          <Select
            aria-label="Monthly on"
            value={monthly}
            onValueChange={(v) => change(() => setMonthly(v))}
            options={monthlies.map((m, i) => ({ value: String(i), label: m.label }))}
          />
        ) : null}

        <div className="grid gap-2">
          <span id={endsLabel} className="text-ink">
            Ends
          </span>
          <RadioGroup.Root value={ends} onValueChange={(v) => change(() => setEnds(v as Ends))} aria-labelledby={endsLabel} className="grid gap-2.5">
            <EndsRow value="never" label="Never" />
            <EndsRow value="until" label="On">
              <Input type="date" aria-label="End date" value={until} disabled={ends !== "until"} onChange={(e) => change(() => setUntil(e.target.value))} className="w-40" />
            </EndsRow>
            <EndsRow value="count" label="After">
              <Input
                type="number"
                aria-label="Times"
                min={1}
                max={MAX_REPEAT_COUNT}
                value={count}
                disabled={ends !== "count"}
                onChange={(e) => change(() => setCount(e.target.value))}
                className="w-20"
              />
              <span className="text-ink-2">times</span>
            </EndsRow>
          </RadioGroup.Root>
        </div>

        {problem ? (
          <p role="alert" className="flex items-start gap-1.5 text-danger">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {problem}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

function EndsRow({ value, label, children }: { value: Ends; label: string; children?: React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex h-8 items-center gap-2.5">
      <RadioGroup.Item
        id={id}
        value={value}
        aria-label={label}
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong bg-paper shadow-xs transition-colors duration-[var(--dur-fast)] hover:border-[#b9c0cb] data-[state=checked]:border-cta data-[state=checked]:bg-cta"
      >
        <RadioGroup.Indicator className="size-1.5 rounded-full bg-white" />
      </RadioGroup.Item>
      <label htmlFor={id} className="w-12 cursor-pointer text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A monthly rule's choices from its start day: the day of the month, the nth weekday, and the last one when it is. */
function monthlyChoices(startDay: string): { on: MonthlyOn; label: string }[] {
  const presets = repeatPresets(startDay).filter((p) => p.rule.freq === "monthly");
  const day = Number(startDay.slice(8));
  const ons: MonthlyOn[] = [{ day }, ...presets.map((p) => p.rule.monthly!)];
  return ons.map((on) => ({ on, label: describeRepeat({ freq: "monthly", interval: 1, monthly: on, ends: NEVER }, startDay) }));
}
