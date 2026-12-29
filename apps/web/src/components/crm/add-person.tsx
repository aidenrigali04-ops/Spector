"use client";

import { CONTACT_ROLES } from "@spector/core";
import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  addPerson,
  findPeople,
  linkPerson,
  type ContactRole,
  type FoundPerson,
  type PersonField,
} from "@/app/(paper)/(app)/clients/connect-actions";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, Callout, Checkbox, DialogClose, Field, Input, Sheet } from "../ui";
import { usePasteFill } from "./paste-fill";
import { ROLE_LABEL } from "./record-parts";

/*
 * Add person, from a client's People card, as HubSpot's: find them among the people with no client
 * (the search comes first, so no one is entered twice), or create them with their roles below.
 * Either way they join the client, and the toast says "Person added". Creating them can start from
 * something pasted (./paste-fill.tsx).
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

export function AddPersonSheet({
  client,
  open,
  onOpenChange,
  opener,
  onAdded,
  paste = false,
}: {
  client: { id: string; name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard goes back to when the sheet closes. */
  opener: React.RefObject<HTMLElement | null>;
  onAdded: () => void;
  /** Whether someone can be read from pasted text: not at a client who said no to AI use. */
  paste?: boolean;
}) {
  const formId = useId();
  const [saving, setSaving] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add person"
      description={client.name}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        if (opener.current?.isConnected) opener.current.focus();
      }}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Create person
          </Button>
        </>
      }
    >
      {open ? (
        <AddPerson formId={formId} client={client} onSaving={setSaving} onAdded={onAdded} paste={paste} />
      ) : null}
    </Sheet>
  );
}

interface Values {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  title: string;
  roles: ContactRole[];
}

/** Each box, by the property it fills. */
const BOX = { first_name: "firstName", last_name: "lastName", email: "email", phone: "phone", title: "title" } as const;

const EMPTY: Values = { firstName: "", lastName: "", email: "", phone: "", title: "", roles: [] };

function AddPerson({
  formId,
  client,
  onSaving,
  onAdded,
  paste,
}: {
  formId: string;
  client: { id: string; name: string };
  onSaving: (saving: boolean) => void;
  onAdded: () => void;
  paste: boolean;
}) {
  const { notify } = useShell();

  // ── find ──
  const [query, setQuery] = useState("");
  /** Null until the first search is back. */
  const [found, setFound] = useState<FoundPerson[] | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  /** Bumped to read the list again, after someone in it turned out to be taken. */
  const [round, setRound] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const ask = ++latest.current;
    const timer = setTimeout(
      async () => {
        try {
          const people = await findPeople(query);
          if (ask !== latest.current) return;
          setFound(people);
          setSearchFailed(false);
        } catch {
          if (ask === latest.current) setSearchFailed(true);
        }
      },
      query ? 150 : 0,
    );
    return () => clearTimeout(timer);
  }, [query, round]);

  const add = async (person: FoundPerson) => {
    if (adding) return;
    setAdding(person.id);
    setRefused(null);
    try {
      const result = await linkPerson({ clientId: client.id, personId: person.id, roles: [] });
      if (result.ok) {
        notify("Person added");
        onAdded();
        return;
      }
      setRefused(result.message);
      setRound((r) => r + 1);
    } catch {
      setRefused(OFFLINE);
    } finally {
      setAdding(null);
    }
  };

  // ── create ──
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<PersonField, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef(false);
  const fields = {
    firstName: useRef<HTMLInputElement>(null),
    lastName: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    phone: useRef<HTMLInputElement>(null),
    title: useRef<HTMLInputElement>(null),
  };

  const pasted = usePasteFill({
    on: paste,
    object: "person",
    clientId: client.id,
    noun: "Create person",
    form: {
      values: Object.fromEntries(Object.entries(BOX).map(([property, key]) => [property, values[key]])),
      fill: (v) => {
        setValues((all) => ({ ...all, ...Object.fromEntries(Object.entries(v).map(([property, value]) => [BOX[property as keyof typeof BOX], value])) }));
        setErrors({});
      },
    },
  });

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    const property = Object.entries(BOX).find(([, box]) => box === key)?.[0];
    if (property) pasted.edited(property);
    setValues((v) => ({ ...v, [key]: value }));
    if (key in errors) setErrors((all) => ({ ...all, [key]: undefined }));
  };

  const show = (field: PersonField, message: string) => {
    setErrors({ [field]: message });
    fields[field].current?.focus();
  };

  /** "Create Ilse Varga" from an empty search: the typed name (or email) starts the form. */
  const startFrom = (typed: string) => {
    const text = typed.trim();
    const next = text.includes("@")
      ? { ...values, email: text }
      : {
          ...values,
          firstName: text.split(/\s+/)[0] ?? "",
          lastName: text.split(/\s+/).slice(1).join(" "),
        };
    setValues(next);
    for (const [property, box] of Object.entries(BOX)) if (next[box] !== values[box]) pasted.edited(property);
    setErrors({});
    const empty = (["firstName", "lastName", "email", "phone", "title"] as const).find(
      (f) => !next[f],
    );
    // After React has put the values in the fields.
    requestAnimationFrame(() => fields[empty ?? "title"].current?.focus());
  };

  const submit = async () => {
    if (busy.current) return;
    if (!values.firstName.trim()) return show("firstName", "Enter a first name.");
    if (pasted.stops()) return;
    busy.current = true;
    onSaving(true);
    setFailed(null);
    try {
      const result = await addPerson({ clientId: client.id, ...values, extras: pasted.values });
      if (result.ok) {
        notify("Person added");
        onAdded();
      } else if (result.field) show(result.field, result.message);
      else setFailed(result.message);
    } catch {
      setFailed(OFFLINE);
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  const typed = query.trim();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Field label="Find someone in People">
          {(ids) => (
            <Input
              id={ids.id}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, email or phone"
              leading={<Search aria-hidden />}
              autoComplete="off"
              autoFocus
            />
          )}
        </Field>
        {refused ? (
          <p role="alert" className="text-sm text-danger">
            {refused}
          </p>
        ) : null}
        {searchFailed ? (
          <p className="text-sm text-danger">
            Couldn&apos;t search People. Check your connection and try again.
          </p>
        ) : found === null ? (
          <p className="text-sm text-muted">Looking in People…</p>
        ) : found.length ? (
          <>
            {typed ? null : <p className="text-xs text-muted">Recently added to People</p>}
            <ul aria-label="People with no client" className="-mx-1 flex flex-col">
              {found.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-2.5 rounded-md px-1 py-1.5 hover:bg-surface"
                >
                  <Avatar name={p.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                    {p.title || p.company || p.email ? (
                      <p className="truncate text-xs text-muted">
                        {[p.title, p.company].filter(Boolean).join(", ") || p.email}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    aria-label={`Add ${p.name}`}
                    loading={adding === p.id}
                    disabled={adding !== null && adding !== p.id}
                    onClick={() => void add(p)}
                  >
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : typed ? (
          <p className="text-sm text-muted">
            No one without a client matches &ldquo;{typed}&rdquo;.{" "}
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 align-baseline"
              onClick={() => startFrom(typed)}
            >
              Create {typed.includes("@") ? "someone with this email" : typed}
            </Button>
          </p>
        ) : (
          <p className="text-sm text-muted">
            Everyone in People is at a client. Create someone below.
          </p>
        )}
      </div>

      <form
        id={formId}
        noValidate
        aria-labelledby={`${formId}-heading`}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.defaultPrevented) {
            e.preventDefault();
            void submit();
          }
        }}
        className="flex flex-col gap-4 border-t border-line pt-5"
      >
        <h3 id={`${formId}-heading`} className="text-sm font-semibold text-ink">
          Create person
        </h3>
        {pasted.panel}
        {failed ? <Callout tone="danger">{failed}</Callout> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" hint={pasted.under("first_name")} error={errors.firstName}>
            {(ids) => (
              <Input
                ref={fields.firstName}
                id={ids.id}
                className={pasted.marked("first_name")}
                value={values.firstName}
                onChange={(e) => set("firstName", e.target.value)}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid || undefined}
                maxLength={100}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Last name" hint={pasted.under("last_name")} error={errors.lastName}>
            {(ids) => (
              <Input
                ref={fields.lastName}
                id={ids.id}
                className={pasted.marked("last_name")}
                value={values.lastName}
                onChange={(e) => set("lastName", e.target.value)}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid || undefined}
                maxLength={100}
                autoComplete="off"
              />
            )}
          </Field>
        </div>
        <Field label="Email" hint={pasted.under("email")} error={errors.email}>
          {(ids) => (
            <Input
              ref={fields.email}
              id={ids.id}
              type="email"
              className={pasted.marked("email")}
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              autoComplete="off"
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone" hint={pasted.under("phone")} error={errors.phone}>
            {(ids) => (
              <Input
                ref={fields.phone}
                id={ids.id}
                type="tel"
                className={pasted.marked("phone")}
                value={values.phone}
                onChange={(e) => set("phone", e.target.value)}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid || undefined}
                maxLength={40}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Title" hint={pasted.under("title")} error={errors.title}>
            {(ids) => (
              <Input
                ref={fields.title}
                id={ids.id}
                className={pasted.marked("title")}
                value={values.title}
                onChange={(e) => set("title", e.target.value)}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid || undefined}
                maxLength={120}
                autoComplete="off"
              />
            )}
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-ink">Roles at {client.name}</legend>
          {CONTACT_ROLES.map((role) => (
            <RoleCheck
              key={role}
              label={ROLE_LABEL[role]}
              checked={values.roles.includes(role)}
              onChange={(on) =>
                set(
                  "roles",
                  CONTACT_ROLES.filter((r) => (r === role ? on : values.roles.includes(r))),
                )
              }
            />
          ))}
        </fieldset>
        {pasted.extras}
        {pasted.notice}
      </form>
    </div>
  );
}

function RoleCheck({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <label htmlFor={id} className="text-sm text-ink">
        {label}
      </label>
    </div>
  );
}
