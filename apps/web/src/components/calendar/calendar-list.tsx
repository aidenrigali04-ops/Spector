"use client";

import { CALENDAR_COLORS, icsExportable, type CalendarColor, type CalendarId } from "@spector/core";
import { Check, MoreHorizontal, Plus } from "lucide-react";
import { Fragment, useEffect, useId, useState } from "react";
import { Checkbox, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Popover } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { CalendarEntry, Named } from "@/server/calendar/week";
import type { FoundMatter } from "@/server/crm/matters";
import { calendarColor, COLOR_NAMES } from "./kinds";
import { MeetWith } from "./meet-with";

/*
 * The calendars beside the grid, as Google Calendar lists them: yours, Deadlines and Tasks; the firm's people;
 * and the matters you add. A checkbox shows or hides each; its menu offers Display this only, Hide and a colour; on
 * your own, your working hours and Import events; on yours, Deadlines and a matter's, Export; and on a matter's,
 * its amended orders.
 */

export interface ListActions {
  onShown: (id: CalendarId, shown: boolean) => void;
  onOnly: (id: CalendarId) => void;
  onColor: (id: CalendarId, color: CalendarColor) => void;
  onAddMatter: (matterId: string, name: string) => void;
  onRemoveMatter: (matterId: string) => void;
  /** Your own calendar's menu opens your working hours. */
  onWorkingHours?: () => void;
  /** Your own calendar's menu imports a calendar file (Slice 5d). */
  onImport?: () => void;
  /** Your own, Deadlines' and a matter's menu export it as a file. */
  onExport?: (id: CalendarId) => void;
  /** A matter's menu opens its amended orders (Slice 7b). */
  onOrders?: (matterId: string) => void;
}

/** Who Meet with has picked, and how to pick or clear one; `shown` says whether their calendar was already on. */
export interface MeetWithList {
  meeting: Named[];
  onPick: (member: Named, shown: boolean) => void;
  onRemove: (member: Named) => void;
}

const GROUPS = [
  { group: "mine", title: "My calendars" },
  { group: "firm", title: "Firm" },
  { group: "matters", title: "Matters" },
] as const;

export function CalendarList({ calendars, actions, meetWith }: { calendars: CalendarEntry[]; actions: ListActions; meetWith?: MeetWithList }) {
  return (
    <div className="grid gap-4">
      {GROUPS.map(({ group, title }) => {
        const entries = calendars.filter((c) => c.group === group);
        if (group === "firm" && entries.length === 0) return null;
        const people = group === "firm" && meetWith ? entries.map((c) => ({ id: c.id.slice(7), name: c.name, shown: c.shown })) : null;
        return (
          <Fragment key={group}>
            {people && meetWith ? (
              <MeetWith
                members={people}
                meeting={meetWith.meeting}
                onPick={(m) => meetWith.onPick({ id: m.id, name: m.name }, people.find((p) => p.id === m.id)?.shown ?? false)}
                onRemove={meetWith.onRemove}
              />
            ) : null}
            <section aria-label={title}>
              <div className="flex h-7 items-center justify-between pl-2">
                <h3 className="text-xs font-medium text-muted">{title}</h3>
                {group === "matters" ? <AddMatter added={entries.map((e) => e.id.slice(7))} onAdd={actions.onAddMatter} /> : null}
              </div>
              {entries.length ? (
                <ul className="mt-0.5">
                  {entries.map((c) => (
                    <CalendarRow key={c.id} entry={c} actions={actions} />
                  ))}
                </ul>
              ) : group === "matters" ? (
                <p className="px-2 py-1 text-xs text-muted">Add a matter to see its events beside yours.</p>
              ) : null}
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}

function CalendarRow({ entry, actions }: { entry: CalendarEntry; actions: ListActions }) {
  const id = useId();
  return (
    <li className="group flex h-8 items-center gap-2.5 rounded-md pr-0.5 pl-2 hover:bg-surface" style={calendarColor(entry.color)}>
      <Checkbox
        id={id}
        aria-label={entry.name}
        checked={entry.shown}
        onCheckedChange={(v) => actions.onShown(entry.id, v === true)}
        className="border-[var(--cal)] data-[state=checked]:border-[var(--cal)] data-[state=checked]:bg-[var(--cal)]"
      />
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer truncate text-sm text-ink">
        {entry.name}
      </label>
      <Menu>
        <MenuTrigger asChild>
          <IconButton
            label={`Options for ${entry.name}`}
            size="sm"
            className="opacity-100 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:hover)]:opacity-0"
          >
            <MoreHorizontal />
          </IconButton>
        </MenuTrigger>
        <MenuContent align="start" className="w-56">
          <MenuItem onSelect={() => actions.onOnly(entry.id)}>Display this only</MenuItem>
          {entry.shown ? <MenuItem onSelect={() => actions.onShown(entry.id, false)}>Hide</MenuItem> : null}
          {entry.group === "matters" ? <MenuItem onSelect={() => actions.onRemoveMatter(entry.id.slice(7))}>Remove from list</MenuItem> : null}
          {entry.group === "matters" && actions.onOrders ? <MenuItem onSelect={() => actions.onOrders!(entry.id.slice(7))}>Amended orders</MenuItem> : null}
          {entry.id === "me" && actions.onWorkingHours ? <MenuItem onSelect={actions.onWorkingHours}>Working hours</MenuItem> : null}
          {entry.id === "me" && actions.onImport ? <MenuItem onSelect={actions.onImport}>Import events</MenuItem> : null}
          {icsExportable(entry.id) && actions.onExport ? <MenuItem onSelect={() => actions.onExport!(entry.id)}>Export</MenuItem> : null}
          <MenuSeparator />
          <div role="group" aria-label="Colour" className="grid grid-cols-8 gap-1 px-1.5 py-1.5">
            {CALENDAR_COLORS.map((color) => (
              <MenuItem
                key={color}
                aria-label={COLOR_NAMES[color]}
                onSelect={() => actions.onColor(entry.id, color)}
                style={calendarColor(color)}
                className="grid size-6 min-h-0 place-items-center rounded-full bg-[var(--cal)] p-0 text-[var(--paper)] data-highlighted:bg-[var(--cal)] data-highlighted:ring-2 data-highlighted:ring-[var(--cal)] data-highlighted:ring-offset-2 data-highlighted:ring-offset-[var(--paper)] sm:min-h-0"
              >
                {color === entry.color ? <Check aria-hidden className="size-3.5" strokeWidth={3} /> : null}
              </MenuItem>
            ))}
          </div>
        </MenuContent>
      </Menu>
    </li>
  );
}

/** + beside Matters: find a matter you may read and add its calendar. */
function AddMatter({ added, onAdd }: { added: string[]; onAdd: (matterId: string, name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Results are kept with the search they answer, so a stale answer never shows under a newer search.
  const [result, setResult] = useState<{ search: string; matters: FoundMatter[] } | null>(null);
  const found = open && search.trim() && result?.search === search ? result.matters : null;

  useEffect(() => {
    if (!open || !search.trim()) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/crm/matters/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ q: search }),
          signal: controller.signal,
        });
        if (res.ok) setResult({ search, matters: ((await res.json()) as { matters: FoundMatter[] }).matters });
      } catch {
        // Aborted by the next keystroke, or offline: the list stays as it was.
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, search]);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setSearch("");
  };

  return (
    <Popover
      open={open}
      onOpenChange={close}
      label="Add a matter's calendar"
      align="end"
      className="w-72 p-2"
      trigger={
        <IconButton label="Add a matter's calendar" size="sm">
          <Plus />
        </IconButton>
      }
    >
      <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a matter" aria-label="Find a matter" />
      {found === null ? (
        <p className="px-1.5 pt-2 pb-1 text-xs text-muted">Type a matter&apos;s name, number or client.</p>
      ) : found.length === 0 ? (
        <p className="px-1.5 pt-2 pb-1 text-xs text-muted">No matters match.</p>
      ) : (
        <ul className="mt-1.5 grid">
          {found.map((m) => {
            const already = added.includes(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={already}
                  onClick={() => {
                    onAdd(m.id, m.name);
                    close(false);
                  }}
                  className={cn("grid w-full rounded-md px-2 py-1.5 text-left hover:bg-surface disabled:cursor-default disabled:opacity-60")}
                >
                  <span className="truncate text-sm text-ink">{m.name}</span>
                  <span className="truncate text-xs text-muted">{already ? "Already in your list" : m.clientName}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}
