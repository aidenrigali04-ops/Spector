"use client";

import {
  changedAgo,
  CONFLICTS_STATUSES,
  CONTACT_ROLES,
  ENGAGEMENT_STATUSES,
  exactTime,
  FEE_TERMS,
  relativeTime,
  type ClientStatus,
  type EditableObject,
  type Checked,
  type PropertyValue,
} from "@spector/core";
import { clsx } from "clsx";
import { Check, History, Pencil, TriangleAlert } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { ChangeSource, PropertyChange } from "@/app/api/crm/history/route";
import type { Option } from "@/server/crm/clients";
import { Badge, Button, IconButton, Popover, Skeleton, Spinner, Tip } from "../ui";
import { EmptyCell, PersonCell, STATUS_LABELS, StatusCell } from "./cells";
import { useRow } from "./index-table";
import { ChoiceEditor, RolesEditor, TextEditor, useInlineSave, type ChoiceOption, type InlineSave } from "./inline-edit";
import { Consent, dateOnly, PersonValue, ROLE_LABEL } from "./record-parts";

/*
 * The properties a person edits on a client, a person or a matter, as HubSpot lists them in a record's
 * About: each with its label, the field it edits in, and how its value reads. A property edits
 * where it is, in the record and in the index, and keeps a history of who changed it.
 */

export type PropertyInput = "text" | "email" | "phone" | "textarea" | "choice" | "member" | "date" | "consent" | "roles" | "number" | "money";

export interface PropertyDef {
  key: string;
  label: string;
  input: PropertyInput;
  /** A choice's options, in the order they're offered. An archived one is shown, and offered only where it's the value. */
  options?: { value: string; label: string; archived?: boolean }[];
  /** What an empty value reads as, when not a plain dash. */
  empty?: string;
  /** What the firm says the property is for: one of its own. */
  description?: string;
  /** How a value is checked before it's sent, for one of the firm's own; a built-in one has its rules in core. */
  check?: (value: unknown) => Checked;
}

/** An editor's "no value": nothing a value can be, built-in or a firm's option (those start with a letter or digit). */
export const NO_VALUE = "__none__";

const STATUS_OPTIONS = (["lead", "client", "former"] as const).map((s) => ({ value: s, label: STATUS_LABELS[s] }));
const CONSENT_OPTIONS = [
  { value: "true", label: "Allowed" },
  { value: "false", label: "Declined" },
  { value: NONE(), label: "Not on file" },
];
const ROLE_OPTIONS = CONTACT_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }));

function NONE() {
  return NO_VALUE;
}

const MONEY = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 });

/** A number or an amount as it reads: "1,250", "$1,250.50". Something else kept there reads as it is. */
const amount = (def: PropertyDef, value: PropertyValue) =>
  typeof value === "number" ? (def.input === "money" ? MONEY : NUMBER).format(value) : String(value);

export const PROPERTIES: Record<EditableObject, PropertyDef[]> = {
  client: [
    { key: "name", label: "Name", input: "text" },
    { key: "status", label: "Status", input: "choice", options: STATUS_OPTIONS },
    { key: "responsible_id", label: "Responsible attorney", input: "member", empty: "Unassigned" },
    { key: "originating_id", label: "Originating attorney", input: "member", empty: "No one" },
    { key: "practice_area", label: "Practice area", input: "text" },
    { key: "client_since", label: "Client since", input: "date" },
    { key: "email", label: "Email", input: "email" },
    { key: "phone", label: "Phone", input: "phone" },
    { key: "domain", label: "Website", input: "text" },
    { key: "source", label: "Source", input: "text" },
    { key: "industry", label: "Industry", input: "text" },
    { key: "address", label: "Address", input: "textarea" },
    { key: "ai_consent", label: "AI use", input: "consent", options: CONSENT_OPTIONS },
  ],
  matter: [
    { key: "name", label: "Name", input: "text" },
    { key: "number", label: "Number", input: "text" },
    { key: "practice_area", label: "Practice area", input: "text" },
    { key: "jurisdiction", label: "Jurisdiction", input: "text" },
    { key: "fee_terms", label: "Fee terms", input: "choice", options: [...FEE_TERMS, { value: NONE(), label: "Not set" }] },
    { key: "lead_id", label: "Lead attorney", input: "member", empty: "Unassigned" },
    { key: "originating_id", label: "Originating attorney", input: "member", empty: "No one" },
    { key: "engagement_status", label: "Engagement", input: "choice", options: ENGAGEMENT_STATUSES },
    // Set from the Conflicts card, by its buttons; listed here for its history.
    { key: "conflicts_status", label: "Conflicts", input: "choice", options: CONFLICTS_STATUSES },
  ],
  person: [
    { key: "first_name", label: "First name", input: "text" },
    { key: "last_name", label: "Last name", input: "text" },
    { key: "email", label: "Email", input: "email" },
    { key: "phone", label: "Phone", input: "phone" },
    { key: "title", label: "Job title", input: "text" },
    { key: "company", label: "Company", input: "text" },
    { key: "client_roles", label: "Contact roles", input: "roles", options: ROLE_OPTIONS },
  ],
};

export const propertyDef = (object: EditableObject, key: string): PropertyDef => {
  const def = PROPERTIES[object].find((d) => d.key === key);
  if (!def) throw new Error(`No ${object} property ${key}`);
  return def;
};

/** Who and what can be picked, and the names of people already picked who may not be on the list. */
export interface PropertyChoices {
  attorneys: Option[];
  practices: string[];
  /** Names for member ids not among `attorneys`: someone who left the firm is still on the record. */
  names?: Record<string, string | null>;
}

const SOURCE_LABEL: Record<Exclude<ChangeSource, "app">, string> = { import: "Import", merge: "Merge", ai: "AI", system: "System" };

/** A shown value in words, for notes and history: "Former", "Rachel Lee", "Mar 15, 2021". */
export function valueText(def: PropertyDef, value: PropertyValue, choices: PropertyChoices): string {
  if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return "Empty";
  switch (def.input) {
    case "choice":
    case "consent":
      return def.options?.find((o) => o.value === String(value))?.label ?? String(value);
    case "member":
      return memberName(String(value), choices) ?? "Former member";
    case "date":
      return dateOnly(String(value));
    case "number":
    case "money":
      return amount(def, value);
    case "roles":
      return (value as string[]).map((r) => ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r).join(", ");
    default: {
      const text = String(value).replace(/\s+/g, " ");
      return text.length > 60 ? `${text.slice(0, 59)}…` : text;
    }
  }
}

const memberName = (id: string, choices: PropertyChoices) => choices.attorneys.find((a) => a.value === id)?.label ?? choices.names?.[id] ?? null;

/** A value as the record shows it. `compact` is the index's cell. */
export function PropertyDisplay({ def, value, choices, compact }: { def: PropertyDef; value: PropertyValue; choices: PropertyChoices; compact?: boolean }) {
  if (def.key === "status" && typeof value === "string") return <StatusCell status={value as ClientStatus} />;
  switch (def.input) {
    case "member": {
      const name = value ? (memberName(String(value), choices) ?? "Former member") : null;
      return compact ? <PersonCell name={name} /> : <PersonValue name={name} empty={def.empty === "Unassigned" ? "Unassigned" : undefined} />;
    }
    case "consent":
      return <Consent value={typeof value === "boolean" ? value : null} />;
    case "choice":
      return value === null || value === undefined ? <EmptyCell /> : <>{def.options?.find((o) => o.value === String(value))?.label ?? String(value)}</>;
    case "date":
      return value ? <>{dateOnly(String(value))}</> : <EmptyCell />;
    case "number":
    case "money":
      return value === null || value === undefined || value === "" ? <EmptyCell /> : <span className="tabular-nums">{amount(def, value)}</span>;
    case "roles":
      return Array.isArray(value) && value.length ? (
        <span className="flex flex-wrap gap-1">
          {value.map((r) => (
            <Badge key={r}>{ROLE_LABEL[r as keyof typeof ROLE_LABEL] ?? r}</Badge>
          ))}
        </span>
      ) : (
        <EmptyCell />
      );
    case "textarea":
      return value ? <span className="whitespace-pre-line">{String(value)}</span> : <EmptyCell />;
    default:
      return value ? <>{String(value)}</> : <EmptyCell />;
  }
}

/* ───────────────────────────── the editor for each kind of property ───────────────────────────── */

const encode = (value: PropertyValue) => (value === null || value === undefined ? NONE() : String(value));
const decode = (def: PropertyDef, value: string): PropertyValue =>
  value === NONE() ? null : def.input === "consent" ? value === "true" : value;

function choiceOptions(def: PropertyDef, choices: PropertyChoices, current: PropertyValue): ChoiceOption[] {
  if (def.input !== "member") {
    // A record still holding an archived option keeps it in the list, marked, so the list says why it's there.
    return (def.options ?? [])
      .filter((o) => !o.archived || o.value === encode(current))
      .map((o) =>
        o.archived
          ? {
              value: o.value,
              label: (
                <>
                  {o.label} <span className="text-xs text-muted">Archived</span>
                </>
              ),
            }
          : o,
      );
  }
  const people = choices.attorneys.map((a) => ({ value: a.value, label: <PersonValue name={a.label} /> }));
  // Someone no longer on the list (they left the firm) stays visible while they're the value.
  if (typeof current === "string" && !choices.attorneys.some((a) => a.value === current)) {
    people.push({ value: current, label: <PersonValue name={memberName(current, choices) ?? "Former member"} /> });
  }
  return [{ value: NONE(), label: <span className="text-muted">{def.empty ?? "No one"}</span> }, ...people];
}

const TEXT_TYPE: Partial<Record<PropertyInput, "text" | "email" | "tel" | "date">> = { email: "email", phone: "tel", date: "date" };

function PropertyEditor({
  def,
  inline,
  choices,
  compact,
  inputClassName,
}: {
  def: PropertyDef;
  inline: InlineSave;
  choices: PropertyChoices;
  compact?: boolean;
  inputClassName?: string;
}) {
  const listId = useId();
  switch (def.input) {
    case "choice":
    case "member":
    case "consent":
      return (
        <ChoiceEditor
          label={def.label}
          value={encode(inline.shown)}
          options={choiceOptions(def, choices, inline.shown)}
          onPick={(v) => inline.save(decode(def, v), true)}
          onCancel={inline.cancel}
          className={compact ? "h-7 w-full" : "-mx-1 min-h-6 flex-1 bg-surface px-1 py-0.5"}
        >
          <PropertyDisplay def={def} value={inline.shown} choices={choices} compact={compact} />
        </ChoiceEditor>
      );
    case "roles":
      return (
        <RolesEditor
          label={def.label}
          initial={Array.isArray(inline.draft) ? inline.draft : []}
          options={def.options ?? []}
          onSave={(roles, refocus) => inline.save(roles, refocus)}
          onCancel={inline.cancel}
        />
      );
    default: {
      const suggest = def.key === "practice_area" && choices.practices.length > 0;
      return (
        <>
          <TextEditor
            label={def.label}
            initial={inline.draft === null || inline.draft === undefined ? "" : def.input === "money" && typeof inline.draft === "number" ? inline.draft.toFixed(2) : String(inline.draft)}
            type={TEXT_TYPE[def.input] ?? "text"}
            multiline={def.input === "textarea"}
            list={suggest ? listId : undefined}
            error={inline.error}
            onSave={(draft, refocus) => inline.save(draft, refocus)}
            onCancel={inline.cancel}
            // In the About, a field is a little taller than the value it replaces: it overlaps, so nothing below moves.
            className={clsx("flex-1", !compact && def.input !== "textarea" && "-my-0.5")}
            inputClassName={clsx("w-full", inputClassName)}
          />
          {suggest ? (
            <datalist id={listId}>
              {choices.practices.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          ) : null}
        </>
      );
    }
  }
}

/* ───────────────────────────── how a save went ───────────────────────────── */

/** Spinner while saving, a check for a moment once saved. */
export function SaveMark({ state, className }: { state: InlineSave["state"]; className?: string }) {
  if (state === "saving") return <Spinner className={clsx("size-3 shrink-0 text-icon", className)} />;
  if (state === "saved") return <Check aria-hidden className={clsx("size-3.5 shrink-0 text-ok animate-fade", className)} />;
  return null;
}

const AnnounceContext = createContext<(text: string) => void>(() => {});

/** One place on a record where screen readers hear that a property saved. */
export function RecordAnnouncer({ children }: { children: React.ReactNode }) {
  const [text, setText] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const announce = useCallback((next: string) => {
    // Emptied first, so the same words twice are still read twice.
    setText("");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setText(next), 50);
  }, []);
  return (
    <AnnounceContext value={announce}>
      {children}
      <p role="status" className="sr-only">
        {text}
      </p>
    </AnnounceContext>
  );
}

/** Says something to the record's screen reader: "Moved to Conflicts". */
export function useAnnounce() {
  return useContext(AnnounceContext);
}

/** Says a save went through, where the record's screen reader hears it. */
export function useAnnounceSaved(state: InlineSave["state"], label: string) {
  const announce = useContext(AnnounceContext);
  useEffect(() => {
    if (state === "saved") announce(`Saved ${label}`);
  }, [state, label, announce]);
}

/** What went wrong, and what to do about it: Retry; or, when someone saved first, Use mine or Keep theirs. */
export function SaveNote({ inline, def, choices, timeZone, className }: { inline: InlineSave; def: PropertyDef; choices: PropertyChoices; timeZone: string; className?: string }) {
  if (inline.state === "failed" && inline.failure) {
    return (
      <div role="alert" className={clsx("flex flex-wrap items-center gap-x-2 text-xs text-danger", className)}>
        <span>{inline.failure.message}</span>
        {inline.failure.retry ? (
          <Button variant="link" size="sm" className="text-xs" onClick={inline.retry}>
            Retry
          </Button>
        ) : null}
      </div>
    );
  }
  if (inline.state === "changed" && inline.changed) {
    const { by, at, seen, mine } = inline.changed;
    const when = at ? ` ${changedAgo(new Date(at), new Date(seen), timeZone)}` : "";
    return (
      <div role="alert" className={clsx("rounded-md border border-line bg-surface px-2.5 py-2 text-xs", className)}>
        <p className="font-medium text-ink">{by ? `${by} changed ${def.label}${when}.` : `${def.label} was changed${when} by someone else.`}</p>
        <p className="mt-0.5 text-muted">{mine === null ? "Your change wasn't saved." : `Your change, ${valueText(def, mine, choices)}, wasn't saved.`}</p>
        <div className="mt-2 flex gap-1.5">
          <Button size="xs" onClick={inline.saveMine}>
            Use mine
          </Button>
          <Button size="xs" variant="ghost" onClick={inline.keepTheirs}>
            Keep theirs
          </Button>
        </div>
      </div>
    );
  }
  return null;
}

/* ───────────────────────────── history ───────────────────────────── */

type HistoryLoad = { state: "loading" } | { state: "failed" } | { state: "ready"; changes: PropertyChange[]; now: string };

/** A clock beside the property: who changed it, from what to what, newest first. */
export function PropertyHistory({
  object,
  id,
  def,
  choices,
  timeZone,
  className,
}: {
  object: EditableObject;
  id: string;
  def: PropertyDef;
  choices: PropertyChoices;
  timeZone: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<HistoryLoad>({ state: "loading" });
  const asked = useRef(0);
  const title = `${def.label} history`;

  const read = async () => {
    const ask = ++asked.current;
    setLoad({ state: "loading" });
    try {
      const params = new URLSearchParams({ object, id, property: def.key });
      const res = await fetch(`/api/crm/history?${params}`, { cache: "no-store", headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`The history answered ${res.status}`);
      const { changes } = (await res.json()) as { changes: PropertyChange[] };
      if (ask === asked.current) setLoad({ state: "ready", changes, now: new Date().toISOString() });
    } catch {
      if (ask === asked.current) setLoad({ state: "failed" });
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void read();
      }}
      label={title}
      align="end"
      className="w-80 max-w-[calc(100vw-1rem)]"
      trigger={
        <IconButton label={title} size="xs" className={className}>
          <History aria-hidden />
        </IconButton>
      }
    >
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <div className="mt-2">
        {load.state === "loading" ? (
          <div aria-busy="true" className="flex flex-col gap-2 py-1">
            <span role="status" className="sr-only">
              Loading
            </span>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        ) : load.state === "failed" ? (
          <div role="alert" className="flex flex-col items-start gap-2 py-1">
            <p className="text-sm text-ink">Couldn&apos;t load the history.</p>
            <Button size="sm" onClick={() => void read()}>
              Try again
            </Button>
          </div>
        ) : load.changes.length ? (
          <ol className="scroll-quiet -mx-1 flex max-h-72 flex-col overflow-y-auto px-1">
            {load.changes.map((c, i) => (
              <li key={`${c.at}:${i}`} className="border-b border-line py-2 last:border-0">
                <p className="text-sm break-words text-ink">
                  {valueText(def, c.from, choices)} → {valueText(def, c.to, choices)}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  {c.source !== "app" ? <Badge>{SOURCE_LABEL[c.source]}</Badge> : null}
                  {c.by ? <span className="text-ink-2">{c.by}</span> : null}
                  <Tip label={exactTime(new Date(c.at), timeZone)} side="top">
                    <time dateTime={c.at} className="cursor-default">
                      {relativeTime(new Date(c.at), new Date(load.now), timeZone)}
                    </time>
                  </Tip>
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-1 text-sm text-muted">No changes since this {object} was added.</p>
        )}
      </div>
    </Popover>
  );
}

/* ───────────────────────────── in a record ───────────────────────────── */

/** Tools that show on hover and to the keyboard; always on screens without hover. */
export const ON_HOVER = "opacity-0 group-hover/prop:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100";

/**
 * A property in a record's About: its label, and its value, which edits where it is. A pencil and
 * a clock show on hover: edit, and the property's history.
 */
export function EditableProperty({
  object,
  id,
  def,
  value,
  choices,
  timeZone,
  onSaved,
  note,
}: {
  object: EditableObject;
  id: string;
  def: PropertyDef;
  value: PropertyValue;
  choices: PropertyChoices;
  timeZone: string;
  onSaved?: () => void;
  /** Something about the value as it's saved, under it. */
  note?: React.ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const inline = useInlineSave({ object, id, property: def.key, value, trigger, onSaved, check: def.check });
  const editing = inline.state === "editing";
  useAnnounceSaved(inline.state, def.label);
  const trouble = inline.state === "failed" || inline.state === "changed";
  return (
    <div className="group/prop min-w-0">
      <dt className="text-xs text-muted">{def.label}</dt>
      <dd className="mt-0.5 flex min-h-6 min-w-0 items-start gap-0.5 text-sm text-ink">
        {editing ? (
          <PropertyEditor def={def} inline={inline} choices={choices} />
        ) : (
          <>
            {/* A click on the value edits it too; the pencil is the way in from the keyboard. */}
            <div onClick={inline.start} className="-mx-1 flex min-w-0 flex-1 cursor-pointer items-center rounded-sm px-1 py-0.5 [overflow-wrap:anywhere] transition-colors group-hover/prop:bg-surface">
              <PropertyDisplay def={def} value={inline.shown} choices={choices} />
            </div>
            <SaveMark state={inline.state} className="mt-1.5" />
            <IconButton ref={trigger} label={`Edit ${def.label}`} size="xs" onClick={inline.start} className={ON_HOVER}>
              <Pencil aria-hidden />
            </IconButton>
            <PropertyHistory object={object} id={id} def={def} choices={choices} timeZone={timeZone} className={ON_HOVER} />
          </>
        )}
      </dd>
      {/* What went wrong with the property belongs to it: a second description under its value. */}
      {trouble ? (
        <dd className="mt-1.5">
          <SaveNote inline={inline} def={def} choices={choices} timeZone={timeZone} />
        </dd>
      ) : note && !editing && JSON.stringify(inline.shown) === JSON.stringify(value) ? (
        <dd className="mt-1">{note}</dd>
      ) : null}
    </div>
  );
}

/** A property as it is, on a record that can't be changed now: a deleted client's, until it's restored. */
export function ReadOnlyProperty({ def, value, choices }: { def: PropertyDef; value: PropertyValue; choices: PropertyChoices }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{def.label}</dt>
      <dd className="mt-0.5 flex min-h-6 min-w-0 items-center py-0.5 text-sm text-ink [overflow-wrap:anywhere]">
        <PropertyDisplay def={def} value={value} choices={choices} />
      </dd>
    </div>
  );
}

/* ───────────────────────────── in the index ───────────────────────────── */

/**
 * A cell that edits in place. The pencil shows on the cell's hover, and on the keyboard's row. Saved, the row
 * stays where it is, whatever the sort, until the list is read again; screen readers hear how it went.
 */
export function EditableCell({
  object,
  id,
  rowName,
  def,
  value,
  choices,
  timeZone,
  extra,
}: {
  object: EditableObject;
  id: string;
  /** The record's name, so each pencil says whose property it edits. */
  rowName: string;
  def: PropertyDef;
  value: PropertyValue;
  choices: PropertyChoices;
  timeZone: string;
  /** Another tool for the value, like Copy. */
  extra?: (shown: PropertyValue) => React.ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const inline = useInlineSave({ object, id, property: def.key, value, trigger, check: def.check });
  const { active, announce } = useRow();
  const trouble = inline.state === "failed" || inline.state === "changed";

  // What went wrong opens beside the cell as it happens: the person just made this change.
  const [noteOpen, setNoteOpen] = useState(false);
  const [seenState, setSeenState] = useState(inline.state);
  if (seenState !== inline.state) {
    setSeenState(inline.state);
    if (trouble) setNoteOpen(true);
  }

  useEffect(() => {
    if (inline.state === "saved") announce(`Saved ${def.label}`);
    else if (inline.state === "failed") announce(`Couldn't save ${def.label}`);
    else if (inline.state === "changed") announce(`${def.label} was changed by someone else`);
  }, [inline.state, announce, def.label]);

  if (inline.state === "editing") {
    return <PropertyEditor def={def} inline={inline} choices={choices} compact inputClassName="h-7" />;
  }
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1 truncate">
        <PropertyDisplay def={def} value={inline.shown} choices={choices} compact />
      </span>
      <SaveMark state={inline.state} />
      {trouble ? (
        <Popover
          open={noteOpen}
          onOpenChange={setNoteOpen}
          label={inline.state === "failed" ? "Couldn't save" : "Changed by someone else"}
          className="w-72"
          trigger={
            <IconButton label={inline.state === "failed" ? `Couldn't save ${def.label}` : `${def.label} was changed by someone else`} size="xs" className="text-warn!">
              <TriangleAlert aria-hidden />
            </IconButton>
          }
        >
          <SaveNote inline={inline} def={def} choices={choices} timeZone={timeZone} />
        </Popover>
      ) : null}
      {extra?.(inline.shown)}
      <Tip label="Edit" side="top">
        <button
          ref={trigger}
          type="button"
          aria-label={`Edit ${def.label} for ${rowName}`}
          tabIndex={active ? 0 : -1}
          onClick={inline.start}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon opacity-0 transition-opacity duration-[var(--dur-fast)] group-hover/cell:opacity-100 hover:bg-surface-strong hover:text-ink focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Pencil aria-hidden className="size-3.5" />
        </button>
      </Tip>
    </span>
  );
}
