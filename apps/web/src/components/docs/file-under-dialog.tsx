"use client";

import { clsx } from "clsx";
import { RadioGroup } from "radix-ui";
import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import type { FilingMatter } from "@/server/docs/queries";
import { useViewer } from "../viewer";
import { Button, Callout, Dialog, DialogClose, Field, Skeleton } from "../ui";
import { ClientCombobox, type PickedClient } from "./client-combobox";
import { CreateFirstClient } from "./create-first-client";
import type { DocFiling } from "./filing";

/*
 * "File it under": every document belongs to a client, and to one of its matters when it's for one.
 * Google Docs opens a new document at once; Spector asks this first, as small as it can be: the
 * client (typed and picked), then its matters as a short list, with No matter allowed. Starting a
 * document remembers the last choice for next time; moving one starts from where it is.
 */

/** "No matter": the document is filed under the client alone. */
const NONE = "none";

/**
 * Where the last new document was filed, per person on this device: ids only, so no client's name is
 * left on the device. The name is read again when the dialog opens (and an older entry's is ignored).
 */
const memoryKey = (viewerId: string) => `spector:docs:last-filing:${viewerId}`;

interface Start {
  clientId: string;
  clientName?: string;
  matterId: string | null;
}

function remembered(key: string): Start | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (!value || typeof value !== "object") return null;
    const { clientId, matterId } = value as Record<string, unknown>;
    if (typeof clientId !== "string" || (matterId !== null && typeof matterId !== "string"))
      return null;
    return { clientId, matterId };
  } catch {
    return null;
  }
}

function remember(key: string, filing: DocFiling) {
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ clientId: filing.client.id, matterId: filing.matter?.id ?? null }),
    );
  } catch {
    // Not remembered; the dialog still works.
  }
}

const NO_CLIENTS = "Every document is filed under a client. Add your first client to start.";

export function FileUnderDialog({
  open,
  onOpenChange,
  title,
  description = "File it under a client, and one of its matters if it's for one.",
  confirmLabel = "Create",
  defaultFiling,
  remember: keep = false,
  noClients = false,
  onClientCreated,
  onPick,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  /** Where it starts: a record's own client and matter, or where a document is filed now. */
  defaultFiling?: { clientId: string; clientName?: string; matterId: string | null };
  /** Start from the person's last choice when nothing else is given, and keep this one for next time. */
  remember?: boolean;
  /**
   * The firm has no client yet: the dialog says every document is filed under one and offers Create
   * client (which needs a CreateClientProvider above it), then files the document under the new client.
   */
  noClients?: boolean;
  /** A client was added from the dialog, and picked. */
  onClientCreated?: (client: PickedClient) => void;
  /** Does the work: true once it's done and the dialog can close; false keeps it open to try again. */
  onPick: (filing: DocFiling) => Promise<boolean>;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      width={500}
      // The form puts the keyboard where it's needed: the client, or the matter already chosen.
      onOpenAutoFocus={(e) => e.preventDefault()}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <Suspense fallback={<FormSkeleton />}>
        <FileUnderForm
          defaultFiling={defaultFiling}
          keep={keep}
          noClients={noClients}
          onClientCreated={onClientCreated}
          confirmLabel={confirmLabel}
          onPick={onPick}
          onDone={() => onOpenChange(false)}
        />
      </Suspense>
    </Dialog>
  );
}

/** A client's matters once read. While another client's are loading, this still names the last one (or is null). */
type Matters =
  | { clientId: string; state: "loaded"; matters: FilingMatter[] }
  | { clientId: string; state: "failed" };

function FileUnderForm({
  defaultFiling,
  keep,
  noClients,
  onClientCreated,
  confirmLabel,
  onPick,
  onDone,
}: {
  defaultFiling?: Start;
  keep: boolean;
  noClients: boolean;
  onClientCreated?: (client: PickedClient) => void;
  confirmLabel: string;
  onPick: (filing: DocFiling) => Promise<boolean>;
  onDone: () => void;
}) {
  const viewer = useViewer();
  const key = memoryKey(viewer.id);
  const formId = useId();
  const matterLabel = useId();
  const [start] = useState<Start | null>(() => defaultFiling ?? (keep ? remembered(key) : null));
  const [client, setClient] = useState<PickedClient | null>(
    start ? { id: start.clientId, name: start.clientName ?? "" } : null,
  );
  const [matter, setMatter] = useState<string>(start?.matterId ?? NONE);
  const [matters, setMatters] = useState<Matters | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const firstClient = useRef<HTMLDivElement>(null);
  // Starting somewhere, the keyboard goes to the matter chosen there once the list is in.
  const toMatter = useRef(Boolean(start));
  // A client just added: the keyboard goes to its matters, wherever it was (its sheet has closed).
  const afterCreate = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // No client to pick yet: nothing can be filed until one is added, so the form asks for that first.
  const askForClient = noClients && !client;

  useEffect(() => {
    if (askForClient) firstClient.current?.querySelector<HTMLElement>("button")?.focus();
    else input.current?.focus();
    // Where the keyboard starts, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A client's matters, read when it's picked.
  const clientId = client?.id ?? null;
  useEffect(() => {
    if (!clientId) return;
    let current = true;
    (async () => {
      try {
        const res = await fetch(`/api/docs/clients/${clientId}/matters`, {
          headers: { accept: "application/json" },
        });
        if (res.status === 404) {
          if (!current) return;
          // Gone since it was remembered (or never this firm's): start over.
          setClient(null);
          setMatter(NONE);
          setMatters(null);
          toMatter.current = false;
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const found = (await res.json()) as { client: PickedClient; matters: FilingMatter[] };
        if (!current) return;
        setClient((c) =>
          c && c.id === found.client.id && c.name !== found.client.name ? found.client : c,
        );
        setMatters({ clientId, state: "loaded", matters: found.matters });
        setMatter((m) => (m === NONE || found.matters.some((x) => x.id === m) ? m : NONE));
      } catch {
        if (current) setMatters({ clientId, state: "failed" });
      }
    })();
    return () => {
      current = false;
    };
  }, [clientId, attempt]);

  const list =
    matters && matters.clientId === clientId && matters.state === "loaded" ? matters.matters : null;
  const ready = Boolean(client && list && !busy);

  useEffect(() => {
    if (!list || !(toMatter.current || afterCreate.current)) return;
    const anywhere = afterCreate.current;
    toMatter.current = false;
    afterCreate.current = false;
    if (anywhere || document.activeElement === input.current)
      group.current?.querySelector<HTMLElement>('[role="radio"][data-state="checked"]')?.focus();
  }, [list]);

  const pick = useCallback(
    (next: PickedClient | null) => {
      setClient(next);
      // Another client: its own matters, starting from No matter. The one it started with keeps its matter.
      if (next && next.id !== start?.clientId) setMatter(NONE);
      else if (next) setMatter(start?.matterId ?? NONE);
      if (!next) setMatters(null);
    },
    [start],
  );

  const submit = async () => {
    if (!client || !list || busy) return;
    const chosen = matter === NONE ? null : (list.find((m) => m.id === matter) ?? null);
    const filing: DocFiling = {
      client,
      matter: chosen ? { id: chosen.id, number: chosen.number, title: chosen.title } : null,
    };
    setBusy(true);
    let done = false;
    try {
      done = await onPick(filing);
    } catch {
      done = false;
    }
    // Remembered even if the page has already moved on to the new document.
    if (done && keep) remember(key, filing);
    if (!alive.current) return;
    setBusy(false);
    if (done) onDone();
  };

  const clientCreated = useCallback(
    (created: PickedClient) => {
      afterCreate.current = true;
      pick(created);
      onClientCreated?.(created);
    },
    [pick, onClientCreated],
  );

  // Closed matters come last, marked: a closing letter, or a late filing, still goes on one.
  const offered = list ?? [];

  return (
    <form
      id={formId}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        // A radio keeps Enter to itself; here Enter files it, as everywhere else in the dialog.
        if (e.key === "Enter" && (e.target as HTMLElement).getAttribute("role") === "radio") {
          e.preventDefault();
          void submit();
        }
      }}
    >
      {askForClient ? (
        <div ref={firstClient}>
          <Callout tone="info" action={<CreateFirstClient onCreated={clientCreated} />}>
            {NO_CLIENTS}
          </Callout>
        </div>
      ) : (
        <Field label="Client">
          {(ids) => (
            <ClientCombobox
              id={ids.id}
              describedBy={ids.describedBy}
              picked={client}
              onPick={pick}
              inputRef={input}
            />
          )}
        </Field>
      )}

      <div className={clsx("mt-4", askForClient && "hidden")}>
        <p id={matterLabel} className="text-sm font-medium text-ink">
          Matter
        </p>
        {!client ? (
          <p className="mt-1.5 text-sm text-muted">Pick a client to see its matters.</p>
        ) : list ? (
          <RadioGroup.Root
            ref={group}
            aria-labelledby={matterLabel}
            value={matter}
            onValueChange={setMatter}
            className="scroll-quiet mt-1.5 flex max-h-56 flex-col gap-px overflow-y-auto rounded-md border border-line p-1"
          >
            <MatterOption value={NONE} onPick={setMatter}>
              No matter
            </MatterOption>
            {offered.map((m) => (
              <MatterOption key={m.id} value={m.id} onPick={setMatter}>
                {m.number} · {m.title}
                {m.closed ? <span className="text-muted"> (closed)</span> : null}
              </MatterOption>
            ))}
          </RadioGroup.Root>
        ) : matters?.clientId === clientId && matters.state === "failed" ? (
          <Callout
            tone="danger"
            className="mt-1.5"
            action={
              <Button
                size="sm"
                onClick={() => {
                  setMatters(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </Button>
            }
          >
            Couldn&apos;t load {client.name || "the client"}&apos;s matters.
          </Callout>
        ) : (
          <div
            aria-busy="true"
            className="mt-1.5 flex flex-col gap-2 rounded-md border border-line p-2.5"
          >
            <span role="status" className="sr-only">
              Loading matters
            </span>
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-3.5 w-40" />
          </div>
        )}
      </div>

      {/* The dialog's footer band, inside the form so Enter and the button both send it. */}
      <div className="-mx-5 mt-5 -mb-4 flex items-center justify-end gap-2 rounded-b-lg border-t border-line bg-surface/60 px-5 py-3">
        <DialogClose asChild>
          <Button>Cancel</Button>
        </DialogClose>
        <Button type="submit" variant="primary" loading={busy} disabled={!ready}>
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}

/**
 * One matter to file under. Focus picks it: the arrows move focus, and Tab and the dialog only ever
 * land on the one already picked. Radix picks on arrow focus only while the key is still down, which
 * a quick key press can miss.
 */
function MatterOption({
  value,
  onPick,
  children,
}: {
  value: string;
  onPick: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <RadioGroup.Item
      value={value}
      onFocus={() => onPick(value)}
      className={clsx(
        "group/opt flex min-h-8 w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm text-ink outline-offset-[-2px] transition-colors duration-[var(--dur-fast)] hover:bg-surface data-[state=checked]:bg-cta-soft",
      )}
    >
      <span
        aria-hidden
        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong bg-paper group-data-[state=checked]/opt:border-cta group-data-[state=checked]/opt:bg-cta"
      >
        <span className="size-1.5 rounded-full bg-white opacity-0 group-data-[state=checked]/opt:opacity-100" />
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </RadioGroup.Item>
  );
}

function FormSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      <Skeleton className="h-3.5 w-12" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="mt-3 h-3.5 w-14" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
