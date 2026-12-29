"use client";

import {
  fold,
  groupsParam,
  MATTER_STATUS_OPTIONS,
  MAX_CONDITIONS,
  normalizeCondition,
  OPS_BY_TYPE,
  type Condition,
  type FilterProperty,
  type MatterFact,
  type Op,
  type PropertyType,
} from "@spector/core";
import { clsx } from "clsx";
import { Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { Popover as RadixPopover } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Checkbox, Input, Radios, Select, Sheet, Tip, floating } from "../ui";
import { pill } from "./quick-filters";

/*
 * Filters on any property, as HubSpot's. More adds a property as a chip beside the quick filters; its
 * popover holds the operator and the value. Advanced filters is a sheet of groups joined by "or", each
 * group's conditions joined by "and". Every change applies at once (a typed value after a pause), and
 * only whole conditions reach the address: one still being written stays here until it has a value.
 */

/** What the value editors offer besides a property's own options. */
export interface FilterChoices {
  /** The firm's people, for an attorney or a lead; Me comes first. */
  members: { value: string; label: string }[];
  /** The firm's practice areas, for a practice area or a client's matters. */
  practices: string[];
  /** The firm's segments of this index's kind. */
  segments: { id: string; name: string }[];
}

/** How long typing must pause before a typed value applies. */
const TYPING_DELAY = 400;

const blue = "border-cta-line bg-cta-soft text-cta-ink hover:bg-cta-soft-hover data-[state=open]:bg-cta-soft-hover";
const plain = "border-line-strong bg-card text-ink-2 shadow-button hover:bg-surface data-[state=open]:bg-surface";

const DEFAULT_OP: Record<PropertyType, Op> = {
  text: "contains",
  choice: "any",
  member: "any",
  number: "eq",
  decimal: "eq",
  date: "last_days",
  datetime: "last_days",
  boolean: "is",
  tags: "any",
  matter: "has",
  segment: "in",
};

function opLabel(type: PropertyType, op: Op): string {
  switch (op) {
    case "contains":
      return "contains";
    case "not_contains":
      return "doesn't contain";
    case "is":
      return "is";
    case "is_not":
      return "isn't";
    case "known":
      return "is known";
    case "unknown":
      return "is unknown";
    case "any":
      return type === "tags" ? "has any of" : "is any of";
    case "none":
      return type === "tags" ? "has none of" : "is none of";
    case "all":
      return "has all of";
    case "eq":
      return "is equal to";
    case "gt":
      return "is greater than";
    case "lt":
      return "is less than";
    case "on":
      return "is on";
    case "before":
      return "is before";
    case "after":
      return "is after";
    case "last_days":
      return "is in the last";
    case "over_days":
      return "is more than";
    case "has":
      return "has a matter";
    case "has_none":
      return "has no matter";
    case "in":
      return "is in";
    case "not_in":
      return "isn't in";
  }
}

/** Which operators share a value, so switching between them keeps it. */
function valueKind(type: PropertyType, op: Op): string {
  if (op === "known" || op === "unknown") return "none";
  if (type === "date" || type === "datetime") return op === "last_days" || op === "over_days" ? "days" : "day";
  return type;
}

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function optionsOf(property: FilterProperty, choices: FilterChoices): { value: string; label: string }[] {
  // A member property with its own people (a firm's own person property: anyone at the firm) offers them.
  if (property.type === "member") return [{ value: "me", label: "Me" }, ...(property.options ?? choices.members)];
  if (property.options) return [...property.options];
  return choices.practices.map((p) => ({ value: p, label: p }));
}

/** A list in a chip: two names, then how many more. */
const named = (labels: string[]) => (labels.length <= 2 ? labels.join(", ") : `${labels.slice(0, 2).join(", ")} +${labels.length - 2}`);

/** What a whole condition asks, after the property's name: "contains referral", "more than 30 days ago". */
export function describeCondition(condition: Condition, property: FilterProperty, choices: FilterChoices): string {
  const { op, value } = condition;
  if (op === "known" || op === "unknown") return opLabel(property.type, op);
  switch (property.type) {
    case "text":
      return `${opLabel("text", op)} ${value as string}`;
    case "choice":
    case "member":
    case "tags": {
      const options = optionsOf(property, choices);
      const labels = (value as string[]).map((v) => options.find((o) => o.value === v)?.label ?? v);
      if (op === "any") return named(labels);
      return `${op === "all" ? "all of" : "none of"} ${named(labels)}`;
    }
    case "number":
    case "decimal":
      return op === "eq" ? String(value) : `${op === "gt" ? "more than" : "less than"} ${value as number}`;
    case "date":
    case "datetime":
      if (op === "last_days") return `in the last ${value as number} days`;
      if (op === "over_days") return `more than ${value as number} days ago`;
      return `${op} ${dayLabel(value as string)}`;
    case "boolean":
      return value ? "Yes" : "No";
    case "matter": {
      const fact = value as MatterFact;
      const statuses = fact.status.map((s) => MATTER_STATUS_OPTIONS.find((o) => o.value === s)?.label.toLowerCase() ?? s);
      const asked = [statuses.join(" or "), fact.practice.join(" or ")].filter(Boolean).join(" ");
      if (op === "has") return asked || "any";
      return asked ? `none ${asked}` : "none";
    }
    case "segment": {
      const name = choices.segments.find((s) => s.id === value)?.name ?? "a deleted segment";
      return op === "in" ? name : `not in ${name}`;
    }
  }
}

/** A text or number that applies after a pause in typing, at once on Enter, and when it loses focus. */
function TypedValue({
  value,
  onCommit,
  type,
  label,
  suffix,
  decimal,
  autoFocus,
}: {
  value: string;
  onCommit: (value: string) => void;
  type: "text" | "number";
  label: string;
  suffix?: string;
  /** A firm's own number or amount: any decimal, not just a count. */
  decimal?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(value);
  const [given, setGiven] = useState(value);
  if (value !== given) {
    setGiven(value);
    setText(value);
  }
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const commit = (next: string) => {
    window.clearTimeout(timer.current);
    if (next !== given) onCommit(next);
  };
  return (
    <div className="flex items-center gap-2">
      <input
        type={type}
        aria-label={label}
        value={text}
        data-autofocus={autoFocus || undefined}
        min={type === "number" && suffix ? 1 : undefined}
        step={type === "number" ? (decimal ? "any" : 1) : undefined}
        inputMode={type === "number" ? (decimal ? "decimal" : "numeric") : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => commit(next), TYPING_DELAY);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(text);
        }}
        onBlur={() => commit(text)}
        className={clsx(
          "h-8 rounded-md border border-line-strong bg-paper px-2.5 text-sm text-ink shadow-xs outline-none placeholder:text-faint focus-visible:border-cta focus-visible:shadow-focus max-sm:text-[16px]",
          suffix ? "w-24" : "w-full",
        )}
      />
      {suffix ? <span className="text-sm text-muted">{suffix}</span> : null}
    </div>
  );
}

function CheckList({
  legend,
  options,
  selected,
  onChange,
  empty = "Nothing to choose yet",
}: {
  legend: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (values: string[]) => void;
  empty?: string;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-medium text-muted">{legend}</legend>
      {options.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
      <div className="scroll-quiet flex max-h-52 flex-col gap-0.5 overflow-y-auto">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-7 cursor-pointer items-center gap-2.5 rounded-sm px-1 text-sm text-ink hover:bg-surface">
            <Checkbox
              checked={selected.includes(o.value)}
              onCheckedChange={(on) => onChange(on === true ? [...selected, o.value] : selected.filter((v) => v !== o.value))}
            />
            <span className="truncate">{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The value for a condition's operator: none, typed, picked from a list, a day, or a matter's facts. */
function ValueEditor({ property, condition, onChange, choices }: { property: FilterProperty; condition: Condition; onChange: (value: unknown) => void; choices: FilterChoices }) {
  const { op, value } = condition;
  if (op === "known" || op === "unknown") return null;
  switch (property.type) {
    case "text":
      return <TypedValue type="text" label="Value" value={typeof value === "string" ? value : ""} onCommit={onChange} autoFocus />;
    case "number":
      return <TypedValue type="number" label="Value" value={value === undefined ? "" : String(value)} onCommit={(v) => onChange(v === "" ? undefined : Number(v))} autoFocus />;
    case "decimal":
      return (
        <TypedValue type="number" decimal label="Value" value={value === undefined ? "" : String(value)} onCommit={(v) => onChange(v === "" ? undefined : Number(v))} autoFocus />
      );
    case "date":
    case "datetime":
      if (op === "last_days" || op === "over_days") {
        return (
          <TypedValue
            type="number"
            label="Days"
            suffix={op === "over_days" ? "days ago" : "days"}
            value={value === undefined ? "" : String(value)}
            onCommit={(v) => onChange(v === "" ? undefined : Number(v))}
            autoFocus
          />
        );
      }
      return (
        <input
          type="date"
          aria-label="Date"
          data-autofocus
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || undefined)}
          className="h-8 rounded-md border border-line-strong bg-paper px-2.5 text-sm text-ink shadow-xs outline-none focus-visible:border-cta focus-visible:shadow-focus"
        />
      );
    case "boolean":
      return (
        <Radios
          aria-label="Value"
          value={value === true ? "yes" : value === false ? "no" : undefined}
          onValueChange={(v) => onChange(v === "yes")}
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
        />
      );
    case "choice":
    case "member":
    case "tags":
      return (
        <CheckList
          legend={property.label}
          options={optionsOf(property, choices)}
          selected={Array.isArray(value) ? (value as string[]) : []}
          onChange={(values) => onChange(values.length ? values : undefined)}
        />
      );
    case "matter": {
      const fact: MatterFact = { status: [], practice: [], ...(value as Partial<MatterFact> | undefined) };
      return (
        <div className="flex flex-col gap-3">
          <CheckList legend="Status" options={[...MATTER_STATUS_OPTIONS]} selected={fact.status} onChange={(status) => onChange({ ...fact, status })} />
          <CheckList
            legend="Practice area"
            // An area only the firm's matters are in can be on already: it's here to untick.
            options={[...new Set([...choices.practices, ...fact.practice])].map((p) => ({ value: p, label: p }))}
            selected={fact.practice}
            onChange={(practice) => onChange({ ...fact, practice })}
            empty="No practice areas yet"
          />
        </div>
      );
    }
    case "segment":
      return choices.segments.length ? (
        <Radios aria-label="Segment" value={typeof value === "string" ? value : undefined} onValueChange={onChange} options={choices.segments.map((s) => ({ value: s.id, label: s.name }))} />
      ) : (
        <p className="text-sm text-muted">No segments yet.</p>
      );
  }
}

/** The operator, then the value: one condition being written. */
function ConditionEditor({
  property,
  condition,
  onChange,
  choices,
}: {
  property: FilterProperty;
  condition: Condition;
  onChange: (next: Condition) => void;
  choices: FilterChoices;
}) {
  const ops = OPS_BY_TYPE[property.type];
  return (
    <div className="flex flex-col gap-2.5">
      {ops.length > 1 ? (
        <Select
          aria-label="Condition"
          value={condition.op}
          onValueChange={(op) => {
            const next = op as Op;
            const keep = valueKind(property.type, next) === valueKind(property.type, condition.op);
            onChange(keep && condition.value !== undefined ? { ...condition, op: next } : { property: condition.property, op: next });
          }}
          options={ops.map((op) => ({ value: op, label: opLabel(property.type, op) }))}
        />
      ) : null}
      <ValueEditor
        property={property}
        condition={condition}
        choices={choices}
        onChange={(value) => onChange(value === undefined ? { property: condition.property, op: condition.op } : { ...condition, value })}
      />
    </div>
  );
}

/** Focuses the value when an editor opens, when it has one; otherwise the operator. */
const focusValue = (content: HTMLElement | null, e: Event) => {
  const target = content?.querySelector<HTMLElement>("[data-autofocus]");
  if (target) {
    e.preventDefault();
    target.focus();
  }
};

/** A searchable list of properties: More's, and Add condition's. */
function PropertyPicker({
  label,
  properties,
  trigger,
  onPick,
}: {
  label: string;
  properties: readonly FilterProperty[];
  trigger: React.ReactNode;
  onPick: (property: FilterProperty) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const picked = useRef(false);
  const list = useRef<HTMLUListElement>(null);
  const term = fold(q.trim());
  const matches = properties.filter((p) => fold(p.label).includes(term));
  const pick = (p: FilterProperty) => {
    picked.current = true;
    setOpen(false);
    setQ("");
    onPick(p);
  };
  const move = (from: HTMLElement, by: number) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = buttons.indexOf(from as HTMLButtonElement);
    buttons[Math.max(0, Math.min(buttons.length - 1, at + by))]?.focus();
  };
  return (
    <RadixPopover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) picked.current = false;
        else setQ("");
      }}
    >
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          aria-label={label}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "flex w-64 flex-col p-0")}
          // A pick opens its editor, which takes the keyboard; Esc returns it here.
          onCloseAutoFocus={(e) => {
            if (picked.current) e.preventDefault();
          }}
        >
          <div className="border-b border-line p-2">
            <input
              type="search"
              aria-label="Search properties"
              placeholder="Search properties"
              value={q}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  list.current?.querySelector<HTMLButtonElement>("button")?.focus();
                } else if (e.key === "Enter" && matches[0]) {
                  e.preventDefault();
                  pick(matches[0]);
                }
              }}
              className="h-8 w-full rounded-md border border-line-strong bg-paper px-2.5 text-sm text-ink outline-none placeholder:text-faint focus-visible:border-cta focus-visible:shadow-focus max-sm:text-[16px] [&::-webkit-search-cancel-button]:appearance-none"
            />
          </div>
          <ul ref={list} className="scroll-quiet max-h-72 overflow-y-auto p-1">
            {matches.map((p) => (
              <li key={p.key}>
                <button
                  type="button"
                  onClick={() => pick(p)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      move(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
                    }
                  }}
                  className="flex min-h-8 w-full items-center rounded-md px-2 py-1.5 text-left text-sm text-ink outline-none hover:bg-surface focus-visible:bg-surface"
                >
                  {p.label}
                </button>
              </li>
            ))}
            {matches.length === 0 ? <li className="px-2 py-1.5 text-sm text-muted">No properties match</li> : null}
          </ul>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

/** One More chip: what it filters, opening its editor; a new one opens at once and applies once it's whole. */
function ConditionChip({
  property,
  condition,
  whole,
  choices,
  startOpen,
  onApply,
  onRemove,
  onDiscard,
}: {
  property: FilterProperty;
  /** The condition as applied, or the draft being written. */
  condition: Condition;
  whole: boolean;
  choices: FilterChoices;
  startOpen: boolean;
  onApply: (condition: Condition) => void;
  onRemove: () => void;
  onDiscard: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [editing, setEditing] = useState(condition);
  const content = useRef<HTMLDivElement>(null);
  const shown = open ? editing : condition;
  const summary = whole ? describeCondition(condition, property, choices) : null;
  return (
    <RadixPopover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setEditing(condition);
        else if (!whole) onDiscard();
      }}
    >
      <RadixPopover.Trigger className={clsx(pill, whole ? blue : plain)}>
        <span className="truncate">{summary ? `${property.label}: ${summary}` : property.label}</span>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          ref={content}
          aria-label={property.label}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "w-72 p-3")}
          onOpenAutoFocus={(e) => focusValue(content.current, e)}
        >
          <p className="mb-2 text-sm font-medium text-ink">{property.label}</p>
          <ConditionEditor
            property={property}
            condition={shown}
            choices={choices}
            onChange={(next) => {
              setEditing(next);
              const kept = normalizeCondition(next, [property]);
              if (kept) onApply(kept);
            }}
          />
          <div className="mt-3 flex justify-end border-t border-line pt-2">
            <Button variant="ghost" size="sm" onClick={onRemove}>
              <Trash2 aria-hidden />
              Remove filter
            </Button>
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

/** The More chips and the More button, after the quick filters. */
export function MoreFilters({
  properties,
  conditions,
  onChange,
  choices,
}: {
  properties: readonly FilterProperty[];
  conditions: Condition[];
  onChange: (conditions: Condition[]) => void;
  choices: FilterChoices;
}) {
  const [draft, setDraft] = useState<Condition | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const byKey = new Map(properties.map((p) => [p.key, p]));
  // The draft sits after the applied chips with the key it keeps once applied, so its editor stays open.
  const chips = [...conditions.map((c) => ({ condition: c, whole: true })), ...(draft ? [{ condition: draft, whole: false }] : [])];
  const backToMore = () => window.requestAnimationFrame(() => more.current?.focus());
  return (
    <>
      {chips.map(({ condition, whole }, i) => {
        const property = byKey.get(condition.property);
        if (!property) return null;
        return (
          <ConditionChip
            key={i}
            property={property}
            condition={condition}
            whole={whole}
            choices={choices}
            startOpen={!whole}
            onApply={(kept) => {
              if (whole) onChange(conditions.map((c, at) => (at === i ? kept : c)));
              else {
                setDraft(null);
                onChange([...conditions, kept]);
              }
            }}
            onRemove={() => {
              if (whole) onChange(conditions.filter((_, at) => at !== i));
              else setDraft(null);
              backToMore();
            }}
            onDiscard={() => {
              setDraft(null);
              backToMore();
            }}
          />
        );
      })}
      <PropertyPicker
        label="Add a filter"
        properties={properties}
        onPick={(p) => setDraft({ property: p.key, op: DEFAULT_OP[p.type] })}
        trigger={
          <button ref={more} type="button" aria-label="More filters" className={clsx(pill, plain)} disabled={conditions.length >= 10}>
            <Plus aria-hidden />
            More
          </button>
        }
      />
    </>
  );
}

/** The groups, whole conditions only: what the address keeps. */
const wholeGroups = (groups: Condition[][], properties: readonly FilterProperty[]) =>
  groups.map((g) => g.map((c) => normalizeCondition(c, properties)).filter((c): c is Condition => c !== null)).filter((g) => g.length);

/** Save as segment, for Advanced filters: why the list's filters can't be kept (null if they can), and keeping them. */
export interface KeepAsSegment {
  why: string | null;
  /** What the segment won't keep, said beside its name: the list's search. */
  note: string | null;
  /** Resolves with what went wrong, or null once saved. */
  save: (name: string) => Promise<string | null>;
}

/** Advanced filters: its button, with how many conditions apply, and its sheet of groups. */
export function AdvancedFilters({
  properties,
  groups,
  onChange,
  choices,
  keep,
}: {
  properties: readonly FilterProperty[];
  groups: Condition[][];
  onChange: (groups: Condition[][]) => void;
  choices: FilterChoices;
  /** Offers Save as segment, which keeps the list's filters as a segment from filters. */
  keep?: KeepAsSegment;
}) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  // The groups being written, with conditions not yet whole; the address has only the whole ones.
  const [local, setLocal] = useState<Condition[][]>(groups);
  const [sent, setSent] = useState(groupsParam(groups));
  const incoming = groupsParam(groups);
  if (incoming !== sent) {
    // Clear filters, Back or a link changed them: show those.
    setSent(incoming);
    setLocal(groups);
  }
  const byKey = new Map(properties.map((p) => [p.key, p]));
  // A condition on a property the list doesn't offer (an archived one) stays in the address, unshown and uncounted.
  const count = groups.reduce((n, g) => n + g.filter((c) => byKey.has(c.property)).length, 0);
  const headingId = useId();

  const update = (next: Condition[][]) => {
    setLocal(next);
    const whole = wholeGroups(next, properties);
    const param = groupsParam(whole);
    if (param !== sent) {
      setSent(param);
      onChange(whole);
    }
  };
  // With no groups, Group 1 waits for its first condition.
  const shown = local.length ? local : [[]];
  const at = (g: number, change: (group: Condition[]) => Condition[]) => update(shown.map((group, i) => (i === g ? change(group) : group)));
  // A group whose only conditions are hidden filters nothing and isn't drawn; it stays in the address, as they do.
  const drawn = shown.map((group, g) => ({ group, g })).filter(({ group }) => !group.length || group.some((c) => byKey.has(c.property)));
  // Clear all takes hidden conditions away too, so a list whose every group is hidden is never stuck.
  const held = groups.some((g) => g.length > 0);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setNaming(false);
        if (next) setLocal(groups);
      }}
      width={520}
      title="Advanced filters"
      description="Records that match any one group show. In a group, every condition must match."
      trigger={
        <button type="button" className={clsx(pill, count ? blue : plain)}>
          <SlidersHorizontal aria-hidden />
          {count ? `Advanced filters (${count})` : "Advanced filters"}
        </button>
      }
      footer={
        keep && naming ? (
          <SaveSegmentForm
            note={keep.note}
            onCancel={() => setNaming(false)}
            onSave={async (name) => {
              const failed = await keep.save(name);
              if (!failed) setNaming(false);
              return failed;
            }}
          />
        ) : held || keep ? (
          <>
            {held ? (
              <Button variant="ghost" size="sm" className={keep ? "mr-auto" : undefined} onClick={() => update([])}>
                Clear all
              </Button>
            ) : null}
            {keep ? (
              keep.why ? (
                // Disabled, it says why on hover or focus.
                <Tip label={keep.why} side="top">
                  <span tabIndex={0} className="inline-flex rounded-md">
                    <Button variant="secondary" size="sm" disabled>
                      Save as segment
                    </Button>
                  </span>
                </Tip>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setNaming(true)}>
                  Save as segment
                </Button>
              )
            ) : null}
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        {drawn.length === 0 ? <p className="text-sm text-muted">The conditions here are on archived properties and filter nothing.</p> : null}
        {drawn.map(({ group, g }, n) => (
          <div key={g} className="flex flex-col gap-3">
            {n > 0 ? (
              <div className="flex items-center gap-3 text-xs font-medium text-muted" aria-hidden={false}>
                <span className="h-px flex-1 bg-line" />
                <span>or</span>
                <span className="h-px flex-1 bg-line" />
              </div>
            ) : null}
            <section aria-labelledby={`${headingId}-${g}`} className="rounded-lg border border-line bg-paper p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 id={`${headingId}-${g}`} className="text-sm font-semibold text-ink">
                  Group {n + 1}
                </h3>
                {group.length || drawn.length > 1 ? (
                  <Button variant="ghost" size="sm" aria-label={`Remove group ${n + 1}`} onClick={() => update(shown.filter((_, i) => i !== g))}>
                    <X aria-hidden />
                    Remove group
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                {group.map((condition, c) => {
                  const property = byKey.get(condition.property);
                  if (!property) return null;
                  const first = group.findIndex((x) => byKey.has(x.property)) === c;
                  return (
                    <div key={c} className="flex flex-col gap-2">
                      {first ? null : <p className="text-xs font-medium text-muted">and</p>}
                      <div className="rounded-md bg-surface/60 p-2.5">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-ink">{property.label}</p>
                          <button
                            type="button"
                            aria-label={`Remove ${property.label} condition`}
                            onClick={() => at(g, (list) => list.filter((_, i) => i !== c))}
                            className="inline-flex size-7 items-center justify-center rounded-md text-icon hover:bg-surface hover:text-ink"
                          >
                            <X aria-hidden className="size-4" />
                          </button>
                        </div>
                        <ConditionEditor property={property} condition={condition} choices={choices} onChange={(next) => at(g, (list) => list.map((x, i) => (i === c ? next : x)))} />
                      </div>
                    </div>
                  );
                })}
                <HiddenNote count={group.filter((c) => !byKey.has(c.property)).length} />
                {/* The address keeps at most 10 conditions a group, hidden ones too. */}
                {group.length < MAX_CONDITIONS ? (
                  <PropertyPicker
                    label="Add a condition"
                    properties={properties}
                    onPick={(p) => at(g, (list) => [...list, { property: p.key, op: DEFAULT_OP[p.type] }])}
                    trigger={
                      <Button variant="ghost" size="sm" className="self-start">
                        <Plus aria-hidden />
                        Add condition
                      </Button>
                    }
                  />
                ) : null}
              </div>
            </section>
          </div>
        ))}
        {shown.length < 5 ? (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => update([...shown, []])}>
            <Plus aria-hidden />
            Add group
          </Button>
        ) : null}
      </div>
    </Sheet>
  );
}

/** Save as segment's name, in the sheet's footer: Save segment keeps the filters under it. */
function SaveSegmentForm({ note, onCancel, onSave }: { note: string | null; onCancel: () => void; onSave: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorId = useId();
  const noteId = useId();
  const describedBy = [note ? noteId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const failed = await onSave(name);
    setBusy(false);
    setError(failed);
  };
  return (
    <form
      className="flex w-full flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            aria-label="Segment name"
            placeholder="Segment name"
            inputSize="sm"
            value={name}
            maxLength={80}
            autoFocus
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!name.trim()}>
          Save segment
        </Button>
      </div>
      {note ? (
        <p id={noteId} className="text-xs text-muted">
          {note}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** Conditions on archived properties take room in a group without filtering: said, so its cap of 10 is plain. */
function HiddenNote({ count }: { count: number }) {
  if (!count) return null;
  return (
    <p className="text-xs text-muted">
      {count === 1 ? "1 more condition is on an archived property and filters nothing." : `${count} more conditions are on archived properties and filter nothing.`}
    </p>
  );
}
