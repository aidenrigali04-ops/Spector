"use client";

import type { ClientStatus, SuggestedNumber } from "@spector/core";
import { clsx } from "clsx";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, Suspense, use, useContext, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createMatter, type MatterField } from "@/app/(paper)/(app)/clients/connect-actions";
import { nextNumberFor } from "@/app/(paper)/(app)/matters/actions";
import type { PickableClient } from "@/server/crm/clients";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, Callout, DialogClose, Field, floating, Input, Monogram, Select, Sheet, Spinner } from "../ui";
import { STATUS_WORD } from "./record-parts";

/*
 * Create matter: from a client's Matters card, for that client; from the Matters index, for a client
 * picked here. A name, the next number as the firm numbers its matters (only a suggestion, and none
 * where only a person knows), the client's practice area and its responsible attorney as the lead.
 * The matter starts in intake, as a new lead.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";
const NO_PRACTICE = "none";

export interface MatterClient {
  id: string;
  name: string;
  practiceArea: string | null;
  responsibleId: string | null;
}

/** What the sheet offers when it opens from the index: the firm's attorneys (you first), its practice areas, and who you are. */
export interface CreateMatterOptions {
  attorneys: { value: string; label: string }[];
  practices: string[];
  viewerId: string;
}

const OptionsContext = createContext<Promise<CreateMatterOptions> | null>(null);

/** Gives Create matter on an index its choices, read once by the page and not waited on. */
export function CreateMatterProvider({ options, children }: { options: Promise<CreateMatterOptions>; children: React.ReactNode }) {
  return <OptionsContext value={options}>{children}</OptionsContext>;
}

/** Create matter on the Matters index: a client is picked in the sheet, and the new matter's record opens. */
export function CreateMatterButton() {
  const options = useContext(OptionsContext);
  if (!options) throw new Error("Create matter reads the firm's choices from a CreateMatterProvider.");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={opener} variant="primary" onClick={() => setOpen(true)}>
        Create matter
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <IndexSheet
            options={options}
            open={open}
            onOpenChange={setOpen}
            opener={opener}
            onCreated={(id) => {
              setOpen(false);
              router.push(`/matters/${id}`);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}

function IndexSheet({
  options,
  ...props
}: {
  options: Promise<CreateMatterOptions>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  opener: React.RefObject<HTMLElement | null>;
  onCreated: (id: string) => void;
}) {
  const { attorneys, practices, viewerId } = use(options);
  return <CreateMatterSheet client={null} attorneys={attorneys} practices={practices} viewerId={viewerId} {...props} />;
}

export function CreateMatterSheet({
  client,
  attorneys,
  practices,
  viewerId,
  open,
  onOpenChange,
  opener,
  onCreated,
}: {
  /** The client it's for; null to pick one in the sheet. */
  client: MatterClient | null;
  attorneys: { value: string; label: string }[];
  practices: string[];
  viewerId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard goes back to when the sheet closes. */
  opener: React.RefObject<HTMLElement | null>;
  onCreated: (id: string) => void;
}) {
  const formId = useId();
  const [saving, setSaving] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Create matter"
      description={client ? client.name : "For one of the firm's clients. It starts in intake, as a new lead."}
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
            Create matter
          </Button>
        </>
      }
    >
      {open ? (
        <MatterForm
          id={formId}
          client={client}
          attorneys={attorneys}
          practices={practices}
          viewerId={viewerId}
          onSaving={setSaving}
          onCreated={onCreated}
        />
      ) : null}
    </Sheet>
  );
}

type Values = { name: string; number: string; practice: string; leadId: string };

function MatterForm({
  id,
  client: given,
  attorneys,
  practices,
  viewerId,
  onSaving,
  onCreated,
}: {
  id: string;
  client: MatterClient | null;
  attorneys: { value: string; label: string }[];
  practices: string[];
  viewerId: string;
  onSaving: (saving: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const { notify } = useShell();
  const [picked, setPicked] = useState<PickableClient | null>(null);
  const client: MatterClient | null = given ?? picked;
  const lead = (who: string | null) => (who && attorneys.some((a) => a.value === who) ? who : null);
  /** What a client brings: its practice area and its responsible attorney as the lead. */
  const suggestions = (c: MatterClient | null) => ({
    practice: c?.practiceArea ?? NO_PRACTICE,
    // The client's responsible attorney leads, as a rule; else whoever opens it, if they can lead.
    leadId: lead(c?.responsibleId ?? null) ?? lead(viewerId) ?? "",
  });
  const [suggested, setSuggested] = useState(() => suggestions(given));
  const [values, setValues] = useState<Values>(() => ({ name: "", number: "", ...suggested }));
  /** The fields as they are by now, for a Create that has waited for the number. */
  const latest = useRef(values);
  /** The next number, from the server: only there is every matter of the firm. Null when there's nothing to go on. */
  const [offered, setOffered] = useState<SuggestedNumber | null>(null);
  const [asking, setAsking] = useState(Boolean(given));
  /** The one that's on its way. It never fails. */
  const answer = useRef<Promise<void> | null>(null);
  /** What the sheet last filled in. */
  const filled = useRef("");
  const [errors, setErrors] = useState<Partial<Record<MatterField | "client", string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef(false);
  const pickerField = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const numberField = useRef<HTMLInputElement>(null);
  const leadBox = useRef<HTMLDivElement>(null);

  const change = (to: Partial<Values>) => {
    latest.current = { ...latest.current, ...to };
    setValues(latest.current);
  };

  const set = (key: keyof Values, value: string) => {
    change({ [key]: value });
    const field = key === "practice" ? null : key;
    if (field && errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
  };

  /** Fills in the next number, unless the person has typed another. What was said about the one before goes with it. */
  const fill = (next: SuggestedNumber | null) => {
    const last = filled.current;
    filled.current = next?.number ?? "";
    setOffered(next);
    if (latest.current.number.trim() && latest.current.number !== last) return;
    change({ number: filled.current });
    if (next) setErrors((all) => ({ ...all, number: undefined }));
  };

  /** A newly picked client's suggestions replace the last ones, wherever the person hasn't changed them. */
  const pick = (next: PickableClient | null) => {
    if (next && next.id === picked?.id) return;
    setPicked(next);
    if (errors.client) setErrors((all) => ({ ...all, client: undefined }));
    answer.current = null;
    setAsking(Boolean(next));
    fill(null);
    const fresh = suggestions(next);
    const { practice, leadId } = latest.current;
    change({ practice: practice === suggested.practice ? fresh.practice : practice, leadId: leadId === suggested.leadId ? fresh.leadId : leadId });
    setSuggested(fresh);
  };

  const arrived = useEffectEvent((next: SuggestedNumber | null) => {
    setAsking(false);
    fill(next);
  });
  const clientId = client?.id ?? null;
  useEffect(() => {
    if (!clientId) return;
    let current = true;
    answer.current = nextNumberFor(clientId)
      .catch(() => null)
      .then((next) => {
        if (current) arrived(next);
      });
    return () => {
      current = false;
    };
  }, [clientId]);

  const show = (field: MatterField | "client", message: string) => {
    setErrors({ [field]: message });
    // Lead is a select: its button takes the keyboard.
    ({ client: pickerField.current, name: nameField.current, number: numberField.current, leadId: leadBox.current?.querySelector("button") })[field]?.focus();
  };

  const submit = async () => {
    if (busy.current) return;
    if (!client) return show("client", "Choose the client this matter is for.");
    if (!values.name.trim()) return show("name", "Give the matter a name.");
    busy.current = true;
    onSaving(true);
    setFailed(null);
    try {
      // The number may be on its way still: what's sent is what the field shows then. With another client picked
      // meanwhile, Create has to be pressed again.
      const coming = answer.current;
      if (!latest.current.number.trim()) await coming;
      if (answer.current !== coming) return;
      const { name, number, practice, leadId } = latest.current;
      if (!number.trim()) return show("number", "Give the matter a number.");
      if (!leadId) return show("leadId", "Choose who leads the matter.");
      const result = await createMatter({ clientId: client.id, name, number, practiceArea: practice === NO_PRACTICE ? null : practice, leadId });
      if (result.ok) {
        notify("Matter created");
        onCreated(result.id);
      } else if (result.field) show(result.field, result.message);
      else setFailed(result.message);
    } catch {
      setFailed(OFFLINE);
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  // The client's practice area is offered even when the firm's list no longer has it.
  const practiceOptions = [
    { value: NO_PRACTICE, label: "None" },
    ...[...new Set([...practices, ...(client?.practiceArea ? [client.practiceArea] : [])])].sort((a, b) => a.localeCompare(b)).map((p) => ({ value: p, label: p })),
  ];

  const numberHint = !client
    ? "Pick the client first: the number depends on it."
    : asking
      ? values.number.trim()
        ? null
        : "Finding the next number…"
      : !offered
        ? "Type the number your firm would give it."
        : values.number !== offered.number
          ? null
          : offered.follows === "firm"
            ? "Next in the firm's numbering. You can change it."
            : "Next in this client's numbering. You can change it.";

  return (
    <form
      id={id}
      noValidate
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
      {given ? null : <ClientPicker inputRef={pickerField} picked={picked} onPick={pick} error={errors.client} />}
      <Field label="Name" error={errors.name}>
        {(ids) => (
          <Input
            ref={nameField}
            id={ids.id}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            maxLength={200}
            autoComplete="off"
            autoFocus={Boolean(given)}
          />
        )}
      </Field>
      <Field label="Number" error={errors.number} hint={numberHint}>
        {(ids) => (
          <Input
            ref={numberField}
            id={ids.id}
            value={values.number}
            onChange={(e) => set("number", e.target.value)}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            className="tabular-nums"
          />
        )}
      </Field>
      <Field label="Practice area">{(ids) => <Select id={ids.id} value={values.practice} onValueChange={(v) => set("practice", v)} options={practiceOptions} />}</Field>
      <div ref={leadBox}>
        <Field label="Lead" error={errors.leadId} hint={values.leadId && values.leadId !== viewerId ? "They join the matter's team as a lead." : undefined}>
          {(ids) => (
            <Select
              id={ids.id}
              value={values.leadId}
              onValueChange={(v) => set("leadId", v)}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              options={attorneys.map((a) => ({ value: a.value, label: a.label, hint: a.value === viewerId ? "You" : undefined }))}
            />
          )}
        </Field>
      </div>
    </form>
  );
}

/** How long typing rests before the picker searches. */
const SEARCH_DELAY = 150;

type Found = { state: "idle" } | { state: "searching" } | { state: "found"; clients: PickableClient[] } | { state: "failed" };

/**
 * The client a new matter is for, found by typing part of its name, email, phone or a matter number,
 * as a combobox: the arrows move through the matches, Enter picks one, Esc closes the list.
 */
function ClientPicker({
  inputRef,
  picked,
  onPick,
  error,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  picked: PickableClient | null;
  onPick: (client: PickableClient | null) => void;
  error?: string;
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<Found>({ state: "idle" });
  const [active, setActive] = useState(0);
  const asked = useRef(0);

  // Each search answers the latest words only: an earlier, slower answer is dropped.
  const search = (q: string) => {
    const ask = ++asked.current;
    setFound((f) => (f.state === "found" ? f : { state: "searching" }));
    window.setTimeout(async () => {
      if (ask !== asked.current) return;
      try {
        const res = await fetch("/api/crm/clients/search", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ q }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const { clients } = (await res.json()) as { clients: PickableClient[] };
        if (ask === asked.current) {
          setFound({ state: "found", clients });
          setActive(0);
        }
      } catch {
        if (ask === asked.current) setFound({ state: "failed" });
      }
    }, SEARCH_DELAY);
  };

  useEffect(() => () => void (asked.current += 1), []);

  const clients = found.state === "found" ? found.clients : [];
  const expanded = open && found.state !== "idle";
  const optionId = (i: number) => `${listId}-${i}`;

  const choose = (client: PickableClient) => {
    setText(client.name);
    setOpen(false);
    onPick(client);
  };

  return (
    <Field label="Client" error={error}>
      {(ids) => (
        <div className="relative">
          <Input
            ref={inputRef}
            id={ids.id}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={expanded && clients[active] ? optionId(active) : undefined}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            value={text}
            placeholder="Search the firm's clients"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            // Never without a mark: with one only once a client is picked, the field would be made anew, and take the keyboard back.
            leading={picked ? <PickedMark client={picked} /> : <Search aria-hidden />}
            trailing={found.state === "searching" && open ? <Spinner className="size-3.5 text-icon" /> : undefined}
            onFocus={() => {
              setOpen(true);
              if (found.state === "idle") search(text);
            }}
            onBlur={() => setOpen(false)}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
              if (picked) onPick(null);
              search(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!expanded) return setOpen(true);
                if (!clients.length) return;
                setActive((i) => (e.key === "ArrowDown" ? Math.min(clients.length - 1, i + 1) : Math.max(0, i - 1)));
              } else if (e.key === "Enter" && expanded && clients[active]) {
                // Picks the match instead of sending the form.
                e.preventDefault();
                choose(clients[active]!);
              } else if (e.key === "Escape" && expanded) {
                // Closes the list, not the sheet.
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
          <ul
            id={listId}
            role="listbox"
            aria-label="Clients"
            hidden={!expanded}
            className={clsx(floating, "absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto")}
          >
            {clients.map((c, i) => (
              <li
                key={c.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                // Keeps the keyboard in the field while the pointer picks.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(c)}
                className={clsx("flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5", i === active && "bg-surface")}
              >
                {c.kind === "person" ? <Avatar name={c.name} size="xs" className="size-5! text-2xs! tracking-tight" /> : <Monogram name={c.name} />}
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{c.name}</span>
                  <span className="block text-xs text-muted">{describe(c.kind, c.status)}</span>
                </span>
              </li>
            ))}
            {found.state === "found" && !clients.length ? (
              <li role="presentation" className="px-2 py-1.5 text-sm text-muted">
                {text.trim() ? "No clients match. Check the spelling, or create the client first." : "The firm has no clients yet. Create the client first."}
              </li>
            ) : null}
            {found.state === "failed" ? (
              <li role="presentation" className="px-2 py-1.5 text-sm text-danger">
                Couldn&apos;t search the clients. Check your connection and type again.
              </li>
            ) : null}
          </ul>
        </div>
      )}
    </Field>
  );
}

const describe = (kind: PickableClient["kind"], status: ClientStatus) => `${kind === "person" ? "Person" : "Organization"} · ${STATUS_WORD[status]}`;

function PickedMark({ client }: { client: PickableClient }) {
  return client.kind === "person" ? <Avatar name={client.name} size="xs" className="size-5! text-2xs! tracking-tight" /> : <Monogram name={client.name} className="size-4! text-2xs! tracking-tight" />;
}
