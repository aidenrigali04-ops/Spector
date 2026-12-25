"use client";

import {
  MAX_CHECKLIST_ITEMS,
  MAX_DUE_DAYS,
  ONBOARDING_OWNER_LABELS,
  ONBOARDING_OWNERS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  type ChecklistItem,
  type OnboardingOwner,
  type TemplateCategory,
} from "@spector/core/agreements";
import { ChevronLeft, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { deleteOnboardingChecklist, saveOnboardingChecklist, saveOnboardingSettings } from "@/app/(paper)/(app)/agreements/onboarding-actions";
import type { OnboardingChecklist, OnboardingResult, OnboardingSettings } from "@/server/agreements/onboarding";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Checkbox, Dialog, DialogClose, Field, IconButton, Input, Select, Sheet, Skeleton } from "../ui";

/*
 * What happens after an engagement is signed: who owns intake, which templates are engagements, and the checklist
 * that opens on the matter, by practice area and engagement type. Everyone at the firm can read it; its owners and
 * admins change it. A change is for engagements signed from then on: one already open keeps the steps it had.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";
const ANY = "any";
const offline = (): OnboardingResult => ({ ok: false, message: OFFLINE });

/** Who a checklist is for: "Litigation · Hourly engagement letter", or "Every engagement". */
export function checklistName(c: Pick<OnboardingChecklist, "practiceArea" | "template">): string {
  return [c.practiceArea, c.template?.name].filter(Boolean).join(" · ") || "Every engagement";
}

export function dueWords(days: number | null): string {
  return days === null ? "No date" : days === 0 ? "The day it's signed" : `${days} ${days === 1 ? "day" : "days"} after signing`;
}

export function OnboardingSettingsPage({ settings, practices }: { settings: OnboardingSettings; practices: string[] }) {
  const [editing, setEditing] = useState<{ checklist: OnboardingChecklist | null } | null>(null);
  const [removing, setRemoving] = useState<OnboardingChecklist | null>(null);
  const { canEdit, checklists } = settings;
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[760px] px-4 pt-4 pb-12 md:px-8">
        <Link href="/agreements" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Agreements
        </Link>
        <header className="mt-2">
          <h1 className="text-xl font-semibold text-ink">After signing</h1>
          <p className="mt-0.5 max-w-[64ch] text-sm text-muted">
            When a client signs an engagement, its checklist opens on the matter. Conflicts, who works on it and opening the matter are always on it.
          </p>
        </header>
        {canEdit ? null : (
          <p className="mt-4 text-sm text-muted">The firm&apos;s owners and admins change these.</p>
        )}

        <Rules key={`${settings.intakeOwnerId}:${settings.engagementCategories.join()}`} settings={settings} />

        <section aria-labelledby="checklists" className="mt-9">
          <div className="flex items-center gap-3">
            <h2 id="checklists" className="mr-auto text-sm font-semibold text-ink">
              Checklists
            </h2>
            {canEdit ? (
              <Button variant="secondary" onClick={() => setEditing({ checklist: null })}>
                <Plus aria-hidden />
                New checklist
              </Button>
            ) : null}
          </div>
          <p className="mt-0.5 text-sm text-muted">The closest match is used: practice area first, then the template.</p>
          <ul className="mt-3 flex flex-col gap-3">
            {checklists.map((c) => (
              <ChecklistCard
                key={c.id}
                name={checklistName(c)}
                note={c.template?.deleted ? "That template was deleted. This still opens for agreements already made from it." : undefined}
                items={c.items}
              >
                {canEdit ? (
                  <>
                    <Button variant="ghost" size="sm" aria-label={`Edit ${checklistName(c)}`} onClick={() => setEditing({ checklist: c })}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" aria-label={`Delete ${checklistName(c)}`} onClick={() => setRemoving(c)}>
                      Delete
                    </Button>
                  </>
                ) : null}
              </ChecklistCard>
            ))}
            {checklists.some((c) => !c.practiceArea && !c.template) ? null : (
              <ChecklistCard name={checklists.length ? "Any other engagement" : "Every engagement"} items={settings.defaultItems} />
            )}
          </ul>
        </section>
      </div>
      {editing ? (
        <ChecklistSheet checklist={editing.checklist} settings={settings} practices={practices} onClose={() => setEditing(null)} />
      ) : null}
      {removing ? <RemoveDialog checklist={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

function Rules({ settings }: { settings: OnboardingSettings }) {
  const router = useRouter();
  const { notify } = useShell();
  const group = useId();
  const [owner, setOwner] = useState(settings.intakeOwnerId ?? ANY);
  const [categories, setCategories] = useState(settings.engagementCategories);
  const [saving, setSaving] = useState(false);
  const { canEdit } = settings;
  const changed =
    owner !== (settings.intakeOwnerId ?? ANY) || [...categories].sort().join() !== [...settings.engagementCategories].sort().join();

  const save = async () => {
    setSaving(true);
    const r = await saveOnboardingSettings({
      intakeOwnerId: owner === ANY ? null : owner,
      engagementCategories: TEMPLATE_CATEGORIES.filter((c) => categories.includes(c)),
    }).catch(offline);
    setSaving(false);
    notify(r.ok ? "Saved" : r.message, r.ok ? undefined : { tone: "danger" });
    if (r.ok) router.refresh();
  };

  return (
    <div className="mt-6 flex flex-col gap-5">
      <Field label="Intake owner" hint="Confirms who works on the matter, then opens it. Where they can't see the matter, its lead does. Owners and admins can too. An engagement signed with no matter is filed by an attorney, an admin or an owner." className="max-w-[320px]">
        {({ id, describedBy }) => (
          <Select
            id={id}
            aria-describedby={describedBy}
            disabled={!canEdit}
            value={owner}
            onValueChange={setOwner}
            options={[{ value: ANY, label: "The matter's lead" }, ...settings.members.map((m) => ({ value: m.id, label: m.name }))]}
          />
        )}
      </Field>
      <fieldset aria-describedby={`${group}-note`}>
        <legend className="text-sm font-medium text-ink">Templates that are engagements</legend>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {TEMPLATE_CATEGORIES.map((c: TemplateCategory) => (
            <span key={c} className="flex items-center gap-2 text-sm text-ink">
              <Checkbox
                id={`${group}-${c}`}
                disabled={!canEdit}
                checked={categories.includes(c)}
                onCheckedChange={(on) => setCategories((now) => (on === true ? [...now, c] : now.filter((x) => x !== c)))}
              />
              <label htmlFor={`${group}-${c}`}>{TEMPLATE_CATEGORY_LABELS[c]}</label>
            </span>
          ))}
        </div>
        <p id={`${group}-note`} className="mt-1.5 text-xs text-muted">
          {categories.length ? "Signing one of these opens a checklist." : "With none picked, signing an agreement opens no checklist."}
        </p>
      </fieldset>
      {canEdit ? (
        <div>
          <Button variant="primary" disabled={!changed} loading={saving} onClick={save}>
            Save
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ChecklistCard({ name, note, items, children }: { name: string; note?: string; items: ChecklistItem[]; children?: React.ReactNode }) {
  return (
    <li className="rounded-lg border border-line bg-card px-4 py-3">
      <div className="flex min-h-7 items-center gap-1">
        <h3 className="mr-auto min-w-0 truncate text-sm font-medium text-ink">{name}</h3>
        {children}
      </div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      <ul className="mt-1 flex flex-col">
        {items.map((i) => (
          <li key={i.key} className="flex flex-wrap gap-x-3 py-1 text-sm">
            <span className="mr-auto text-ink">{i.title}</span>
            <span className="text-xs leading-5 text-muted">
              {ONBOARDING_OWNER_LABELS[i.owner]} · {dueWords(i.due_days)}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** A step while it's edited: its days as typed, and an id of its own for the list. */
interface Row {
  id: number;
  key: string | null;
  title: string;
  owner: OnboardingOwner;
  days: string;
}

let nextRow = 0;
const rowOf = (i?: ChecklistItem): Row => ({
  id: nextRow++,
  key: i?.key ?? null,
  title: i?.title ?? "",
  owner: i?.owner ?? "lead",
  days: i && i.due_days !== null ? String(i.due_days) : "",
});

function ChecklistSheet({
  checklist,
  settings,
  practices,
  onClose,
}: {
  checklist: OnboardingChecklist | null;
  settings: OnboardingSettings;
  practices: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const formId = useId();
  const [practice, setPractice] = useState(checklist?.practiceArea ?? ANY);
  const [template, setTemplate] = useState(checklist?.template?.id ?? ANY);
  // A new one starts from Spector's steps, with keys of their own once it's saved.
  const [list, setList] = useState<Row[]>(() => (checklist?.items ?? settings.defaultItems).map((i) => rowOf(i)));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const change = (id: number, to: Partial<Row>) => setList((now) => now.map((r) => (r.id === id ? { ...r, ...to } : r)));

  // The ones it has stay offered, though the firm no longer uses them or has deleted the template.
  const areas = [...new Set([...practices, ...(checklist?.practiceArea ? [checklist.practiceArea] : [])])];
  const its = checklist?.template;
  const types = [
    ...settings.templates.filter((t) => settings.engagementCategories.includes(t.category) || t.id === its?.id),
    ...(its?.deleted ? [{ id: its.id, name: `${its.name} (deleted)` }] : []),
  ];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const r = await saveOnboardingChecklist({
      id: checklist?.id ?? null,
      practiceArea: practice === ANY ? null : practice,
      templateId: template === ANY ? null : template,
      items: list.map((i) => ({ key: i.key, title: i.title, owner: i.owner, due_days: i.days.trim() === "" ? null : Number(i.days) })),
    }).catch(offline);
    setSaving(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    notify("Checklist saved");
    onClose();
    router.refresh();
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      width={560}
      title={checklist ? "Edit checklist" : "New checklist"}
      description="For engagements signed from now on. A checklist already open keeps its steps."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={save} className="flex flex-col gap-5">
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          <Field label="Practice area">
            {({ id }) => (
              <Select
                id={id}
                value={practice}
                onValueChange={setPractice}
                options={[{ value: ANY, label: "Any" }, ...areas.map((a) => ({ value: a, label: a }))]}
              />
            )}
          </Field>
          <Field label="Template">
            {({ id }) => (
              <Select
                id={id}
                value={template}
                onValueChange={setTemplate}
                options={[{ value: ANY, label: "Any" }, ...types.map((t) => ({ value: t.id, label: t.name }))]}
              />
            )}
          </Field>
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-ink">Steps</legend>
          <ul className="mt-2 flex flex-col gap-4">
            {list.map((r, i) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] gap-2">
                <Input
                  aria-label={`Step ${i + 1}`}
                  placeholder="What has to be done"
                  maxLength={200}
                  value={r.title}
                  onChange={(e) => change(r.id, { title: e.target.value })}
                  className="col-span-2"
                />
                <IconButton label={`Remove step ${i + 1}`} disabled={list.length === 1} onClick={() => setList((now) => now.filter((x) => x.id !== r.id))}>
                  <X aria-hidden />
                </IconButton>
                <Select
                  aria-label={`Who does step ${i + 1}`}
                  value={r.owner}
                  onValueChange={(owner) => change(r.id, { owner: owner as OnboardingOwner })}
                  options={ONBOARDING_OWNERS.map((o) => ({ value: o, label: ONBOARDING_OWNER_LABELS[o] }))}
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_DUE_DAYS}
                  step={1}
                  aria-label={`Days after signing for step ${i + 1}`}
                  placeholder="No date"
                  value={r.days}
                  onChange={(e) => change(r.id, { days: e.target.value })}
                />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">The number is days after signing. Each dated step shows on its owner&apos;s calendar.</p>
          <Button className="mt-3" variant="secondary" size="sm" disabled={list.length >= MAX_CHECKLIST_ITEMS} onClick={() => setList((now) => [...now, rowOf()])}>
            <Plus aria-hidden />
            Add step
          </Button>
        </fieldset>
      </form>
    </Sheet>
  );
}

function RemoveDialog({ checklist, onClose }: { checklist: OnboardingChecklist; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    setRemoving(true);
    const r = await deleteOnboardingChecklist(checklist.id).catch(offline);
    setRemoving(false);
    notify(r.ok ? "Checklist deleted" : r.message, r.ok ? undefined : { tone: "danger" });
    if (!r.ok) return;
    onClose();
    router.refresh();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={`Delete “${checklistName(checklist)}”?`}
      description="Matters that already opened with it keep their steps."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="danger" loading={removing} onClick={remove}>
            Delete
          </Button>
        </>
      }
    />
  );
}

export function OnboardingSettingsSkeleton() {
  return (
    <div aria-busy className="mx-auto w-full max-w-[760px] px-4 pt-4 md:px-8">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-4 h-6 w-40" />
      <Skeleton className="mt-8 h-8 w-80 max-w-full" />
      <Skeleton className="mt-10 h-32 w-full" />
    </div>
  );
}
