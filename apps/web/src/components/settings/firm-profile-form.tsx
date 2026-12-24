"use client";

import {
  FEE_MODELS,
  FIRM_SIZES,
  PRACTICE_AREAS,
  US_STATES,
  type FirmProfile,
  type FirmProfileField,
  type FirmSize,
  type NewMatterAccess,
} from "@spector/core";
import { clsx } from "clsx";
import { Check } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { saveFirmProfile } from "@/app/(paper)/(app)/settings/firm/actions";
import { ACCESS_USES, ACCESS_WORDS } from "@/components/firm/access-label";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, Chip, Field, Input, Radios, Segmented, floating, pillClasses } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import { Section } from "./settings-form";

/*
 * Settings → Firm (Phase 1, Slice 1): the firm's profile. Owners and admins edit it and save once; everyone else
 * reads the same values. The save sends what the page showed alongside the edit, so only changed fields are
 * written (settings/firm/actions.ts).
 */

type Errors = Partial<Record<FirmProfileField, string>>;

/** The size control's short words; the read-only list uses the profile's own labels. */
const SIZE_WORDS: Record<FirmSize, string> = { solo: "Just me", "2_10": "2–10", "11_50": "11–50", "51_200": "51–200", "201_plus": "200+" };
const ACCESS_CHOICES: readonly NewMatterAccess[] = ["open", "team"];
/** The order fields take focus in when a save names several. */
const FIELD_ORDER: readonly FirmProfileField[] = ["name", "timezone", "size", "states", "practiceAreas", "feeModels", "newMatterAccess"];
const STATE_NAME = new Map(US_STATES.map((s) => [s.code, s.name]));

/**
 * Settings → Firm. Owners and admins edit the profile; everyone else reads it, with their own role. `zones` is the
 * server's list (firmTimeZones), so the form never offers a zone the server would refuse.
 */
export function FirmProfileForm({
  initial,
  canEdit,
  roleLabel,
  zones,
}: {
  initial: FirmProfile;
  canEdit: boolean;
  roleLabel: string;
  zones: readonly string[];
}) {
  return canEdit ? <ProfileEditor initial={initial} zones={zones} /> : <ProfileList profile={initial} roleLabel={roleLabel} />;
}

// ───────────────────────────── reading ─────────────────────────────

function ProfileList({ profile, roleLabel }: { profile: FirmProfile; roleLabel: string }) {
  const names = (ids: readonly string[], list: readonly { id: string; label: string }[]) =>
    list.filter((x) => ids.includes(x.id)).map((x) => x.label).join(", ") || "None yet";
  const rows: { label: string; value: ReactNode }[] = [
    { label: "Firm name", value: profile.name },
    { label: "Time zone", value: profile.timezone.replaceAll("_", " ") },
    { label: "Size", value: FIRM_SIZES.find((s) => s.id === profile.size)?.label ?? "Not set" },
    { label: "States", value: profile.states.map((c) => STATE_NAME.get(c) ?? c).join(", ") || "None yet" },
    { label: "Practice areas", value: names(profile.practiceAreas, PRACTICE_AREAS) },
    { label: "Fee models", value: names(profile.feeModels, FEE_MODELS) },
    {
      label: "New matters",
      value: (
        <>
          {ACCESS_WORDS[profile.newMatterAccess]}
          <span className="block text-xs text-muted">{ACCESS_USES[profile.newMatterAccess]}</span>
        </>
      ),
    },
    { label: "Your role", value: roleLabel },
  ];
  return (
    <div className="flex flex-col gap-3">
      <dl className="divide-y divide-line rounded-lg border border-line bg-card">
        {rows.map((r) => (
          <div key={r.label} className="flex gap-6 px-4 py-3 text-sm max-sm:flex-col max-sm:gap-1">
            <dt className="w-40 shrink-0 text-muted">{r.label}</dt>
            <dd className="min-w-0 text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted">Only owners and admins can change these.</p>
    </div>
  );
}

// ───────────────────────────── editing ─────────────────────────────

/** `ids` toggled by `id`, kept in `list`'s order. */
function toggled<T extends string>(ids: readonly T[], id: T, list: readonly T[]): T[] {
  const next = new Set(ids);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return list.filter((x) => next.has(x));
}
const same = (a: FirmProfile, b: FirmProfile) => JSON.stringify(a) === JSON.stringify(b);

function ProfileEditor({ initial, zones }: { initial: FirmProfile; zones: readonly string[] }) {
  const { notify } = useShell();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [focusOn, setFocusOn] = useState<{ field: FirmProfileField } | null>(null);
  const [saving, startSave] = useTransition();
  const refs = useRef<Partial<Record<FirmProfileField, HTMLElement | null>>>({});
  const id = useId();

  useEffect(() => {
    if (!focusOn) return;
    const el = refs.current[focusOn.field];
    // A group takes focus on its first control.
    (el?.matches("input") ? el : el?.querySelector<HTMLElement>("button, input"))?.focus();
  }, [focusOn]);

  const change = <K extends FirmProfileField>(field: K, value: FirmProfile[K]) => {
    setDraft((d) => ({ ...d, [field]: value }));
    setErrors((e) => {
      const rest = { ...e };
      delete rest[field];
      return rest;
    });
    setFailure(null);
  };
  const dirty = !same(draft, saved);

  const submit = () =>
    startSave(async () => {
      const r = await saveFirmProfile({ profile: draft, seen: saved });
      if (r.ok) {
        setSaved(r.profile);
        setDraft(r.profile);
        setErrors({});
        notify("Firm profile saved");
      } else if (r.reason === "invalid") {
        setErrors(r.errors);
        const first = FIELD_ORDER.find((f) => r.errors[f]);
        if (first) setFocusOn({ field: first });
      } else {
        setFailure(r.message);
      }
    });

  const register = (field: FirmProfileField) => (el: HTMLElement | null) => {
    refs.current[field] = el;
  };

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !saving) submit();
      }}
    >
      <Section title="The firm" description="The time zone dates deadlines, the calendar and every log.">
        <div className="flex flex-col gap-5">
          <Field label="Firm name" error={errors.name}>
            {(ids) => (
              <Input
                ref={register("name")}
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={draft.name}
                autoComplete="organization"
                maxLength={240}
                onChange={(e) => change("name", e.target.value)}
                className="max-w-md"
              />
            )}
          </Field>
          <ZoneField
            value={draft.timezone}
            zones={zones}
            error={errors.timezone}
            inputRef={register("timezone")}
            onPick={(tz) => change("timezone", tz)}
          />
          <div className="flex flex-col gap-1.5">
            <span id={`${id}-size`} className="text-sm font-medium text-ink">
              Size
            </span>
            <div ref={register("size")}>
              <Segmented<FirmSize>
                aria-label="Size"
                value={(draft.size ?? "") as FirmSize}
                onValueChange={(v) => change("size", v)}
                options={FIRM_SIZES.map((s) => ({ value: s.id, label: SIZE_WORDS[s.id] }))}
              />
            </div>
            <GroupError id={`${id}-size-error`} error={errors.size} />
          </div>
        </div>
      </Section>

      <Section title="Practice" description="Where the firm practices and how it bills. Spector ranks templates and suggestions by these.">
        <div className="flex flex-col gap-5">
          <StatesField
            value={draft.states}
            error={errors.states}
            inputRef={register("states")}
            onChange={(codes) => change("states", codes)}
          />
          <ToggleGroup
            label="Practice areas"
            groupRef={register("practiceAreas")}
            options={PRACTICE_AREAS}
            value={draft.practiceAreas}
            error={errors.practiceAreas}
            onToggle={(v) => change("practiceAreas", toggled(draft.practiceAreas, v, PRACTICE_AREAS.map((p) => p.id)))}
          />
          <ToggleGroup
            label="Fee models"
            groupRef={register("feeModels")}
            options={FEE_MODELS}
            value={draft.feeModels}
            error={errors.feeModels}
            onToggle={(v) => change("feeModels", toggled(draft.feeModels, v, FEE_MODELS.map((f) => f.id)))}
          />
        </div>
      </Section>

      <Section title="New matters" description="Who sees a matter when it's created. Its team can change that for any one matter.">
        <div ref={register("newMatterAccess")}>
          <Radios
            aria-label="New matters"
            value={draft.newMatterAccess}
            onValueChange={(v) => change("newMatterAccess", v as NewMatterAccess)}
            options={ACCESS_CHOICES.map((a) => ({ value: a, label: ACCESS_WORDS[a], hint: ACCESS_USES[a] }))}
          />
          <GroupError id={`${id}-access-error`} error={errors.newMatterAccess} />
        </div>
      </Section>

      {failure ? <Callout tone="danger">{failure}</Callout> : null}
      <div className="flex items-center justify-end gap-3">
        {dirty && !saving ? <span className="text-sm text-muted">Unsaved changes</span> : null}
        <Button type="submit" variant="primary" disabled={!dirty} loading={saving}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

function GroupError({ id, error }: { id: string; error?: string }) {
  return error ? (
    <p id={id} className="text-xs text-danger">
      {error}
    </p>
  ) : null;
}

/** Pills that each turn one value on or off, with a check on the chosen ones. */
export function ToggleGroup<T extends string>({
  label,
  options,
  value,
  error,
  groupRef,
  onToggle,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: readonly T[];
  error?: string;
  groupRef: (el: HTMLElement | null) => void;
  onToggle: (id: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink" aria-hidden>
        {label}
      </span>
      <div ref={groupRef} role="group" aria-label={label} aria-describedby={error ? `${id}-error` : undefined} className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <button key={o.id} type="button" aria-pressed={on} onClick={() => onToggle(o.id)} className={clsx(pillClasses({ selected: on }), "cursor-pointer")}>
              {on ? <Check aria-hidden className="size-3.5 text-cta" strokeWidth={2.5} /> : null}
              {o.label}
            </button>
          );
        })}
      </div>
      <GroupError id={`${id}-error`} error={error} />
    </div>
  );
}

// ───────────────────────────── searchable lists ─────────────────────────────

interface Pickable {
  value: string;
  label: string;
  hint?: string;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const SHOWN = 50;

/** The options whose label or hint holds every word of `query`, at most SHOWN of them. */
function matching(options: readonly Pickable[], query: string): Pickable[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hits = words.length === 0 ? options : options.filter((o) => words.every((w) => fold(`${o.label} ${o.hint ?? ""}`).includes(w)));
  return hits.slice(0, SHOWN);
}

/**
 * A text field that filters a list: arrows move, Enter picks, Escape closes. The list scrolls within itself to
 * keep the active option in view.
 */
function PickInput({
  id,
  describedBy,
  invalid,
  inputRef,
  text,
  setText,
  options,
  placeholder,
  listLabel,
  onPick,
  onBlur,
  showAllOnFocus,
}: {
  id: string;
  describedBy?: string;
  invalid: boolean;
  inputRef: (el: HTMLElement | null) => void;
  text: string;
  setText: (text: string) => void;
  options: readonly Pickable[];
  placeholder: string;
  listLabel: string;
  onPick: (value: string) => void;
  onBlur?: () => void;
  /** Open the whole list on focus, not only once the person types. */
  showAllOnFocus?: (text: string) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const listId = `${id}-list`;
  const shown = useMemo(() => matching(options, query ?? ""), [options, query]);
  const expanded = open && shown.length > 0;
  const activeRef = useRef<HTMLLIElement | null>(null) as RefObject<HTMLLIElement | null>;

  useEffect(() => {
    if (expanded) scrollWithin(activeRef.current, { block: "nearest" });
  }, [active, expanded]);

  const pick = (o: Pickable) => {
    onPick(o.value);
    setOpen(false);
    setQuery(null);
  };

  return (
    <div className="relative max-w-md">
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && shown[active] ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        invalid={invalid}
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => {
          setOpen(true);
          setQuery(showAllOnFocus?.(e.currentTarget.value) ? "" : e.currentTarget.value);
          setActive(0);
        }}
        onBlur={() => {
          setOpen(false);
          setQuery(null);
          onBlur?.();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) return setOpen(true);
            setActive((i) => (e.key === "ArrowDown" ? Math.min(shown.length - 1, i + 1) : Math.max(0, i - 1)));
          } else if (e.key === "Enter") {
            // Picks the active match instead of sending the form; with no list open, Enter does nothing here.
            e.preventDefault();
            if (expanded && shown[active]) pick(shown[active]!);
          } else if (e.key === "Escape" && expanded) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label={listLabel}
        hidden={!expanded}
        className={clsx(floating, "absolute inset-x-0 top-full z-10 mt-1 max-h-64 overflow-y-auto")}
      >
        {/* Options exist only while the list is open: the server never draws them, so nothing that depends on its clock
            (a time zone's offset) has to match the browser's. */}
        {(expanded ? shown : []).map((o, i) => (
          <li
            key={o.value}
            id={`${listId}-${i}`}
            ref={i === active ? activeRef : undefined}
            role="option"
            aria-selected={i === active}
            // Keeps the keyboard in the field while the pointer picks.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(o)}
            className={clsx("flex min-h-9 cursor-pointer items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-sm", i === active && "bg-surface")}
          >
            <span className="truncate text-ink">{o.label}</span>
            {o.hint ? <span className="shrink-0 text-xs text-muted">{o.hint}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────────── time zone ─────────────────────────────

/** "America/Argentina/Buenos_Aires" → "Buenos Aires". */
const cityOf = (tz: string) => (tz.split("/").at(-1) ?? tz).replaceAll("_", " ");

function offsetOf(tz: string): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName");
    return part?.value.replace("-", "−") ?? "";
  } catch {
    return "";
  }
}

/** A time zone as a city with its region and offset. */
const zoneOption = (tz: string): Pickable => ({
  value: tz,
  label: cityOf(tz),
  hint: tz === "UTC" ? "UTC" : `${tz.replaceAll("_", " ")} · ${offsetOf(tz)}`,
});

function ZoneField({
  value,
  zones,
  error,
  inputRef,
  onPick,
}: {
  value: string;
  zones: readonly string[];
  error?: string;
  inputRef: (el: HTMLElement | null) => void;
  onPick: (tz: string) => void;
}) {
  const [text, setText] = useState(cityOf(value));
  const options = useMemo(() => zones.map(zoneOption), [zones]);
  return (
    <Field label="Time zone" error={error} hint={error ? undefined : value.replaceAll("_", " ")}>
      {(ids) => (
        <PickInput
          id={ids.id}
          describedBy={ids.describedBy}
          invalid={ids.invalid}
          inputRef={inputRef}
          text={text}
          setText={setText}
          options={options}
          placeholder="Search by city"
          listLabel="Time zones"
          showAllOnFocus={(t) => t === cityOf(value)}
          onPick={(tz) => {
            setText(cityOf(tz));
            onPick(tz);
          }}
          // A search that wasn't picked from goes back to the chosen zone.
          onBlur={() => setText(cityOf(value))}
        />
      )}
    </Field>
  );
}

// ───────────────────────────── states ─────────────────────────────

const STATE_OPTIONS: Pickable[] = US_STATES.map((s) => ({ value: s.code, label: s.name, hint: s.code }));

export function StatesField({
  value,
  error,
  inputRef,
  onChange,
  hint = "Where the firm's lawyers are admitted to practice.",
}: {
  value: readonly string[];
  error?: string;
  inputRef: (el: HTMLElement | null) => void;
  onChange: (codes: string[]) => void;
  /** The line under the field (onboarding says it to a solo lawyer differently). */
  hint?: string;
}) {
  const [text, setText] = useState("");
  const options = useMemo(() => STATE_OPTIONS.filter((o) => !value.includes(o.value)), [value]);
  const inOrder = (codes: Set<string>) => US_STATES.map((s) => s.code).filter((c) => codes.has(c));
  return (
    <Field label="States" error={error} hint={error ? undefined : hint}>
      {(ids) => (
        <div className="flex flex-col gap-2">
          {value.length > 0 ? (
            <ul aria-label="Chosen states" className="flex flex-wrap gap-1.5">
              {value.map((code) => (
                <li key={code}>
                  <Chip
                    data-state-chip=""
                    label={STATE_NAME.get(code) ?? code}
                    onRemove={() => onChange(inOrder(new Set(value.filter((c) => c !== code))))}
                  />
                </li>
              ))}
            </ul>
          ) : null}
          <PickInput
            id={ids.id}
            describedBy={ids.describedBy}
            invalid={ids.invalid}
            inputRef={inputRef}
            text={text}
            setText={setText}
            options={options}
            placeholder="Add a state"
            listLabel="States"
            onPick={(code) => {
              setText("");
              onChange(inOrder(new Set([...value, code])));
            }}
          />
        </div>
      )}
    </Field>
  );
}
