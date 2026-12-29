"use client";

import { checkProperty, type Checked, type EditableObject, type PropertyValue } from "@spector/core";
import { clsx } from "clsx";
import { Check } from "lucide-react";
import { Select as RadixSelect } from "radix-ui";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { saveProperty, type SaveResult } from "@/app/(paper)/(app)/clients/property-actions";
import type { ConflictHit } from "@/server/crm/conflicts";
import { ShellContext } from "../shell/shell-context";
import { Button, Checkbox, fieldClass } from "../ui";
import { joinedText } from "./lead-words";

/*
 * Editing a property where it is, as in HubSpot. The hook owns one property's save: what it shows,
 * what the person saw (sent along, so a change someone else made first is never overwritten
 * unseen), and how it went. The editors are the fields that appear in place: text, a list to pick
 * from, a set of roles.
 */

export type SaveState = "idle" | "editing" | "saving" | "saved" | "failed" | "changed";

/** Someone else saved first: who, when, their value, and the change that wasn't saved. */
export interface Changed {
  by: string | null;
  at: string | null;
  /** When this person found out, so "a moment ago" stays true while the note is up. */
  seen: string;
  theirs: PropertyValue;
  mine: PropertyValue;
}

export interface InlineSave {
  /** What the property shows: the saved value, or the one being saved. */
  shown: PropertyValue;
  /** What an editor opens with: after a failed save, the change that wasn't saved; else what's shown. */
  draft: PropertyValue;
  state: SaveState;
  start: () => void;
  /** Ends the edit unsaved; the keyboard goes back to the property's edit button. */
  cancel: () => void;
  /** Checks and saves a value from the editor. False when it can't be saved as typed. */
  save: (next: PropertyValue, refocus: boolean) => boolean;
  /** Sends the change that failed again. */
  retry: () => void;
  /** Saves this person's change over the one someone else made first. */
  saveMine: () => void;
  keepTheirs: () => void;
  changed: Changed | null;
  /** Why the value as typed can't be saved, shown under the field. */
  error: string | null;
  /** Why the last save didn't go through, and whether trying again could help. */
  failure: { message: string; retry: boolean } | null;
  /** What a rename found in the conflict check. */
  conflicts: ConflictHit[] | null;
  dismissConflicts: () => void;
}

const same = (a: PropertyValue, b: PropertyValue) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** How long the check stays after a save. */
const SAVED_MS = 1600;

export function useInlineSave({
  object,
  id,
  property,
  value,
  trigger,
  onSaved,
  check,
}: {
  object: EditableObject;
  id: string;
  property: string;
  /** How a value is checked before it's sent, when not by the built-in property's rules: one of the firm's own. */
  check?: (value: unknown) => Checked;
  /** The value the page was given. */
  value: PropertyValue;
  /** The property's edit button, where the keyboard goes back after an edit. */
  trigger: React.RefObject<HTMLButtonElement | null>;
  /** After a save (or a refusal), for pages that read the record again. */
  onSaved?: () => void;
}): InlineSave {
  const shell = useContext(ShellContext);
  const [state, setStateNow] = useState<SaveState>("idle");
  const current = useRef<SaveState>("idle");
  const setState = (next: SaveState) => {
    current.current = next;
    setStateNow(next);
  };
  const [shown, setShown] = useState<PropertyValue>(value);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<InlineSave["failure"]>(null);
  const [changed, setChanged] = useState<Changed | null>(null);
  const [conflicts, setConflicts] = useState<ConflictHit[] | null>(null);
  // The change that wasn't saved, for an editor to reopen with. Esc lets it go.
  const [unsaved, setUnsaved] = useState<{ value: PropertyValue } | null>(null);
  // The change last sent, and what the person saw when they made it: the save only goes through
  // while the property still holds that. Retry sends both again, and an edit reopened after a failed
  // save carries the change on, so a value someone saved since is never overwritten unseen, even
  // once a re-read has put it on screen.
  const attempt = useRef<{ next: PropertyValue; expected: PropertyValue }>({ next: value, expected: value });
  // What the open edit is checked against: what the person saw as it began.
  const editBase = useRef<PropertyValue>(value);
  const timer = useRef<number | undefined>(undefined);
  const refocus = useRef(false);

  // A newer value from the server (the page read the record again) replaces what's shown, unless
  // the person is in the middle of editing or saving this property.
  const [given, setGiven] = useState<PropertyValue>(value);
  if (!same(given, value)) {
    setGiven(value);
    if (state !== "editing" && state !== "saving") setShown(value);
  }

  // After an edit ends from the keyboard, the keyboard goes back to the property.
  useEffect(() => {
    if (state === "editing" || !refocus.current) return;
    refocus.current = false;
    trigger.current?.focus();
  }, [state, trigger]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const send = async (next: PropertyValue, expected: PropertyValue) => {
    // What the property showed before: it shows that again if the save fails.
    const before = shown;
    window.clearTimeout(timer.current);
    attempt.current = { next, expected };
    setError(null);
    setFailure(null);
    setChanged(null);
    setUnsaved(null);
    setShown(next);
    setState("saving");

    let result: SaveResult;
    try {
      result = await saveProperty({ object, id, property, expected, value: next });
    } catch {
      // The server didn't answer (offline, or it failed): nothing was saved that we know of.
      result = { ok: false, reason: "failed", message: "Couldn't save." };
    }

    if (result.ok) {
      setShown(result.value);
      setConflicts(result.conflicts?.length ? result.conflicts : null);
      setState("saved");
      onSaved?.();
      if (result.joined) shell?.notify(joinedText(result.joined));
      timer.current = window.setTimeout(() => {
        if (current.current === "saved") setState("idle");
      }, SAVED_MS);
    } else if (result.reason === "changed") {
      setShown(result.value);
      setChanged({ by: result.by, at: result.at, seen: new Date().toISOString(), theirs: result.value, mine: next });
      setState("changed");
      onSaved?.();
    } else {
      setShown(before);
      setUnsaved({ value: next });
      setFailure(
        result.reason === "failed"
          ? { message: "Couldn't save.", retry: true }
          : { message: `Couldn't save. ${result.message}`, retry: false },
      );
      setState("failed");
    }
  };

  return {
    shown,
    draft: unsaved ? unsaved.value : shown,
    state,
    start: () => {
      if (current.current === "saving" || current.current === "editing") return;
      window.clearTimeout(timer.current);
      // Reopened after a failed save, the edit carries that change on; otherwise it starts from
      // what the property shows.
      editBase.current = current.current === "failed" && unsaved ? attempt.current.expected : shown;
      setError(null);
      setFailure(null);
      setChanged(null);
      setState("editing");
    },
    cancel: () => {
      if (current.current !== "editing") return;
      refocus.current = true;
      setError(null);
      setUnsaved(null);
      setState("idle");
    },
    save: (next, returnFocus) => {
      if (current.current !== "editing") return true;
      const checked = check ? check(next) : checkProperty(object, property, next);
      if (!checked.ok) {
        setError(checked.message);
        return false;
      }
      refocus.current = returnFocus;
      // Nothing to change from what's on screen.
      if (same(checked.value, shown)) {
        setError(null);
        setUnsaved(null);
        setState("idle");
        return true;
      }
      void send(checked.value, editBase.current);
      return true;
    },
    retry: () => void send(attempt.current.next, attempt.current.expected),
    // Checked against their change as the note shows it: one made since is shown before mine goes over it.
    saveMine: () => {
      if (changed) void send(changed.mine, changed.theirs);
    },
    keepTheirs: () => {
      setChanged(null);
      setState("idle");
    },
    changed,
    error,
    failure,
    conflicts,
    dismissConflicts: () => setConflicts(null),
  };
}

/* ───────────────────────────── editors ───────────────────────────── */

/**
 * Text typed in place. Enter saves (Cmd or Ctrl+Enter when it runs to several lines), and so does
 * leaving the field; Esc puts it back as it was. A value that can't be saved keeps the field open
 * and says why.
 */
export function TextEditor({
  label,
  initial,
  type = "text",
  multiline = false,
  list,
  error,
  onSave,
  onCancel,
  className,
  inputClassName,
}: {
  label: string;
  initial: string;
  type?: "text" | "email" | "tel" | "date";
  multiline?: boolean;
  /** A datalist of suggestions. */
  list?: string;
  error: string | null;
  onSave: (draft: string, refocus: boolean) => boolean;
  onCancel: () => void;
  className?: string;
  inputClassName?: string;
}) {
  const [draft, setDraft] = useState(initial);
  const closed = useRef(false);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const errorId = useId();

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    // The caret at the end, ready to add to what's there. Email and date fields have no caret to place.
    if (multiline || type === "text" || type === "tel") el.setSelectionRange(el.value.length, el.value.length);
  }, [type, multiline]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closed.current = true;
      onCancel();
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (onSave(draft, true)) closed.current = true;
    }
  };
  const onBlur = () => {
    if (!closed.current && onSave(draft, false)) closed.current = true;
  };

  const shared = {
    ref: field,
    "aria-label": label,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    value: draft,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value),
    onKeyDown,
    onBlur,
  };

  return (
    <div className={clsx("min-w-0", className)}>
      {multiline ? (
        <textarea {...shared} rows={3} className={clsx(fieldClass, "block min-h-16 resize-y px-2 py-1.5 text-sm leading-5", inputClassName)} />
      ) : (
        <input {...shared} type={type} list={list} autoComplete="off" className={clsx(fieldClass, "block h-7 px-2 text-sm", inputClassName)} />
      )}
      {error ? (
        <p id={errorId} className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : multiline ? (
        <p className="mt-1 text-xs text-muted">Press {isMac() ? "⌘" : "Ctrl"}+Enter to save, Esc to cancel.</p>
      ) : null}
    </div>
  );
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export interface ChoiceOption {
  value: string;
  label: React.ReactNode;
}

/**
 * A list to pick from, open as the edit starts. Picking saves; Esc or a click elsewhere closes it
 * with nothing changed.
 */
export function ChoiceEditor({
  label,
  value,
  options,
  onPick,
  onCancel,
  className,
  children,
}: {
  label: string;
  value: string;
  options: ChoiceOption[];
  onPick: (value: string) => void;
  onCancel: () => void;
  className?: string;
  /** What the property shows, under the open list. */
  children: React.ReactNode;
}) {
  const picked = useRef(false);
  return (
    <RadixSelect.Root
      open
      value={value}
      onValueChange={(next) => {
        picked.current = true;
        onPick(next);
      }}
      onOpenChange={(open) => {
        if (!open && !picked.current) onCancel();
      }}
    >
      <RadixSelect.Trigger aria-label={label} className={clsx("flex min-w-0 items-center rounded-sm text-left outline-none", className)}>
        {children}
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          align="start"
          sideOffset={4}
          // The edit button takes the keyboard back; the trigger goes away as the list closes.
          onCloseAutoFocus={(e) => e.preventDefault()}
          // Enter has picked by now. Its default would press the edit button, which has the keyboard
          // again, and open the list a second time.
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          className="z-[var(--z-float)] max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-48 overflow-hidden rounded-lg bg-card p-1 text-sm text-ink shadow-float animate-rise"
        >
          <RadixSelect.Viewport>
            {options.map((o) => (
              <RadixSelect.Item
                key={o.value}
                value={o.value}
                className="relative flex min-h-8 cursor-pointer items-center gap-2 rounded-md py-1.5 pr-8 pl-2 outline-none select-none data-[highlighted]:bg-surface"
              >
                <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="absolute right-2 text-cta">
                  <Check aria-hidden className="size-4" />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}

/** Several of a few, like a contact's roles: ticked in place, saved together, Esc to leave them. */
export function RolesEditor({
  label,
  initial,
  options,
  onSave,
  onCancel,
}: {
  label: string;
  initial: string[];
  options: { value: string; label: string }[];
  onSave: (roles: string[], refocus: boolean) => boolean;
  onCancel: () => void;
}) {
  const [roles, setRoles] = useState(initial);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
      className="flex min-w-0 flex-1 flex-col gap-1.5"
    >
      {options.map((o, i) => (
        <label key={o.value} className="flex items-center gap-2 text-sm text-ink">
          <Checkbox
            ref={i === 0 ? first : undefined}
            checked={roles.includes(o.value)}
            onCheckedChange={(on) => setRoles((now) => (on === true ? [...now, o.value] : now.filter((r) => r !== o.value)))}
          />
          {o.label}
        </label>
      ))}
      <div className="mt-1 flex gap-1.5">
        <Button size="xs" variant="primary" onClick={() => onSave(roles, true)}>
          Save
        </Button>
        <Button size="xs" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
