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
  DialogClose,
  Field,
  Input,
  Segmented,
  Select,
  Sheet,
  Skeleton,
  Spinner,
} from "../ui";
import { ConflictHitItem } from "./conflict-hits";
import { FormNotOpen, sendForm } from "./intake-form-link";
import { STATUS_WORD } from "./record-parts";

/*
 * Create client, as HubSpot's create panel, with the check a firm runs before taking anyone on: as
 * the name is typed, Spector lists the clients, former clients and parties that share a word with
 * it. Hits don't block saving; the lawyer decides, and the database keeps the search it ran on the
 * saved name in the audit log as evidence. The lawyer sees the check before the client exists: sent
 * before the name's check is back, the form runs it at once and saves only if it's clear. Saved,
 * the client opens beside the list. "Create and send form" also makes them a link to the firm's intake form and copies it,
 * for a firm whose form is open.
 */

/** How long typing has to pause before the name is checked. */
const DEBOUNCE_MS = 250;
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

/** Which button is saving. */
type Saving = "create" | "send" | null;

/** `sending`: offers to send the new client the intake form too, where the page goes on to the client. */
export function CreateClientButton({ sending = false }: { sending?: boolean }) {
  const options = useContext(OptionsContext);
  if (!options)
    throw new Error("Create client reads the firm's choices from a CreateClientProvider.");
  const { notify, openRecord } = useShell();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<Saving>(null);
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
          {/* A phone has room for the two ways to create; the corner × leaves. */}
          <DialogClose asChild>
            <Button className="max-sm:hidden">Cancel</Button>
          </DialogClose>
          <Suspense fallback={<Button variant="primary" disabled>Create client</Button>}>
            <SaveButtons options={options} formId={formId} sending={sending} saving={saving} />
          </Suspense>
        </>
      }
    >
      <Suspense fallback={<FormSkeleton />}>
        <CreateClientForm
          id={formId}
          options={options}
          sending={sending}
          onSaving={setSaving}
          onCreated={(client, form) => {
            setOpen(false);
            if (form && !form.ok) notify(`Client created, but the form link wasn't. ${form.message}`, { tone: "danger" });
            else notify(form?.copied ? "Client created and form link copied" : "Client created");
            openRecord({ kind: "client", id: client.id, label: client.name });
          }}
        />
      </Suspense>
    </Sheet>
  );
}

/** Create client, first of the two so that Enter does only that, and Create and send form where there's a form to send. */
function SaveButtons({ options, formId, sending, saving }: { options: Promise<CreateClientOptions>; formId: string; sending: boolean; saving: Saving }) {
  const both = use(options).form === "ready" && sending;
  return (
    <>
      <Button variant={both ? "secondary" : "primary"} type="submit" form={formId} loading={saving === "create"} disabled={saving === "send"}>
        Create client
      </Button>
      {both ? (
        <Button variant="primary" type="submit" name="then" value="send" form={formId} loading={saving === "send"} disabled={saving === "create"}>
          Create and send form
        </Button>
      ) : null}
    </>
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
  onSaving: (saving: Saving) => void;
  /** `form`: how sending the intake form went, when that was asked for. */
  onCreated: (client: { id: string; name: string }, form?: Awaited<ReturnType<typeof sendForm>>) => void;
}) {
  const { attorneys, practices, viewerId, form: formReady } = use(options);
  const [kind, setKind] = useState<"organization" | "person">("organization");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<"lead" | "client">("lead");
  const [responsible, setResponsible] = useState(
    attorneys.some((a) => a.value === viewerId) ? viewerId : NONE,
  );
  const [practice, setPractice] = useState("");
  const [errors, setErrors] = useState<Partial<Record<CreateClientField, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const search = useConflictSearch(name);
  /** The check that stopped a save: hits, or a check that didn't run, not yet seen when it was sent. */
  const [stoppedOn, setStoppedOn] = useState<{ found: Found; press: string } | null>(null);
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
      if (errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
    };
  const show = (field: CreateClientField, message: string) => {
    setErrors({ [field]: message });
    fields.current.get(field)?.focus();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const send = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "send";
    // A double click, or Enter pressed twice, sends the form once.
    if (busy.current) return;
    if (!name.trim()) return show("name", "Enter the client's name.");
    busy.current = true;
    onSaving(send ? "send" : "create");
    setFailed(null);
    try {
      // Sent before the name's check was on screen (Enter pressed as it was typed): check it now,
      // and save only if it's clear. Hits, or a check that didn't run, wait for Create client again.
      if (search.q.length >= 2 && !search.current) {
        const checked = await search.now();
        if (!checked) return; // The name changed, or the sheet closed, while it was checked.
        if ("failed" in checked || checked.hits.length) return setStoppedOn({ found: checked, press: send ? "Create and send form" : "Create client" });
      }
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
      });
      if ("id" in result) onCreated({ id: result.id, name: name.trim() }, send ? await sendForm(result.id) : undefined);
      else if (result.field) show(result.field, result.error);
      else setFailed(result.error);
    } catch {
      setFailed("Couldn't create the client. Check your connection and try again.");
    } finally {
      busy.current = false;
      onSaving(null);
    }
  };

  return (
    <form id={id} onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Choice label="Type">
        <Segmented
          aria-label="Type"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: "organization", label: "Organization" },
            { value: "person", label: "Person" },
          ]}
        />
      </Choice>

      <div className="flex flex-col gap-3">
        <Field label="Name" error={errors.name}>
          {(ids) => (
            <Input
              ref={ref("name")}
              id={ids.id}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              value={name}
              onChange={edit("name", setName)}
              autoComplete="off"
              autoFocus
            />
          )}
        </Field>
        <ConflictCheck search={search} stopped={stoppedOn && stoppedOn.found === search.current ? stoppedOn.press : null} />
      </div>

      <Field label="Email" optional error={errors.email}>
        {(ids) => (
          <Input
            ref={ref("email")}
            id={ids.id}
            type="email"
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            value={email}
            onChange={edit("email", setEmail)}
            autoComplete="off"
          />
        )}
      </Field>
      <Field label="Phone" optional error={errors.phone}>
        {(ids) => (
          <Input
            ref={ref("phone")}
            id={ids.id}
            type="tel"
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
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

      {sending && formReady !== "ready" ? <FormNotOpen canPublish={formReady === "publish"} /> : null}
      {failed ? <Callout tone="danger">{failed}</Callout> : null}
    </form>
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
  /** A save waits on this check: say so beside it, naming the button that was pressed. */
  stopped: string | null;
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
              <NotSaved>Not saved yet. Try the check again, or press {stopped} to save anyway.</NotSaved>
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
              <NotSaved>Not saved yet. Review the possible conflicts, then press {stopped} to save.</NotSaved>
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
