"use client";

import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { addParty, findParties, type FoundParty, type PartyField, type PartyWho } from "@/app/(paper)/(app)/matters/actions";
import type { PartyRole } from "@/server/crm/conflicts";
import { useShell } from "../shell/shell-context";
import { Button, Callout, DialogClose, Field, Input, Radios, Select, Sheet } from "../ui";
import { PARTY_ROLE, PARTY_ROLE_ORDER, SEARCHED } from "./record-parts";

/*
 * Add party, from a matter's Parties card: who (a person or client found by name, an organization
 * typed in, or someone new to People), then their role. A name the matter's last conflict search
 * didn't include means a new search is due, and on a cleared matter it puts conflicts on hold for the
 * conflicts reviewer. The sheet says so before it happens.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";
const ROLE_OPTIONS = PARTY_ROLE_ORDER.map((r) => ({ value: r, label: PARTY_ROLE[r] }));
const REOPENS = "A new conflict search is due once this party is added.";
const HOLDS = "Conflicts go on hold: the conflicts reviewer decides whether to reopen the check.";

export interface PartyMatter {
  id: string;
  number: string;
  name: string;
  /** Its conflicts were searched or cleared: a new name in the search makes the next search due. */
  searched: boolean;
  /** Its conflicts are cleared: a new name puts them on hold for the conflicts reviewer. */
  cleared?: boolean;
}

export function AddPartySheet({
  matter,
  open,
  onOpenChange,
  opener,
  onAdded,
}: {
  matter: PartyMatter;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard goes back to when the sheet closes. */
  opener: React.RefObject<HTMLElement | null>;
  onAdded: () => void;
}) {
  const formId = useId();
  const [saving, setSaving] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add party"
      description={`${matter.number} ${matter.name}`}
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
            Add party
          </Button>
        </>
      }
    >
      {open ? <AddParty formId={formId} matter={matter} onSaving={setSaving} onAdded={onAdded} /> : null}
    </Sheet>
  );
}

interface NewPerson {
  firstName: string;
  lastName: string;
  email: string;
  company: string;
}

const NOBODY: NewPerson = { firstName: "", lastName: "", email: "", company: "" };

/** Names compared as people read them: case, accents and spacing aside. */
const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function AddParty({ formId, matter, onSaving, onAdded }: { formId: string; matter: PartyMatter; onSaving: (saving: boolean) => void; onAdded: () => void }) {
  const { notify } = useShell();
  const form = useRef<HTMLFormElement>(null);
  const matches = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const latest = useRef(0);

  const [query, setQuery] = useState("");
  /** What the latest finished search found; null before the first. */
  const [found, setFound] = useState<FoundParty[] | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [role, setRole] = useState<PartyRole | "">("");
  const [person, setPerson] = useState<NewPerson>(NOBODY);
  const [errors, setErrors] = useState<Partial<Record<PartyField, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const typed = query.trim();
  const searching = typed.length >= 2;

  useEffect(() => {
    if (!searching) return;
    const ask = ++latest.current;
    const timer = setTimeout(async () => {
      try {
        const results = await findParties({ matterId: matter.id, query: typed });
        if (ask !== latest.current) return;
        setFound(results);
        setSearchFailed(false);
      } catch {
        if (ask === latest.current) setSearchFailed(true);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [typed, searching, matter.id]);

  const shown = searching ? found : null;
  // A name already in the firm's records is added as that record, not typed in a second time.
  const offerOrganization = searching && !typed.includes("@") && !(shown ?? []).some((f) => fold(f.name) === fold(typed));
  const options = [
    ...(shown ?? []).map((f) => ({ value: `${f.kind}:${f.id}`, label: f.name, hint: f.detail ?? undefined })),
    ...(offerOrganization ? [{ value: "organization", label: `“${typed}”`, hint: "A new organization, named only on this matter" }] : []),
    { value: "new", label: "Create a person", hint: "Someone new to People" },
  ];
  // What was chosen, while it's still offered: a match the search no longer finds isn't added unseen.
  const chosen = options.some((o) => o.value === choice) ? choice : null;
  const reopens = matter.searched && role !== "" && SEARCHED.has(role);

  const clear = (field: PartyField) => {
    if (errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
  };

  const choose = (value: string) => {
    setChoice(value);
    clear("who");
    // "Create a person" after typing their name: the name starts the form.
    if (value === "new" && person === NOBODY && typed) {
      const words = typed.split(/\s+/);
      setPerson(typed.includes("@") ? { ...NOBODY, email: typed } : { ...NOBODY, firstName: words[0] ?? "", lastName: words.slice(1).join(" ") });
    }
  };

  const show = (next: Partial<Record<PartyField, string>>) => {
    setErrors(next);
    // Once React has marked the fields, the keyboard goes to the first one to fix.
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const submit = async () => {
    if (busy.current) return;
    const missing: Partial<Record<PartyField, string>> = {};
    if (!chosen) missing.who = typed ? "Choose who to add: a match, the organization, or Create a person." : "Search for who to add, or type an organization's name.";
    if (chosen === "new" && !person.firstName.trim()) missing.firstName = "Enter a first name.";
    if (!role) missing.role = "Choose a role.";
    if (!chosen || !role || Object.keys(missing).length) return show(missing);

    const [kind, id] = chosen.split(":") as ["person" | "client", string];
    const who: PartyWho = chosen === "organization" ? { kind: "organization", name: typed } : chosen === "new" ? { kind: "new", ...person } : { kind, id };
    busy.current = true;
    onSaving(true);
    setFailed(null);
    try {
      const result = await addParty({ matterId: matter.id, role, who });
      if (result.ok) {
        notify("Party added");
        onAdded();
      } else if (result.field) show({ [result.field]: result.message });
      else setFailed(result.message);
    } catch {
      setFailed(OFFLINE);
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  const personField = (key: keyof NewPerson, label: string, props: React.ComponentProps<"input"> = {}) => (
    <Field label={label} error={errors[key]}>
      {(ids) => (
        <Input
          id={ids.id}
          value={person[key]}
          onChange={(e) => {
            setPerson((p) => ({ ...p, [key]: e.target.value }));
            clear(key);
          }}
          aria-describedby={ids.describedBy}
          aria-invalid={ids.invalid || undefined}
          autoComplete="off"
          {...props}
        />
      )}
    </Field>
  );

  return (
    <form
      id={formId}
      ref={form}
      noValidate
      aria-label="Add party"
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
      className="flex flex-col gap-5"
    >
      {failed ? <Callout tone="danger">{failed}</Callout> : null}

      <div className="flex flex-col gap-2">
        <Field label="Who" error={errors.who}>
          {(ids) => (
            <Input
              id={ids.id}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                clear("who");
              }}
              onKeyDown={(e) => {
                // Enter goes to the matches, rather than sending the form half filled in.
                if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                const list = matches.current;
                (list?.querySelector<HTMLElement>('[role="radio"][data-state="checked"]') ?? list?.querySelector<HTMLElement>('[role="radio"]'))?.focus();
              }}
              placeholder="A person, client or organization"
              leading={<Search aria-hidden />}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              maxLength={200}
              autoComplete="off"
              autoFocus
            />
          )}
        </Field>
        <p className="text-xs text-muted" aria-live="polite">
          {searchFailed
            ? "Couldn't search. Check your connection and try again."
            : !searching
              ? "Search People and the firm's clients, or type an organization's name."
              : shown === null
                ? "Searching…"
                : shown.length
                  ? null
                  : `No one in People or the firm's clients matches “${typed}”.`}
        </p>
        <div ref={matches}>
          <Radios aria-label="Who to add" value={chosen ?? ""} onValueChange={choose} options={options} />
        </div>
      </div>

      {chosen === "new" ? (
        <fieldset className="flex flex-col gap-3 rounded-md border border-line p-3">
          <legend className="px-1 text-xs font-medium text-muted">New person</legend>
          <div className="grid grid-cols-2 gap-3">
            {personField("firstName", "First name", { maxLength: 100 })}
            {personField("lastName", "Last name", { maxLength: 100 })}
          </div>
          {personField("email", "Email", { type: "email", maxLength: 320 })}
          {personField("company", "Company", { maxLength: 200 })}
        </fieldset>
      ) : null}

      <Field label="Role" error={errors.role} hint={reopens ? (matter.cleared ? HOLDS : REOPENS) : undefined}>
        {(ids) => (
          <Select
            id={ids.id}
            value={role}
            onValueChange={(v) => {
              setRole(v as PartyRole);
              clear("role");
            }}
            options={ROLE_OPTIONS}
            placeholder="Choose a role"
            invalid={ids.invalid}
            aria-describedby={ids.describedBy}
          />
        )}
      </Field>
    </form>
  );
}
