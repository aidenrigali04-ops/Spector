"use client";

import { BULK_PROPERTIES, type EditableObject, type PropertyValue } from "@spector/core";
import { clsx } from "clsx";
import { ChevronDown, Download, ListMinus, ListPlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { AlertDialog, DropdownMenu } from "radix-ui";
import { useEffect, useId, useState } from "react";
import { bulkDelete, bulkRestore, bulkRevert, bulkUpdate, type BulkTarget, type KeptFor } from "@/app/(paper)/(app)/clients/bulk-actions";
import { addToSegment, removeFromSegment, undoSegmentChange } from "@/app/(paper)/(app)/clients/segment-actions";
import { useShell } from "../shell/shell-context";
import { Button, Checkbox, Dialog, DialogClose, Field, floating, Input, menuItem, menuLabel, menuSeparator, Select, Spinner } from "../ui";
import { ExportDialog } from "./export-dialog";
import { useBulkProperties } from "./custom-index";
import { leadText, noneLedText } from "./lead-words";
import { NO_VALUE, propertyDef, valueText, type PropertyChoices, type PropertyDef } from "./properties";
import { PersonValue } from "./record-parts";
import { IndexToolbar, useIndexSelection } from "./record-index";
import { partlyUndone } from "./undo-message";

/*
 * The bar that takes the filters' place while rows are selected, as HubSpot's: how many, the rest of
 * the list, and what can be done to all of them at once. Each change says what happened and offers
 * Undo for 5 seconds.
 */

/** Past this many, Delete asks first. */
const ASK_PAST = 25;

export interface BulkBarProps {
  object: EditableObject;
  /** What one and many of the records are called: ["client", "clients"]. */
  noun: [one: string, many: string];
  /** The address as it is now: what "all N" means, read again as a change runs. */
  params: string;
  choices: PropertyChoices;
  /** Assign attorney for clients, Assign lead for matters. */
  assign?: { property: string; label: string };
  /** The firm's segments of this kind: Add to segment offers the fixed ones. */
  segments: SegmentOption[];
  /** The fixed segment the list is filtered by, if it is: the selection can be taken out of it. */
  inSegment?: { id: string; name: string } | null;
}

export interface SegmentOption {
  id: string;
  name: string;
  kind: "fixed" | "filter";
}

/** The fixed segment a list's chips filter by, if any: the first "Segment is" chip that names one. */
export function fixedSegmentIn(more: readonly { property: string; op: string; value?: unknown }[], segments: readonly SegmentOption[]): { id: string; name: string } | null {
  for (const c of more) {
    if (c.property !== "segment" || c.op !== "in" || typeof c.value !== "string") continue;
    const found = segments.find((s) => s.id === c.value && s.kind === "fixed");
    if (found) return { id: found.id, name: found.name };
  }
  return null;
}

export function BulkBar({ object, noun, params, choices, assign, segments, inSegment }: BulkBarProps) {
  const selection = useIndexSelection();
  const { notify, preview } = useShell();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [naming, setNaming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const firmOwn = useBulkProperties();
  const { count, all, total, rows, clear } = selection;
  const word = (n: number) => (n === 1 ? noun[0] : noun[1]);
  const number = (n: number) => n.toLocaleString("en-US");

  // When the bar goes (cleared, or a change done), focus that was in it, or in its menus and
  // dialogs, would fall to the top of the page: it goes back to the list instead. After a tick, so
  // a closing menu or dialog has let go of it first.
  useEffect(
    () => () => {
      window.setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const selectAll = document.querySelector<HTMLElement>("[data-select-all]:not([disabled])");
        const toolbar = document.querySelector<HTMLElement>("[data-index-toolbar] :is(button, input):not([disabled])");
        (selectAll ?? toolbar)?.focus();
      }, 0);
    },
    [],
  );

  // Esc lets go of the selection, once the preview is closed and nothing else has the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || preview.open) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']")) return;
      clear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview.open, clear]);

  const target = (): BulkTarget => (all ? { params, expected: total } : { ids: [...selection.ids] });

  /**
   * Sets one property on every selected record; `words` is how its value reads. Returns why nothing changed, or null
   * once done.
   */
  const update = async (property: string, value: PropertyValue, words: string, said: (n: number, skipped: number) => string, done: string): Promise<string | null> => {
    setBusy(true);
    try {
      const result = await bulkUpdate({ object, target: target(), property, value });
      if (!result.ok) return result.message;
      // None of the matters can be led by them as it is: the selection stays, for someone else.
      if (result.refused.ids.length && !result.changed && !result.unchanged) return noneLedText(words, result.refused);
      if (result.viewed && !result.changed && !result.unchanged) return `You can view ${result.viewed === 1 ? `this ${noun[0]}` : `these ${noun[1]}`}, not change ${result.viewed === 1 ? "it" : "them"}.`;
      // The ones left out stay selected, the way to find them again; with none left out this lets go of them all.
      selection.select(new Set(result.refused.ids));
      router.refresh();
      const undo = result.undo;
      notify(
        leadText(said(result.changed + result.unchanged, result.skipped), words, result) + viewedText(result.viewed),
        result.changed
          ? {
              undo: {
                run: async () => {
                  const undone = await bulkRevert({ object, property, value, undo });
                  router.refresh();
                  if (!undone.ok) return false;
                  return partlyUndone(done, undone, word);
                },
                done,
              },
            }
          : undefined,
      );
      return null;
    } finally {
      setBusy(false);
    }
  };

  const assignTo = async (member: { value: string; label: string }) => {
    if (!assign) return;
    const failed = await update(assign.property, member.value, member.label, (n) => `Assigned ${number(n)} ${word(n)} to ${member.label}`, "Assignment undone");
    if (failed) notify(failed, { tone: "danger" });
  };

  const remove = async () => {
    setAsking(false);
    setBusy(true);
    try {
      const result = await bulkDelete({ object, target: target() });
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return;
      }
      clear();
      router.refresh();
      const deleted = result.deleted;
      const n = deleted.ids.length + deleted.clients.length;
      notify(
        deletedText(object, noun, n, result.refused.map((r) => r.reason)),
        n
          ? {
              undo: {
                run: async () => {
                  const back = await bulkRestore({ object, deleted });
                  router.refresh();
                  return back.ok ? `Restored ${number(back.count)} ${word(back.count)}` : false;
                },
                done: `Restored ${number(n)} ${word(n)}`,
              },
            }
          : { tone: "info" },
      );
    } finally {
      setBusy(false);
    }
  };

  /** Adds the selection to a fixed segment, or to a new one by name; false, with why, if it didn't. */
  const addTo = async (segment: { id: string } | { name: string }): Promise<string | null> => {
    setBusy(true);
    try {
      const result = await addToSegment({ object, segment, target: target() });
      if (!result.ok) return result.message;
      clear();
      router.refresh();
      const { added, already } = result;
      const { id, name, created } = result.segment;
      const n = added.length;
      notify(
        addedText(noun, name, n, already, created),
        n || created
          ? {
              undo: {
                run: async () => {
                  const undone = await undoSegmentChange({ segment: id, ids: added, added: true, created });
                  router.refresh();
                  return undone.ok;
                },
                done: created ? `Deleted ${name}` : `Removed ${number(n)} ${word(n)} from ${name}`,
              },
            }
          : { tone: "info" },
      );
      return null;
    } finally {
      setBusy(false);
    }
  };

  const takeOut = async (segment: { id: string; name: string }) => {
    setBusy(true);
    try {
      const result = await removeFromSegment({ object, segment: segment.id, target: target() });
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return;
      }
      clear();
      router.refresh();
      const removed = result.removed;
      const n = removed.length;
      notify(
        n ? `Removed ${number(n)} ${word(n)} from ${segment.name}` : `None of them were in ${segment.name}`,
        n
          ? {
              undo: {
                run: async () => {
                  const undone = await undoSegmentChange({ segment: segment.id, ids: removed, added: false });
                  router.refresh();
                  return undone.ok;
                },
                done: `Put ${number(n)} ${word(n)} back in ${segment.name}`,
              },
            }
          : { tone: "info" },
      );
    } finally {
      setBusy(false);
    }
  };

  const fixed = segments.filter((s) => s.kind === "fixed");
  const more = !all && count === rows.length && total > rows.length;
  return (
    <IndexToolbar>
      <div role="toolbar" aria-label={`Selected ${noun[1]}`} aria-busy={busy || undefined} className="flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-sm text-ink">
          <span className="font-medium tabular-nums">{all ? `All ${number(total)} selected` : `${number(count)} selected`}</span>
          {more ? (
            <>
              <span aria-hidden className="text-faint">
                ·
              </span>
              <Button variant="link" size="sm" onClick={selection.selectAll}>
                Select all {number(total)} {noun[1]}
              </Button>
            </>
          ) : null}
          <span aria-hidden className="text-faint">
            ·
          </span>
          <Button variant="link" size="sm" onClick={clear}>
            Clear selection
          </Button>
        </p>
        <span aria-hidden className="mx-1 h-5 w-px bg-line" />
        {assign ? (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button size="sm" disabled={busy} className="data-[state=open]:bg-surface">
                {assign.label}
                <ChevronDown aria-hidden />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={8} className={clsx(floating, "min-w-48")}>
                {choices.attorneys.map((a) => (
                  <DropdownMenu.Item key={a.value} className={menuItem} onSelect={() => void assignTo(a)}>
                    <PersonValue name={a.label} />
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ) : null}
        <Button size="sm" disabled={busy} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button size="sm" disabled={busy} className="data-[state=open]:bg-surface">
              <ListPlus aria-hidden />
              Add to segment
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={8} className={clsx(floating, "max-h-80 min-w-52 overflow-y-auto")}>
              {fixed.length ? (
                <>
                  <DropdownMenu.Label className={menuLabel}>Segments</DropdownMenu.Label>
                  {fixed.map((s) => (
                    <DropdownMenu.Item
                      key={s.id}
                      className={menuItem}
                      onSelect={() =>
                        void addTo({ id: s.id }).then((failed) => {
                          if (failed) notify(failed, { tone: "danger" });
                        })
                      }
                    >
                      <span className="truncate">{s.name}</span>
                    </DropdownMenu.Item>
                  ))}
                  <DropdownMenu.Separator className={menuSeparator} />
                </>
              ) : null}
              <DropdownMenu.Item className={menuItem} onSelect={() => setNaming(true)}>
                New segment…
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {inSegment ? (
          <Button size="sm" disabled={busy} onClick={() => void takeOut(inSegment)}>
            <ListMinus aria-hidden />
            Remove from {inSegment.name}
          </Button>
        ) : null}
        <Button size="sm" disabled={busy} onClick={() => setExporting(true)}>
          <Download aria-hidden />
          Export
        </Button>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => (count > ASK_PAST ? setAsking(true) : void remove())}>
          <Trash2 aria-hidden />
          Delete
        </Button>
        {busy ? <Spinner className="size-4 text-muted" /> : null}
      </div>
      {editing ? (
        <EditDialog
          object={object}
          title={`Edit ${number(count)} ${word(count)}`}
          action={`Update ${number(count)} ${word(count)}`}
          choices={choices}
          busy={busy}
          onClose={() => setEditing(false)}
          onApply={async (def, value) => {
            const words = valueText(def, value, firmOwn.choicesFor(def, choices));
            const failed = await update(
              def.key,
              value,
              words,
              (n, skipped) => {
                const set = value === null ? `Cleared ${def.label} on` : `Set ${def.label} to ${words} on`;
                const kept = skipped ? `. ${number(skipped)} ${skipped === 1 ? "is a client: edit it" : "are clients: edit them"} in Clients` : "";
                return `${set} ${number(n)} ${word(n)}${kept}`;
              },
              "Change undone",
            );
            if (!failed) setEditing(false);
            return failed;
          }}
        />
      ) : null}
      {exporting ? (
        <ExportDialog target={{ object, noun, params }} ids={all ? null : [...selection.ids]} count={count} selection onClose={() => setExporting(false)} />
      ) : null}
      {naming ? (
        <NewSegmentDialog
          action={`Create and add ${number(count)} ${word(count)}`}
          busy={busy}
          onClose={() => setNaming(false)}
          onCreate={async (name) => {
            const failed = await addTo({ name });
            if (!failed) setNaming(false);
            return failed;
          }}
        />
      ) : null}
      <ConfirmDelete open={asking} onOpenChange={setAsking} object={object} title={`Delete ${number(count)} ${word(count)}?`} action={`Delete ${number(count)} ${word(count)}`} onDelete={() => void remove()} />
    </IndexToolbar>
  );
}

/** "Added 1 client to Spring mailing. 3 were already in it". */
function addedText(noun: [string, string], name: string, added: number, already: number, created: boolean): string {
  const count = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? noun[0] : noun[1]}`;
  if (added) return `Added ${count(added)} to ${name}${already ? `. ${already.toLocaleString("en-US")} ${already === 1 ? "was" : "were"} already in it` : ""}`;
  if (created) return `Created ${name}`;
  return already === 1 ? `This ${noun[0]} was already in ${name}` : `All ${count(already)} were already in ${name}`;
}

/** New segment, from Add to segment: names a fixed segment and adds the selection to it. */
function NewSegmentDialog({
  action,
  busy,
  onClose,
  onCreate,
}: {
  action: string;
  busy: boolean;
  onClose: () => void;
  /** Resolves with what went wrong, or null once done. */
  onCreate: (name: string) => Promise<string | null>;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    if (!name.trim() || busy) return;
    setError(await onCreate(name));
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="New segment"
      description="A fixed segment keeps the records you add to it. Open it later from Segments, under Actions."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={!name.trim() || busy} onClick={() => void create()}>
            {busy ? <Spinner className="size-3.5" /> : null}
            {action}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Field label="Name" error={error ?? undefined}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              value={name}
              maxLength={80}
              autoFocus
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** After what a change to many did: the ones it left alone, because they were shared to view. */
const viewedText = (n = 0) => (n ? `. ${n.toLocaleString("en-US")} ${n === 1 ? "is" : "are"} yours to view, not change` : "");

/** "Deleted 23 clients. 2 weren't: they have matters". */
function deletedText(object: EditableObject, noun: [string, string], deleted: number, refused: KeptFor[]): string {
  const word = (n: number) => (n === 1 ? noun[0] : noun[1]);
  const done = `Deleted ${deleted.toLocaleString("en-US")} ${word(deleted)}`;
  const looks = refused.filter((r) => r === "view_only").length;
  if (looks) {
    // The rest says its own reason; these come after it.
    const rest = refused.filter((r) => r !== "view_only");
    if (!deleted && !rest.length) return `You can view ${looks === 1 ? `this ${noun[0]}` : `these ${noun[1]}`}, not delete ${looks === 1 ? "it" : "them"}`;
    return deletedText(object, noun, deleted, rest) + viewedText(looks);
  }
  const kept = refused.length;
  if (!kept) return done;
  const one = kept === 1;
  const it = object === "person" ? "they" : "it";
  const matters = refused.every((r) => r === "has_matters");
  const parties = refused.every((r) => r === "is_party");
  // Only a matter can be, and nothing else keeps one.
  const held = refused.every((r) => r === "on_hold");
  const why = held
    ? `${one ? "it's" : "they're"} on legal hold`
    : matters
      ? one
        ? `${it} has matters`
        : "they have matters"
      : parties
        ? one
          ? `${it === "it" ? "it's" : "they're"} a party on a matter`
          : "they're parties on matters"
        : "they have matters or are parties on matters";
  if (!deleted) return one ? `This ${noun[0]} wasn't deleted: ${why}` : `None of the ${kept.toLocaleString("en-US")} ${noun[1]} were deleted: ${why}`;
  return `${done}. ${kept.toLocaleString("en-US")} ${one ? "wasn't" : "weren't"}: ${why}`;
}

const KEPT: Record<EditableObject, string> = {
  client: "Clients that have had a matter, and anyone who's a party on one, stay for conflict checks. The rest can be restored from Recently deleted for 90 days.",
  person: "Anyone who's a party on a matter stays for conflict checks. The rest can be restored from Recently deleted for 90 days.",
  matter: "They can be restored from Recently deleted for 90 days. Their parties stay in conflict searches. Any on legal hold are kept.",
};

function ConfirmDelete({
  open,
  onOpenChange,
  object,
  title,
  action,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  object: EditableObject;
  title: string;
  action: string;
  onDelete: () => void;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[var(--z-modal)] grid place-items-center overflow-y-auto bg-[rgb(14_20_34/0.32)] p-4 animate-fade">
          <AlertDialog.Content style={{ width: "min(440px, 100%)" }} className="rounded-lg bg-paper text-ink shadow-modal outline-none animate-pop">
            <div className="px-5 pt-5 pb-4">
              <AlertDialog.Title className="text-lg font-semibold">{title}</AlertDialog.Title>
              <AlertDialog.Description className="mt-1 text-sm text-ink-2">{KEPT[object]}</AlertDialog.Description>
            </div>
            <div className="flex items-center justify-end gap-2 rounded-b-lg border-t border-line bg-surface/60 px-5 py-3">
              <AlertDialog.Cancel asChild>
                <Button>Cancel</Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button variant="destructive" onClick={onDelete}>
                  {action}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Overlay>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

const NONE = "none";

/** Edit: one property, and the value every selected record gets. */
function EditDialog({
  object,
  title,
  action,
  choices,
  busy,
  onClose,
  onApply,
}: {
  object: EditableObject;
  title: string;
  action: string;
  choices: PropertyChoices;
  busy: boolean;
  onClose: () => void;
  /** Resolves with what went wrong, or null once done. */
  onApply: (def: PropertyDef, value: PropertyValue) => Promise<string | null>;
}) {
  // Spector's own, then the firm's own (`properties.<key>`), as HubSpot lists custom properties after the default ones.
  const firmOwn = useBulkProperties();
  const properties = [...BULK_PROPERTIES[object].map((key) => propertyDef(object, key)), ...firmOwn.defs];
  const [def, setDef] = useState<PropertyDef | null>(null);
  const [value, setValue] = useState<PropertyValue>(null);
  const [error, setError] = useState<string | null>(null);
  const listId = useId();

  const apply = async () => {
    if (!def) return;
    const text = typeof value === "string" ? value.trim() : value;
    setError(await onApply(def, text === "" ? null : text));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title={title}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={!def || busy} onClick={() => void apply()}>
            {busy ? <Spinner className="size-3.5" /> : null}
            {action}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <Field label="Property">
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={def?.key ?? ""}
              placeholder="Choose a property"
              options={properties.map((p) => ({ value: p.key, label: p.label }))}
              onValueChange={(key) => {
                const next = properties.find((p) => p.key === key);
                if (!next) return;
                setDef(next);
                setValue(next.input === "roles" ? [] : null);
                setError(null);
              }}
            />
          )}
        </Field>
        {def ? (
          <Field label="Value" error={error ?? undefined}>
            {(ids) => {
              switch (def.input) {
                case "choice":
                case "consent":
                case "member": {
                  const options =
                    def.input === "member"
                      ? [{ value: NONE, label: def.empty ?? "No one" }, ...firmOwn.choicesFor(def, choices).attorneys.map((a) => ({ value: a.value, label: a.label }))]
                      : (def.options ?? []);
                  return (
                    <Select
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      invalid={ids.invalid}
                      value={
                        value === null || value === undefined
                          ? options.some((o) => o.value === NO_VALUE)
                            ? NO_VALUE
                            : def.input === "choice" && !options.some((o) => o.value === NONE)
                              ? ""
                              : NONE
                          : String(value)
                      }
                      placeholder="Choose a value"
                      options={options}
                      onValueChange={(v) => setValue(v === NONE || v === NO_VALUE ? null : def.input === "consent" ? v === "true" : v)}
                    />
                  );
                }
                case "roles":
                  return (
                    <div id={ids.id} role="group" aria-describedby={ids.describedBy} className="flex flex-col gap-2">
                      {(def.options ?? []).map((o) => {
                        const roles = Array.isArray(value) ? value : [];
                        return (
                          <label key={o.value} className="flex items-center gap-2 text-sm">
                            <Checkbox
                              checked={roles.includes(o.value)}
                              onCheckedChange={(on) => setValue(on === true ? [...roles, o.value] : roles.filter((r) => r !== o.value))}
                            />
                            {o.label}
                          </label>
                        );
                      })}
                    </div>
                  );
                default:
                  return (
                    <>
                      <Input
                        id={ids.id}
                        aria-describedby={ids.describedBy}
                        aria-invalid={ids.invalid || undefined}
                        type={def.input === "date" ? "date" : "text"}
                        list={def.key === "practice_area" && choices.practices.length ? listId : undefined}
                        value={typeof value === "string" ? value : ""}
                        onChange={(e) => setValue(e.target.value)}
                        placeholder={def.input === "date" ? undefined : "Leave empty to clear it"}
                      />
                      {def.key === "practice_area" ? (
                        <datalist id={listId}>
                          {choices.practices.map((p) => (
                            <option key={p} value={p} />
                          ))}
                        </datalist>
                      ) : null}
                    </>
                  );
              }
            }}
          </Field>
        ) : null}
      </form>
    </Dialog>
  );
}
