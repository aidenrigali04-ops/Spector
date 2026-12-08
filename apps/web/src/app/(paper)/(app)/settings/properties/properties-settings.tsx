"use client";

import { CUSTOM_PROPERTY_TYPES, type CustomPropertyType } from "@spector/core";
import { Archive, Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import {
  Button,
  Callout,
  DialogClose,
  EmptyState,
  Field,
  IconButton,
  Input,
  Radios,
  Segmented,
  Sheet,
  TBody,
  TD,
  TH,
  THead,
  Table,
  Tabs,
  Textarea,
} from "@/components/ui";
import type { PropertyDefinition } from "@/server/crm/custom-properties";
import type { RecordObject } from "@/server/crm/filters";
import { SettingsHeader } from "../settings-ui";
import { archiveProperty, createProperty, restoreProperty, updateProperty, type PropertyResult } from "./actions";

/*
 * Settings, Properties, as HubSpot keeps a portal's properties: a tab for each kind of record, its
 * properties with their type and group, and the archived ones apart. Owners and admins create a property
 * or change one in a sheet and archive it with Undo; everyone else sees what the firm keeps.
 */

const KINDS: { value: RecordObject; label: string; noun: string; plural: string }[] = [
  { value: "client", label: "Clients", noun: "client", plural: "clients" },
  { value: "person", label: "People", noun: "people", plural: "people" },
  { value: "matter", label: "Matters", noun: "matter", plural: "matters" },
];
const kind = (object: RecordObject) => KINDS.find((k) => k.value === object)!;
const DEFAULT_GROUP = "Custom properties";

const TYPE_HINTS: Record<CustomPropertyType, string> = {
  text: "A line of text, such as a referral source.",
  number: "A count or a measure.",
  money: "An amount in dollars.",
  date: "A day, such as an engagement date.",
  choice: "One of a list you set, such as a tier.",
  person: "Someone at the firm.",
};
const TYPE_LABEL = Object.fromEntries(CUSTOM_PROPERTY_TYPES.map((t) => [t.value, t.label])) as Record<CustomPropertyType, string>;

/** "Choice, 2 options", the ones people can choose; a type with nothing more to say is just its name. */
function typeText(p: PropertyDefinition) {
  if (p.type !== "choice") return TYPE_LABEL[p.type];
  const n = p.options.filter((o) => !o.archived).length;
  return `Choice, ${n} option${n === 1 ? "" : "s"}`;
}

type Editing = { mode: "create"; object: RecordObject } | { mode: "edit"; property: PropertyDefinition };

export function PropertiesSettings({ properties, canManage }: { properties: Record<RecordObject, PropertyDefinition[]>; canManage: boolean }) {
  const { notify } = useShell();
  const [object, setObject] = useState<RecordObject>("client");
  const [view, setView] = useState<"active" | "archived">("active");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const k = kind(object);
  const shown = properties[object].filter((p) => p.archived === (view === "archived"));
  const create = () => setEditing({ mode: "create", object });

  const archive = async (p: PropertyDefinition) => {
    setBusy(p.id);
    const result = await settle(() => archiveProperty({ id: p.id }));
    setBusy(null);
    if (!result.ok) return notify(result.message, { tone: "danger" });
    notify(`Archived ${p.label}`, {
      undo: {
        run: async () => (await settle(() => restoreProperty({ id: p.id }))).ok,
        done: `${p.label} restored`,
      },
    });
  };

  const restore = async (p: PropertyDefinition) => {
    setBusy(p.id);
    const result = await settle(() => restoreProperty({ id: p.id }));
    setBusy(null);
    notify(result.ok ? `Restored ${p.label}` : result.message, result.ok ? undefined : { tone: "danger" });
  };

  return (
    <>
      <SettingsHeader
        title="Properties"
        action={
          canManage ? (
            <Button variant="primary" onClick={create}>
              <Plus aria-hidden />
              Create property
            </Button>
          ) : undefined
        }
      >
        The firm&apos;s own fields on clients, people and matters. Every record has them in All properties, and Record layouts picks those its About card shows.
        {canManage ? null : " Owners and admins change them."}
      </SettingsHeader>

      <Tabs
        value={object}
        onValueChange={(next) => {
          // Another kind opens on what it keeps now; its archived ones are a step away.
          setObject(next);
          setView("active");
        }}
        tabs={KINDS.map(({ value, label }) => ({ value, label }))} aria-label="Kind of record" />
      <div className="mt-4 mb-3 flex items-center justify-between gap-3">
        <Segmented
          size="sm"
          value={view}
          onValueChange={setView}
          aria-label="Which properties"
          options={[
            { value: "active", label: "Active" },
            { value: "archived", label: "Archived" },
          ]}
        />
      </div>

      <div className="rounded-lg border border-line bg-card">
        {shown.length === 0 ? (
          view === "active" ? (
            <EmptyState
              title={`No ${k.noun} properties yet`}
              action={
                canManage ? (
                  <Button onClick={create}>
                    <Plus aria-hidden />
                    Create property
                  </Button>
                ) : undefined
              }
            >
              {`A property keeps something about ${k.plural} that Spector doesn't, such as a referral source or a billing tier.`}
            </EmptyState>
          ) : (
            <EmptyState title={`No archived ${k.noun} properties`}>An archived property leaves the records and lists, and keeps its values until it&apos;s restored.</EmptyState>
          )
        ) : (
          <Table label={`${k.label} properties`}>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Type</TH>
                <TH>Group</TH>
                {canManage ? (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <TD className="py-2">
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="font-medium text-ink">{p.label}</span>
                      {p.description ? <span className="mt-0.5 max-w-[48ch] text-xs text-muted">{p.description}</span> : null}
                    </span>
                  </TD>
                  <TD className="whitespace-nowrap text-ink-2">{typeText(p)}</TD>
                  <TD className="text-ink-2">{p.group}</TD>
                  {canManage ? (
                    <TD align="right" className="whitespace-nowrap">
                      {p.archived ? (
                        <Button size="sm" variant="ghost" loading={busy === p.id} disabled={busy !== null} onClick={() => void restore(p)}>
                          Restore
                        </Button>
                      ) : (
                        <span className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setEditing({ mode: "edit", property: p })}>
                            Edit
                          </Button>
                          <Button size="sm" variant="ghost" loading={busy === p.id} disabled={busy !== null} onClick={() => void archive(p)}>
                            Archive
                          </Button>
                        </span>
                      )}
                    </TD>
                  ) : null}
                </tr>
              ))}
            </TBody>
          </Table>
        )}
      </div>

      {canManage ? (
        <PropertySheet
          editing={editing}
          groups={[...new Set(properties[editing?.mode === "edit" ? editing.property.object : (editing?.object ?? object)].map((p) => p.group))]}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            notify(text);
          }}
        />
      ) : null}
    </>
  );
}

/** An action's answer, or the words for a request that never came back. */
async function settle(action: () => Promise<PropertyResult>): Promise<PropertyResult> {
  try {
    return await action();
  } catch {
    return { ok: false, reason: "failed", message: "Couldn't reach Spector. Try again." };
  }
}

/** Create property and Edit property: the same form, except that a property keeps the type it was made with. */
function PropertySheet({
  editing,
  groups,
  onClose,
  onSaved,
}: {
  editing: Editing | null;
  groups: string[];
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const creating = editing?.mode === "create";
  const object = editing ? (editing.mode === "create" ? editing.object : editing.property.object) : "client";
  return (
    <Sheet
      open={editing !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={creating ? "Create property" : "Edit property"}
      description={
        creating
          ? `A new field on every ${kind(object).noun === "people" ? "person" : kind(object).noun}. Its type can't change once it's made.`
          : "Changes show on every record at once. Values already kept stay as they are."
      }
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            {creating ? "Create property" : "Save"}
          </Button>
        </>
      }
    >
      {editing ? (
        <PropertyForm
          // A fresh form each time the sheet opens on something.
          key={editing.mode === "edit" ? editing.property.id : "create"}
          formId={formId}
          editing={editing}
          groups={groups}
          onSaving={setSaving}
          onSaved={onSaved}
        />
      ) : null}
    </Sheet>
  );
}

interface OptionRow {
  /** The stored value of an option the property already has; a new one gets its value from its label. */
  value?: string;
  label: string;
  /** Kept for the records that hold it, and not offered. Only an option the property has is archived. */
  archived?: boolean;
  /** For React only. */
  rowKey: number;
}

function PropertyForm({
  formId,
  editing,
  groups,
  onSaving,
  onSaved,
}: {
  formId: string;
  editing: Editing;
  groups: string[];
  onSaving: (saving: boolean) => void;
  onSaved: (text: string) => void;
}) {
  const current = editing.mode === "edit" ? editing.property : null;
  const listId = useId();
  const [label, setLabel] = useState(current?.label ?? "");
  const [type, setType] = useState<CustomPropertyType>(current?.type ?? "text");
  const [options, setOptions] = useState<OptionRow[]>(() =>
    current?.options.length
      ? current.options.map((o, i) => ({ value: o.value, label: o.label, archived: o.archived, rowKey: i }))
      : [
          { label: "", rowKey: 0 },
          { label: "", rowKey: 1 },
        ],
  );
  const [nextKey, setNextKey] = useState(options.length);
  const [group, setGroup] = useState(current?.group ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const choosing = type === "choice";
  // The options people can choose, as inputs; archived ones are listed apart, each kept in its place.
  const live = options.filter((o) => !o.archived);
  const retired = options.filter((o) => o.archived);
  const setOption = (rowKey: number, next: string) => setOptions((all) => all.map((o) => (o.rowKey === rowKey ? { ...o, label: next } : o)));
  // The cursor stays in the options while they're written: a new row takes it, and a removed one hands it on.
  const optionInputs = useRef(new Map<number, HTMLInputElement>());
  const focusOption = useRef<number | null>(null);
  const optionRef = (rowKey: number) => (el: HTMLInputElement | null) => {
    if (!el) return void optionInputs.current.delete(rowKey);
    optionInputs.current.set(rowKey, el);
    if (focusOption.current === rowKey) {
      focusOption.current = null;
      el.focus();
    }
  };
  const addOption = () => {
    focusOption.current = nextKey;
    setOptions((all) => [...all, { label: "", rowKey: nextKey }]);
    setNextKey((n) => n + 1);
  };
  // A row that leaves the inputs hands the cursor to a neighbour.
  const handOn = (rowKey: number) => {
    const at = live.findIndex((o) => o.rowKey === rowKey);
    const neighbour = live[at - 1] ?? live[at + 1];
    if (neighbour) optionInputs.current.get(neighbour.rowKey)?.focus();
  };
  const removeOption = (rowKey: number) => {
    handOn(rowKey);
    setOptions((all) => all.filter((o) => o.rowKey !== rowKey));
  };
  // An option the property has is archived, never removed: the records holding it keep it. Restored, it's back in its place.
  const setArchived = (rowKey: number, archived: boolean) => {
    if (archived) handOn(rowKey);
    else focusOption.current = rowKey;
    setOptions((all) => all.map((o) => (o.rowKey === rowKey ? { ...o, archived } : o)));
  };
  // Enter goes on to the next option, or adds one after the last; in an empty last option it submits, as a way out.
  const optionEnter = (e: React.KeyboardEvent<HTMLInputElement>, at: number) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const next = live[at + 1];
    if (next) {
      e.preventDefault();
      optionInputs.current.get(next.rowKey)?.focus();
    } else if (live[at]!.label.trim()) {
      e.preventDefault();
      addOption();
    }
  };

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    onSaving(true);
    setNameError(null);
    setFailed(null);
    // An empty row is a row nobody filled in, not an option.
    const filled = options
      .filter((o) => o.label.trim())
      .map((o) => ({ label: o.label.trim(), ...(o.value ? { value: o.value } : {}), ...(o.value && o.archived ? { archived: true } : {}) }));
    const result = await settle(() =>
      current
        ? updateProperty({ id: current.id, seen: current.updatedAt, label, ...(current.type === "choice" ? { options: filled } : {}), group, description })
        : createProperty({ object: editing.mode === "create" ? editing.object : "client", label, type, ...(choosing ? { options: filled } : {}), group, description }),
    );
    setSaving(false);
    onSaving(false);
    if (result.ok) return onSaved(current ? `Saved ${result.property.label}` : `Created ${result.property.label}`);
    if (result.reason === "taken") setNameError(result.message);
    else setFailed(result.message);
  };

  return (
    <form
      id={formId}
      className="flex flex-col gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field label="Name" error={nameError}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            autoFocus
            autoComplete="off"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            value={label}
            maxLength={80}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Referral source"
          />
        )}
      </Field>

      {current ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Type</span>
          <span className="text-sm text-ink-2">{TYPE_LABEL[current.type]}</span>
          <span className="text-xs text-muted">A property keeps the type it was made with, so the values records hold stay true.</span>
        </div>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-ink">Type</legend>
          <Radios
            aria-label="Type"
            value={type}
            onValueChange={(v) => setType(v as CustomPropertyType)}
            options={CUSTOM_PROPERTY_TYPES.map((t) => ({ value: t.value, label: t.label, hint: TYPE_HINTS[t.value] }))}
          />
        </fieldset>
      )}

      {choosing ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-ink">Options</legend>
          <ol className="flex flex-col gap-1.5">
            {live.map((o, i) => (
              <li key={o.rowKey} className="flex items-center gap-1.5">
                <Input
                  ref={optionRef(o.rowKey)}
                  aria-label={`Option ${i + 1}`}
                  value={o.label}
                  maxLength={400}
                  onChange={(e) => setOption(o.rowKey, e.target.value)}
                  onKeyDown={(e) => optionEnter(e, i)}
                  className="flex-1"
                />
                {o.value ? (
                  <IconButton label={`Archive option ${i + 1}`} size="sm" onClick={() => setArchived(o.rowKey, true)} disabled={live.length <= 1}>
                    <Archive className="size-3.5" />
                  </IconButton>
                ) : (
                  <IconButton label={`Remove option ${i + 1}`} size="sm" onClick={() => removeOption(o.rowKey)} disabled={live.length <= 1}>
                    <X className="size-3.5" />
                  </IconButton>
                )}
              </li>
            ))}
          </ol>
          <div>
            <Button size="sm" variant="ghost" onClick={addOption}>
              <Plus aria-hidden />
              Add option
            </Button>
          </div>
          {retired.length ? (
            <div className="mt-1 flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Archived</span>
              <ul aria-label="Archived options" className="flex flex-col gap-1">
                {retired.map((o) => (
                  <li key={o.rowKey} className="flex min-h-8 items-center justify-between gap-2 rounded-md bg-surface pr-1 pl-2.5 text-sm text-ink-2">
                    <span className="truncate">{o.label}</span>
                    <Button size="sm" variant="ghost" aria-label={`Restore ${o.label}`} onClick={() => setArchived(o.rowKey, false)}>
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {current ? (
            <p className="text-xs text-muted">
              Renaming an option renames it on every record. An archived option stays on the records that hold it, and no one can choose it.
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <Field label="Group" hint="Properties in the same group show together on a record.">
        {({ id, describedBy }) => (
          <>
            <Input
              id={id}
              aria-describedby={describedBy}
              autoComplete="off"
              list={listId}
              value={group}
              maxLength={60}
              onChange={(e) => setGroup(e.target.value)}
              placeholder={DEFAULT_GROUP}
            />
            <datalist id={listId}>
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </>
        )}
      </Field>

      <Field label="Description" optional hint="Shown beside the property on a record.">
        {({ id, describedBy }) => (
          <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        )}
      </Field>

      {failed ? <Callout tone="danger">{failed}</Callout> : null}
    </form>
  );
}
