"use client";

import { CUSTOM_PROPERTY_TYPES, customName, importFields, type ColumnChoice, type LeftOut } from "@spector/core";
import { clsx } from "clsx";
import { ChevronRight, Search } from "lucide-react";
import { useId, useState } from "react";
import type { HubspotSetup } from "@/server/crm/hubspot-setup";
import { Checkbox, Input, Radios, Select } from "../ui";
import { chooseFor, type KindPlan, type KindView, type Plan, type PlanRow, type StageChoice } from "./hubspot-plan";

/*
 * What comes in from HubSpot: which records, by their stage there; and which of their properties, in three groups. A
 * row stays in its group as it's ticked and changed, so nothing moves under the pointer.
 */

const NEW = "__new";
const KIND_WORDS = { companies: "Companies", contacts: "Contacts" } as const;
const STAGES: { value: StageChoice; label: string }[] = [
  { value: "lead", label: "Lead" },
  { value: "client", label: "Client" },
  { value: "former", label: "Former client" },
  { value: "out", label: "Leave out" },
];
const LEFT_OUT: Record<Exclude<LeftOut, "rare">, string> = {
  empty: "Empty on every record looked at",
  calculated: "HubSpot works this out itself",
  bookkeeping: "HubSpot's own record-keeping",
  no_permission: "Only an owner or admin can add a property",
  no_room: "The firm has 100 properties, the most it can keep",
};
const n = (value: number) => value.toLocaleString("en-US");

export function HubspotChoose({
  setup,
  plan,
  views,
  onPlan,
  onMatch,
  onOnMatch,
  disabled,
}: {
  setup: HubspotSetup;
  plan: Plan;
  views: Record<"companies" | "contacts", KindView>;
  onPlan: (next: (plan: Plan) => Plan) => void;
  onMatch: string;
  onOnMatch: (value: string) => void;
  disabled: boolean;
}) {
  const change = (kind: "companies" | "contacts", to: (p: KindPlan) => KindPlan) => onPlan((p) => ({ ...p, [kind]: to(p[kind]) }));
  return (
    // While it's being read and checked, nothing here can be changed under it.
    <fieldset disabled={disabled} className={clsx("flex min-w-0 flex-col gap-8", disabled && "pointer-events-none opacity-60")}>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">What to bring in</h2>
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {(["companies", "contacts"] as const).map((kind) => {
            const { total } = setup.looks[kind];
            const here = setup.here[kind];
            return (
              <li key={kind}>
                <label className={clsx("flex items-center gap-3 px-3 py-3", total ? "cursor-pointer" : "cursor-not-allowed")}>
                  <Checkbox checked={plan[kind].on} disabled={!total} onCheckedChange={(on) => change(kind, (p) => ({ ...p, on: on === true }))} />
                  <span className="text-sm font-medium whitespace-nowrap text-ink">
                    {KIND_WORDS[kind]} <span className="font-normal text-muted tabular-nums">{n(total)}</span>
                    {here ? <span className="block font-normal text-muted tabular-nums">{n(here)} already in Spector</span> : null}
                  </span>
                  <span className="ml-auto text-right text-sm text-muted">{plan[kind].object === "client" ? "become clients" : "become people, each at their client"}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {plan.contacts.on ? (
          <Radios
            aria-label="What contacts become"
            className="mt-1"
            value={plan.contacts.object}
            onValueChange={(object) => change("contacts", (p) => ({ ...p, object: object === "client" ? "client" : "person", edits: {} }))}
            options={[
              { value: "person", label: "Contacts are people at your clients", hint: "Each one joins the client their company becomes." },
              { value: "client", label: "Contacts are your clients", hint: "One client for each contact, for a firm whose clients are individuals." },
            ]}
          />
        ) : null}
      </section>

      {(["companies", "contacts"] as const).map((kind) =>
        plan[kind].on ? <Kind key={`${kind}-${plan[kind].object}`} setup={setup} view={views[kind]} plan={plan[kind]} onChange={(to) => change(kind, to)} /> : null,
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">When someone is already in Spector</h2>
        <Radios
          aria-label="When someone is already in Spector"
          value={onMatch}
          onValueChange={onOnMatch}
          options={[
            { value: "fill", label: "Fill in what's empty", hint: "Everything in Spector stays. The check shows what HubSpot has differently." },
            { value: "skip", label: "Leave them as they are" },
            { value: "update", label: "Use HubSpot's values", hint: "Replaces what's in Spector wherever HubSpot has a value." },
          ]}
        />
      </section>
    </fieldset>
  );
}

function Kind({ setup, view, plan, onChange }: { setup: HubspotSetup; view: KindView; plan: KindPlan; onChange: (to: (p: KindPlan) => KindPlan) => void }) {
  const { kind } = view;
  const { stages, looked } = setup.looks[kind];
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const words = query.trim().toLowerCase();
  // A new client's type isn't a question: a contact is a person.
  const rows = view.rows.filter((r) => r.suggested.column.to !== "kind");
  const found = rows.filter((r) => !words || r.suggested.column.header.toLowerCase().includes(words));
  const groups = {
    have: found.filter((r) => r.suggested.leftOut === null && r.suggested.choice.to === "property"),
    fresh: found.filter((r) => r.suggested.leftOut === null && r.suggested.choice.to === "new"),
    left: found.filter((r) => r.suggested.leftOut !== null),
  };
  const leftId = useId();
  const row = (r: PlanRow) => (
    <Property
      key={r.suggested.column.header}
      setup={setup}
      view={view}
      row={r}
      looked={looked.length}
      whole={setup.looks[kind].total <= looked.length}
      onToggle={(on) => onChange((p) => ({ ...p, edits: { ...p.edits, [r.suggested.column.header]: { ...p.edits[r.suggested.column.header], on } } }))}
      onChoose={(choice) => onChange((p) => chooseFor(view, p, r.suggested.column.header, choice))}
    />
  );
  const showLeft = open || words !== "";
  return (
    <section aria-label={KIND_WORDS[kind]} className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">{KIND_WORDS[kind]}</h2>
        <h3 className="text-sm font-medium text-ink">{view.object === "client" ? "Which ones, and what they are in Spector" : "Which ones"}</h3>
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {stages.map((s) => {
            const value = plan.stages[s.value] ?? "lead";
            const set = (to: string) => onChange((p) => ({ ...p, stages: { ...p.stages, [s.value]: to as StageChoice } }));
            return (
              <li key={s.value} className="flex items-center gap-3 px-3 py-2">
                <span className={clsx("min-w-0 flex-1 truncate text-sm", value === "out" ? "text-muted" : "text-ink")}>
                  {s.label} <span className="text-muted tabular-nums">{n(s.count)}</span>
                </span>
                <Select
                  className="w-40! shrink-0"
                  aria-label={`${s.label} ${kind}`}
                  value={view.object === "client" || value === "out" ? value : "in"}
                  onValueChange={(v) => set(v === "in" ? "lead" : v)}
                  options={view.object === "client" ? STAGES : [{ value: "in", label: "Bring in" }, STAGES.at(-1)!]}
                />
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="mr-auto text-sm font-medium text-ink">Their details</h3>
          <Input
            type="search"
            className="max-w-60"
            leading={<Search aria-hidden className="size-4 text-icon" />}
            aria-label={`Find one of the details on ${kind}`}
            placeholder="Find a detail"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {found.length === 0 ? <p className="text-sm text-muted">Nothing in HubSpot is called “{query.trim()}”.</p> : null}
        <Group title="Your properties" rows={groups.have}>
          {row}
        </Group>
        <Group title="New properties" rows={groups.fresh}>
          {row}
        </Group>
        {groups.left.length ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={showLeft}
              aria-controls={leftId}
              onClick={() => setOpen(!open)}
              className="flex w-fit cursor-pointer items-center gap-1.5 rounded-sm text-sm text-ink-2 hover:text-ink"
            >
              <ChevronRight aria-hidden className={clsx("size-4 text-icon transition-transform duration-[var(--dur-fast)]", showLeft && "rotate-90")} />
              Left out <span className="text-muted tabular-nums">{n(groups.left.length)}</span>
            </button>
            {showLeft ? (
              <ul id={leftId} className="flex flex-col divide-y divide-line rounded-md border border-line">
                {groups.left.map(row)}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Group({ title, rows, children }: { title: string; rows: readonly PlanRow[]; children: (row: PlanRow) => React.ReactNode }) {
  if (!rows.length) return null;
  const on = rows.filter((r) => r.on).length;
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm text-ink-2">
        {title} <span className="text-muted tabular-nums">{on === rows.length ? n(on) : `${n(on)} of ${n(rows.length)}`}</span>
      </h4>
      <ul className="flex flex-col divide-y divide-line rounded-md border border-line">{rows.map(children)}</ul>
    </div>
  );
}

function Property({
  setup,
  view,
  row,
  looked,
  whole,
  onToggle,
  onChoose,
}: {
  setup: HubspotSetup;
  view: KindView;
  row: PlanRow;
  /** How many records were looked at, and whether that's all there are. */
  looked: number;
  whole: boolean;
  onToggle: (on: boolean) => void;
  onChoose: (choice: ColumnChoice) => void;
}) {
  const { suggested, on, needed, choice } = row;
  const { column, filled, samples, leftOut } = suggested;
  const { object } = view;
  const defs = setup.defs[object];
  const fields = importFields(object, defs).filter((f) => f.key !== "client" && f.key !== "full_name");
  const archived = choice.to === "property" ? defs.find((d) => d.archived && customName(d.key) === choice.key) : undefined;
  const make = choice.to === "new" ? choice.make : null;
  const own = column.make;
  const why = leftOut && leftOut !== "rare" ? LEFT_OUT[leftOut] : null;
  const held = filled ? `On ${whole && filled === looked ? "every one" : `${n(filled)} of ${whole ? n(looked) : `the newest ${n(looked)}`}`}: ${samples.join(", ")}` : null;
  const labelId = useId();
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5" data-column={column.header}>
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr_220px]">
        <Checkbox
          aria-labelledby={labelId}
          checked={on}
          disabled={needed || choice.to === "nothing" || (choice.to === "new" && !setup.canMake)}
          onCheckedChange={(to) => onToggle(to === true)}
        />
        <div className="min-w-0">
          <p id={labelId} className={clsx("truncate text-sm font-medium", on ? "text-ink" : "text-ink-2")}>
            {column.header}
          </p>
          <p className="truncate text-xs text-muted">{[why, held].filter(Boolean).join(". ") || LEFT_OUT.empty}</p>
        </div>
        <Select
          className="col-start-2 sm:col-start-3"
          aria-label={`Where ${column.header} goes`}
          placeholder="Choose a property"
          value={choice.to === "property" ? choice.key : make && setup.canMake ? NEW : undefined}
          onValueChange={(v) => onChoose(v === NEW ? { to: "new", make: own! } : { to: "property", key: v })}
          options={[
            ...(own && setup.canMake ? [{ value: NEW, label: "New property" }] : []),
            ...(archived ? [{ value: customName(archived.key), label: archived.label, hint: "Archived. It comes back with these." }] : []),
            ...fields.map((f) => {
              const from = view.rows.find((r) => r.on && r !== row && r.choice.to === "property" && r.choice.key === f.key);
              return { value: f.key, label: f.label, ...(from ? { hint: `From “${from.suggested.column.header}”`, disabled: from.needed } : {}) };
            }),
          ]}
          disabled={needed}
        />
      </div>
      {on && make && own ? (
        <div className="ml-7 flex flex-wrap items-center gap-2">
          <Input
            className="max-w-72 flex-1"
            aria-label={`Name in Spector for ${column.header}`}
            maxLength={80}
            value={make.label}
            onChange={(e) => onChoose({ to: "new", make: { ...make, label: e.target.value } })}
          />
          {own.type === "text" ? (
            <span className="text-xs text-muted">{column.several ? "Text. HubSpot keeps several choices here, and Spector keeps one" : "Text"}</span>
          ) : (
            <Select
              className="w-32!"
              aria-label={`Type in Spector for ${column.header}`}
              value={make.type}
              onValueChange={(type) => onChoose({ to: "new", make: type === "text" ? { ...make, type: "text", options: [] } : { ...own, label: make.label } })}
              options={CUSTOM_PROPERTY_TYPES.filter((t) => t.value === own.type || t.value === "text").map((t) => ({ value: t.value, label: t.label }))}
            />
          )}
        </div>
      ) : null}
    </li>
  );
}
