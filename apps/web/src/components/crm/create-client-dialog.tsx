"use client";

import { clsx } from "clsx";
import {
  Briefcase,
  Building2,
  CircleCheck,
  TriangleAlert,
  User,
  type LucideIcon,
} from "lucide-react";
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
import { createClient, type CreateClientField } from "@/app/(app)/clients/actions";
import type { CreateClientOptions } from "@/server/crm/clients";
import type { ConflictHit, PartyRole } from "@/server/crm/conflicts";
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
import { STATUS_WORD } from "./record-parts";

/*
 * Create client, as HubSpot's create panel, with the check a firm runs before taking anyone on: as
 * the name is typed, Specter lists the clients, former clients and parties that share a word with
 * it. Hits don't block saving; the lawyer decides, and the database keeps the search it ran on the
 * saved name in the audit log as evidence. Saved, the client opens beside the list.
 */

/** How long typing has to pause before the name is checked. */
const DEBOUNCE_MS = 250;
const NONE = "none";

const ROLE_WORD: Record<PartyRole, string> = {
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
  adverse_party: "Adverse party",
  opposing_counsel: "Opposing counsel",
  co_counsel: "Co-counsel",
  related_party: "Related party",
  witness: "Witness",
  expert: "Expert",
  referral_source: "Referral source",
};

/** Roles on the other side of a matter: the hits most likely to be a conflict. */
const OPPOSED = new Set<PartyRole>(["adverse_party", "opposing_counsel"]);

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

export function CreateClientButton() {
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
      description="Specter checks the name for conflicts as you type."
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
          onSaving={setSaving}
          onCreated={(client) => {
            setOpen(false);
            notify("Client created");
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
  onSaving,
  onCreated,
}: {
  id: string;
  options: Promise<CreateClientOptions>;
  onSaving: (saving: boolean) => void;
  onCreated: (client: { id: string; name: string }) => void;
}) {
  const { attorneys, practices, viewerId } = use(options);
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
    // A double click, or Enter pressed twice, sends the form once.
    if (busy.current) return;
    if (!name.trim()) return show("name", "Enter the client's name.");
    busy.current = true;
    onSaving(true);
    setFailed(null);
    key.current ??= crypto.randomUUID();
    try {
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
      if ("id" in result) onCreated({ id: result.id, name: name.trim() });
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
        <ConflictCheck name={name} />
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

/** Checks the name once typing pauses; a newer name cancels the check still on its way. */
function useConflictSearch(text: string) {
  const q = text.trim();
  const [found, setFound] = useState<Found | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch("/api/crm/conflicts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q }),
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`The conflict search answered ${res.status}`);
          const { hits } = (await res.json()) as { hits: ConflictHit[] };
          setFound({ q, hits });
        })
        .catch(() => {
          if (!controller.signal.aborted) setFound({ q, failed: true });
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, attempt]);

  const retry = () => {
    setFound(null);
    setAttempt((n) => n + 1);
  };
  return { q, found, retry };
}

function ConflictCheck({ name }: { name: string }) {
  const { q, found, retry } = useConflictSearch(name);
  const id = useId();
  const current = found?.q === q ? found : null;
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
          <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-warn">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            The conflict check didn&apos;t run.
            <Button variant="link" size="sm" onClick={retry}>
              Try again
            </Button>
          </p>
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
                  <Hit key={`${h.kind}:${h.id}:${h.matter?.number ?? ""}:${i}`} hit={h} />
                ))}
              </ul>
            ) : null}
            <p className="mt-2 text-xs text-muted">
              Creating the client keeps this check in the audit log.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted">Checking the name…</p>
        )}
      </div>
    </section>
  );
}

const KIND_ICON: Record<ConflictHit["kind"], LucideIcon> = {
  client: Briefcase,
  person: User,
  organization: Building2,
};

function describe(hit: ConflictHit): string {
  if (hit.role && hit.matter)
    return `${ROLE_WORD[hit.role]} on ${hit.matter.name} (${hit.matter.number})`;
  if (hit.kind === "client" && hit.status) return STATUS_WORD[hit.status];
  return "Contact";
}

function Hit({ hit }: { hit: ConflictHit }) {
  const Icon = KIND_ICON[hit.kind];
  const opposed = hit.role ? OPPOSED.has(hit.role) : false;
  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{hit.name}</p>
        <p className={clsx("text-xs", opposed ? "font-medium text-warn" : "text-muted")}>
          {describe(hit)}
        </p>
      </div>
    </li>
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
