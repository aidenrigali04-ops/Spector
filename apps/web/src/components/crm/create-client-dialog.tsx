"use client";

import { clsx } from "clsx";
import { CircleCheck, TriangleAlert } from "lucide-react";
import {
  createContext,
  Suspense,
  use,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createClient, type CreateClientField } from "@/app/(paper)/(app)/clients/actions";
import type { CreateClientOptions } from "@/server/crm/clients";
import type { ConflictHit } from "@/server/crm/conflicts";
import { useShell } from "../shell/shell-context";
import {
  Button,
  Callout,
  Checkbox,
  DialogClose,
  Field,
  Input,
  Segmented,
  Select,
  Sheet,
  Skeleton,
  Spinner,
} from "../ui";
import { useViewerOrNull } from "../viewer";
import { ConflictHitItem } from "./conflict-hits";
import { FormNotOpen, formFor, mailForm, type FormSent } from "./intake-form-link";
import { usePasteFill } from "./paste-fill";
import { STATUS_WORD } from "./record-parts";

/*
 * Create client, as HubSpot's create panel, with the check a firm runs before taking anyone on: as
 * the name is typed, Spector lists the clients, former clients and parties that share a word with
 * it. Hits don't block saving; the lawyer decides, and the database keeps the search it ran on the
 * saved name in the audit log as evidence. The lawyer sees the check before the client exists: sent
 * before the name's check is back, the form runs it at once and saves only if it's clear. Saved,
 * the client opens beside the list. Once an email is typed, it can also send them the firm's intake
 * form, the one for the practice area typed unless another is picked: an email with their link opens
 * in the lawyer's own mail app. It can start from something pasted (./paste-fill.tsx), which the
 * name's check then runs on as on a typed one.
 */

/** How long typing has to pause before the name is checked. */
const DEBOUNCE_MS = 250;
/** An address the save takes too. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const NONE = "none";

const OptionsContext = createContext<Promise<CreateClientOptions> | null>(null);

/** Hands Create client the firm's attorneys and practice areas, read once for the whole page. */
export function CreateClientProvider({
  options,
  children,
}: {
  options: Promise<CreateClientOptions>;
  children: React.ReactNode;
}) {
  return <OptionsContext value={options}>{children}</OptionsContext>;
}

/** `sending`: offers to send the new client the intake form too, where the page goes on to the client. */
export function CreateClientButton({ sending = false }: { sending?: boolean }) {
  const options = useContext(OptionsContext);
  if (!options)
    throw new Error("Create client reads the firm's choices from a CreateClientProvider.");
  const { notify, openRecord } = useShell();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const formId = useId();

  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="primary">Create client</Button>}
      title="Create client"
      description="Spector checks the name for conflicts as you type."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Create client
          </Button>
        </>
      }
    >
      <Suspense fallback={<FormSkeleton />}>
        <CreateClientForm
          id={formId}
          options={options}
          sending={sending}
          onSaving={setSaving}
          onCreated={(client, sent) => {
            setOpen(false);
            if (sent && !sent.ok) notify("Client created, but the intake form wasn't sent. To try again, press Send form on their page.", { tone: "danger" });
            else notify(sent ? "Client created. Press send in your mail app." : "Client created");
            openRecord({ kind: "client", id: client.id, label: client.name });
          }}
        />
      </Suspense>
    </Sheet>
  );
}

function CreateClientForm({
  id,
  options,
  sending,
  onSaving,
  onCreated,
}: {
  id: string;
  options: Promise<CreateClientOptions>;
  sending: boolean;
  onSaving: (saving: boolean) => void;
  /** `sent`: how sending the intake form went, when that was asked for. */
  onCreated: (client: { id: string; name: string }, sent?: FormSent) => void;
}) {
  const { attorneys, practices, viewerId, form: formReady, forms, paste = false } = use(options);
  /** Empty until it's chosen, which shows as an organization. */
  const [chosen, setChosen] = useState<"" | "organization" | "person">("");
  const kind = chosen || "organization";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<"lead" | "client">("lead");
  const [responsible, setResponsible] = useState(
    attorneys.some((a) => a.value === viewerId) ? viewerId : NONE,
  );
  const [practice, setPractice] = useState("");
  const [ticked, setTicked] = useState(false);
  /** Who the form can go to: nobody until there's an address. */
  const to = sending && EMAIL.test(email.trim()) ? email.trim() : null;
  /** The form picked by hand; without one, the practice area's goes. */
  const [picked, setPicked] = useState<string | null>(null);
  const toSend = (picked && forms.find((f) => (f.id ?? NONE) === picked)) || formFor(forms, practice);
  const [errors, setErrors] = useState<Partial<Record<CreateClientField, string>>>({});
  const pasted = usePasteFill({
    on: paste,
    object: "client",
    noun: "Create client",
    form: {
      values: { kind: chosen, name, email, phone },
      shown: { kind: "organization" },
      fill: (v) => {
        if (v.kind !== undefined) setChosen(v.kind as typeof chosen);
        if (v.name !== undefined) setName(v.name);
        if (v.email !== undefined) setEmail(v.email);
        if (v.phone !== undefined) setPhone(v.phone);
        setErrors({});
      },
    },
  });
  const [failed, setFailed] = useState<string | null>(null);
  const viewer = useViewerOrNull();
  const search = useConflictSearch(name);
  /** The check that stopped a save: hits, or a check that didn't run, not yet seen when it was sent. */
  const [stoppedOn, setStoppedOn] = useState<Found | null>(null);
  const fields = useRef(new Map<CreateClientField, HTMLInputElement>());
  /** The new client's id, made on the first try and kept for retries, so one form makes one client. */
  const key = useRef<string | null>(null);
  const busy = useRef(false);
  const practiceList = useId();

  const ref = (field: CreateClientField) => (el: HTMLInputElement | null) => {
    if (el) fields.current.set(field, el);
    else fields.current.delete(field);
  };
  const edit =
    (field: CreateClientField, set: (v: string) => void) =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      set(e.target.value);
      pasted.edited(field);
      if (errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
    };
  const show = (field: CreateClientField, message: string) => {
    setErrors({ [field]: message });
    fields.current.get(field)?.focus();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // A double click, or Enter pressed twice, sends the form once.
    if (busy.current) return;
    if (!name.trim()) return show("name", "Enter the client's name.");
    busy.current = true;
    onSaving(true);
    setFailed(null);
    // What Spector filled in and nobody has looked at stops it once, together with the check below.
    const unseen = pasted.stops();
    try {
      // Sent before the name's check was on screen (Enter pressed as it was typed): check it now,
      // and save only if it's clear. Hits, or a check that didn't run, wait for Create client again.
      if (search.q.length >= 2 && !search.current) {
        const checked = await search.now();
        if (!checked) return; // The name changed, or the sheet closed, while it was checked.
        if ("failed" in checked || checked.hits.length) return setStoppedOn(checked);
      }
      if (unseen) return;
      key.current ??= crypto.randomUUID();
      const result = await createClient({
        id: key.current,
        kind,
        name,
        email,
        phone,
        status,
        responsibleId: responsible === NONE ? null : responsible,
        practiceArea: practice,
        extras: pasted.values,
      });
      if ("id" in result) {
        const client = { id: result.id, name: name.trim(), kind, email: to };
        onCreated(client, ticked && to && formReady === "ready" ? await mailForm(client, toSend?.id ?? null, viewer?.firm.name) : undefined);
      }
      else if (result.field) show(result.field, result.error);
      else setFailed(result.error);
    } catch {
      setFailed("Couldn't create the client. Check your connection and try again.");
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  return (
    <form id={id} onSubmit={submit} noValidate className="flex flex-col gap-5">
      {pasted.panel}
      <Choice label="Type">
        <Segmented
          aria-label="Type"
          value={kind}
          onValueChange={(k) => {
            setChosen(k);
            pasted.edited("kind");
          }}
          options={[
            { value: "organization", label: "Organization" },
            { value: "person", label: "Person" },
          ]}
        />
        {pasted.under("kind")}
      </Choice>

      <div className="flex flex-col gap-3">
        <Field label="Name" hint={pasted.under("name")} error={errors.name}>
          {(ids) => (
            <Input
              ref={ref("name")}
              id={ids.id}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              className={pasted.marked("name")}
              value={name}
              onChange={edit("name", setName)}
              autoComplete="off"
              autoFocus
            />
          )}
        </Field>
        <ConflictCheck search={search} stopped={stoppedOn !== null && stoppedOn === search.current} />
      </div>

      <div className="flex flex-col gap-3">
        <Field label="Email" optional hint={pasted.under("email")} error={errors.email}>
          {(ids) => (
            <Input
              ref={ref("email")}
              id={ids.id}
              type="email"
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              className={pasted.marked("email")}
              value={email}
              onChange={edit("email", setEmail)}
              autoComplete="off"
            />
          )}
        </Field>
        {!to ? null : formReady === "ready" ? (
          <SendForm to={to} on={ticked} onChange={setTicked}>
            {forms.length > 1 ? (
              <Field label="Form to send">
                {(ids) => (
                  <Select
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    value={toSend?.id ?? NONE}
                    onValueChange={setPicked}
                    options={forms.map((f) => ({ value: f.id ?? NONE, label: f.name }))}
                  />
                )}
              </Field>
            ) : null}
          </SendForm>
        ) : (
          <FormNotOpen canPublish={formReady === "publish"} />
        )}
      </div>
      <Field label="Phone" optional hint={pasted.under("phone")} error={errors.phone}>
        {(ids) => (
          <Input
            ref={ref("phone")}
            id={ids.id}
            type="tel"
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            className={pasted.marked("phone")}
            value={phone}
            onChange={edit("phone", setPhone)}
            autoComplete="off"
          />
        )}
      </Field>

      <Choice label="Status">
        <Segmented
          aria-label="Status"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: "lead", label: STATUS_WORD.lead },
            { value: "client", label: STATUS_WORD.client },
          ]}
        />
      </Choice>

      <Field label="Responsible attorney">
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={responsible}
            onValueChange={setResponsible}
            options={[...attorneys, { value: NONE, label: "Unassigned" }]}
          />
        )}
      </Field>
      <Field label="Practice area" optional error={errors.practiceArea}>
        {(ids) => (
          <>
            <Input
              ref={ref("practiceArea")}
              id={ids.id}
              list={practiceList}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              value={practice}
              onChange={edit("practiceArea", setPractice)}
              autoComplete="off"
            />
            <datalist id={practiceList}>
              {practices.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </>
        )}
      </Field>

      {pasted.extras}
      {pasted.notice}
      {failed ? <Callout tone="danger">{failed}</Callout> : null}
    </form>
  );
}

/** Sends the new client the firm's intake form as they're created. Ticked, a firm with several says which. */
function SendForm({ to, on, onChange, children }: { to: string; on: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5 text-sm">
      <Checkbox id={id} className="mt-0.5" checked={on} onCheckedChange={(now) => onChange(now === true)} aria-describedby={`${id}-how`} />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block font-medium break-words text-ink">
          Send the intake form to {to}
        </label>
        <p id={`${id}-how`} className="text-muted">
          An email with their link opens in your mail app.
        </p>
        {on && children ? <div className="mt-3">{children}</div> : null}
      </div>
    </div>
  );
}

/** A single choice with its label above, as the fields have theirs. */
function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden className="text-sm font-medium text-ink">
        {label}
      </span>
      {children}
    </div>
  );
}

/* ───────────────────────────── the conflict check ───────────────────────────── */

type Found = { q: string; hits: ConflictHit[] } | { q: string; failed: true };

/** Asks which clients, former clients and parties share a word with the name. Null if cancelled. */
async function searchConflicts(q: string, signal: AbortSignal): Promise<Found | null> {
  try {
    const res = await fetch("/api/crm/conflicts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q }),
      signal,
    });
    if (!res.ok) throw new Error(`The conflict search answered ${res.status}`);
    const { hits } = (await res.json()) as { hits: ConflictHit[] };
    return { q, hits };
  } catch {
    return signal.aborted ? null : { q, failed: true };
  }
}

/**
 * Checks the name once typing pauses; a newer name cancels the check still on its way. `now` skips
 * the pause, for a form sent before it's over.
 */
function useConflictSearch(text: string) {
  const q = text.trim();
  const [found, setFound] = useState<Found | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The check of the name as it stands, so `now` can start it early or join it on its way. */
  const pending = useRef<{ q: string; run: () => Promise<Found | null> } | null>(null);

  useEffect(() => {
    if (q.length < 2) return;
    const controller = new AbortController();
    let request: Promise<Found | null> | undefined;
    const run = () =>
      (request ??= searchConflicts(q, controller.signal).then((result) => {
        if (result && !controller.signal.aborted) setFound(result);
        return result;
      }));
    const timer = window.setTimeout(() => void run(), DEBOUNCE_MS);
    pending.current = { q, run };
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      pending.current = null;
    };
  }, [q, attempt]);

  /** The name's check, once it's back. */
  const current = found?.q === q ? found : null;
  /** The name's check without the pause: the one already back, or the one on its way. */
  const now = (): Promise<Found | null> => {
    if (current) return Promise.resolve(current);
    return pending.current?.q === q ? pending.current.run() : Promise.resolve(null);
  };
  const retry = () => {
    setFound(null);
    setAttempt((n) => n + 1);
  };
  return { q, found, current, now, retry };
}

function ConflictCheck({
  search,
  stopped,
}: {
  search: ReturnType<typeof useConflictSearch>;
  /** A save waits on this check: say so beside it. */
  stopped: boolean;
}) {
  const { q, found, current, retry } = search;
  const id = useId();
  // While a newer name is checked, the last list stays, dimmed, rather than flickering away.
  const shown = current ?? (found && "hits" in found ? found : null);
  const checking = q.length >= 2 && !current;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-md border border-line bg-surface/40"
    >
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">
          Conflict check
        </h3>
        {checking ? (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Spinner className="size-3 text-icon" />
            Checking
          </span>
        ) : null}
      </div>
      <div className="px-3 pt-1 pb-3">
        {q.length < 2 ? (
          <p className="text-sm text-muted">
            Type the name to check it against your clients, former clients and parties.
          </p>
        ) : current && "failed" in current ? (
          <>
            <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-warn">
              <TriangleAlert aria-hidden className="size-4 shrink-0" />
              The conflict check didn&apos;t run.
              <Button variant="link" size="sm" onClick={retry}>
                Try again
              </Button>
            </p>
            {stopped ? (
              <NotSaved>Not saved yet. Try the check again, or press Create client to save anyway.</NotSaved>
            ) : null}
          </>
        ) : shown && "hits" in shown ? (
          <div
            className={clsx(
              "transition-opacity duration-[var(--dur-fast)]",
              checking && "opacity-60",
            )}
          >
            <p
              role="status"
              className={clsx(
                "flex items-center gap-1.5 text-sm font-medium",
                shown.hits.length ? "text-warn" : "text-ok",
              )}
            >
              {shown.hits.length ? (
                <TriangleAlert aria-hidden className="size-4 shrink-0" />
              ) : (
                <CircleCheck aria-hidden className="size-4 shrink-0" />
              )}
              {shown.hits.length
                ? `${shown.hits.length === 50 ? "50 or more" : shown.hits.length} possible ${shown.hits.length === 1 ? "conflict" : "conflicts"}`
                : "No matches in clients, former clients or parties"}
            </p>
            {shown.hits.length ? (
              <ul className="mt-1.5 flex max-h-64 flex-col overflow-y-auto">
                {shown.hits.map((h, i) => (
                  <ConflictHitItem key={`${h.kind}:${h.id}:${h.matter?.number ?? ""}:${i}`} hit={h} />
                ))}
              </ul>
            ) : null}
            {stopped ? (
              <NotSaved>Not saved yet. Review the possible conflicts, then press Create client to save.</NotSaved>
            ) : (
              <p className="mt-2 text-xs text-muted">
                Creating the client keeps this check in the audit log.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">Checking the name…</p>
        )}
      </div>
    </section>
  );
}

/** Why Create client didn't save, said as it happens: the person sent it expecting a client. */
function NotSaved({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-2 text-sm font-medium text-ink">
      {children}
    </p>
  );
}

function FormSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5">
      <span role="status" className="sr-only">
        Loading
      </span>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i}>
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-2 h-8 w-full rounded-md" />
        </div>
      ))}
    </div>
  );
}
