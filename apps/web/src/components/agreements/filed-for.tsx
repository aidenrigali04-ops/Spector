"use client";

import { clsx } from "clsx";
import { useEffect, useId, useState, type Dispatch, type SetStateAction } from "react";
import { clientForAgreement } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementTemplate, ClientForAgreement } from "@/server/agreements/queries";
import { ClientCombobox, type PickedClient } from "../docs/client-combobox";
import { Callout, Field, Select, Skeleton } from "../ui";

/*
 * Whose a new agreement is: the client, one of its matters (or none) and the person who signs for them. New agreement asks
 * the same however it was started, from a template picked by hand or from what the lawyer described.
 */

export const NO_MATTER = "";
export const PICK_A_CLIENT = "Pick the client this agreement is for.";

/** What was read for one client. Anything else (a client picked since) is still loading. */
type Fetched = { for: string; data: ClientForAgreement | null };

export interface FiledFor {
  client: PickedClient | null;
  setClient: (client: PickedClient | null) => void;
  matter: string;
  setMatter: Dispatch<SetStateAction<string>>;
  contact: string;
  setContact: Dispatch<SetStateAction<string>>;
  loaded: "idle" | "loading" | "failed" | "ready";
  data: ClientForAgreement | null;
  /** The matter's name, else the client's: what an agreement is called after. */
  whose: string | null;
}

/** What it was started from: a client's record, a matter's, or for someone. */
export interface StartedFrom {
  initialClient: PickedClient | null;
  initialMatter: string | null;
  initialSigner: string | null;
}

/** What an agreement is called when they don't say: its template and whose it is, no longer than a name may be. */
export const calledFor = (template: string, whose: string | null) => (whose ? `${template} · ${whose}` : template).slice(0, NAME_MAX).trim();
export const NAME_MAX = 200;

export function useFiledFor({ initialClient, initialMatter, initialSigner }: StartedFrom): FiledFor {
  const [client, setClient] = useState<PickedClient | null>(initialClient);
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [matter, setMatter] = useState(NO_MATTER);
  const [contact, setContact] = useState("");

  useEffect(() => {
    if (!client) return;
    let live = true;
    const id = client.id;
    clientForAgreement(id).then((data) => {
      if (!live) return;
      setFetched({ for: id, data });
      if (!data) return;
      const open = data.matters.filter((m) => !m.closed);
      // The matter it was started from, while it's this client's; else the client's one open matter.
      setMatter(data.matters.some((m) => m.id === initialMatter) ? initialMatter! : open.length === 1 ? open[0]!.id : NO_MATTER);
      setContact((data.people.find((p) => p.id === initialSigner) ?? data.people[0])?.id ?? "");
    });
    return () => {
      live = false;
    };
  }, [client, initialMatter, initialSigner]);

  const loaded = !client ? "idle" : fetched?.for !== client.id ? "loading" : fetched.data ? "ready" : "failed";
  const data = loaded === "ready" ? fetched!.data : null;
  const matterName = data?.matters.find((m) => m.id === matter)?.title;
  return { client, setClient, matter, setMatter, contact, setContact, loaded, data, whose: client ? (matterName ?? client.name) : null };
}

/** The client and the matter it's filed under. */
export function FiledUnder({ filed, error, autoFocus }: { filed: FiledFor; error?: string; autoFocus?: boolean }) {
  const ids = useId();
  const { client, setClient, matter, setMatter, loaded, data } = filed;
  return (
    <>
      <Field label="Client" error={error}>
        {({ id, describedBy, invalid }) => (
          <ClientCombobox id={id} describedBy={describedBy} invalid={invalid} picked={client} onPick={setClient} autoFocus={autoFocus && !client} />
        )}
      </Field>

      {loaded === "loading" ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : null}
      {loaded === "failed" ? <Callout tone="danger">That client couldn&apos;t be read. Pick another.</Callout> : null}

      {data ? (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium text-ink">Matter</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`${ids}-matter`} checked={matter === NO_MATTER} onChange={() => setMatter(NO_MATTER)} />
            No matter <span className="text-muted">(filed under the client)</span>
          </label>
          {data.matters.map((m) => (
            <label key={m.id} className={clsx("flex items-center gap-2 text-sm", m.closed && "text-muted")}>
              <input type="radio" name={`${ids}-matter`} checked={matter === m.id} onChange={() => setMatter(m.id)} />
              <span className="tabular-nums text-muted">{m.number}</span> {m.title}
              {m.closed ? <span className="text-xs">(closed)</span> : null}
            </label>
          ))}
        </fieldset>
      ) : null}
    </>
  );
}

/** Whether one of its parties is the client: whoever signs for them is asked for. */
export const signsForClient = (roles: AgreementTemplate["roles"]): boolean => roles.some((r) => r.key === "client" || r.key === "party_a");

/** Who signs for the client. */
export function SignsForClient({ filed: { data, contact, setContact } }: { filed: FiledFor }) {
  if (!data) return null;
  return (
    <Field
      label="Signs for the client"
      hint={data.people.length === 0 ? "No one at this client has an email yet. Add recipients on the next screen." : undefined}
    >
      {({ id, describedBy }) => (
        <Select
          id={id}
          aria-describedby={describedBy}
          value={contact || undefined}
          onValueChange={setContact}
          disabled={data.people.length === 0}
          placeholder="No one yet"
          options={data.people.map((p) => ({
            value: p.id,
            label: `${p.name}${p.title ? `, ${p.title}` : ""}`,
            hint: p.email,
          }))}
        />
      )}
    </Field>
  );
}
