"use client";

import { addDays } from "@spector/core";
import { COMMON_REQUESTS, REQUEST_DAYS, REQUEST_DAYS_MAX, REQUEST_EXAMPLE_MAX, REQUEST_WHAT_MAX, type RequestWants } from "@spector/core/portal";
import { clsx } from "clsx";
import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { askClient } from "@/app/(paper)/(app)/clients/request-actions";
import type { AskLink, AskResult } from "@/server/portal/asks";
import type { PortalPeople, PortalPerson } from "@/server/portal/people";
import { Button, Callout, DialogClose, Field, Input, Radios, Segmented, Sheet, Skeleton, Textarea } from "../ui";
import { pillClasses } from "../ui/pill";
import { firstName } from "./names";
import { NotOpenYet } from "./not-open-yet";
import { RequestLinkDialog } from "./pass-on";
import { portalPeopleChanged, usePortalPeople } from "./readers";

/*
 * Asking someone at a client for one thing in the portal (Phase 3, Slice 4): who, what it is, what a good one shows and
 * the days it should cover. The matter then waits for it, and whoever asked gets a link to pass on.
 */

export interface AskAbout {
  matterId: string;
  clientId: string;
  /** What the matter waits for already that it's for; null for something new. */
  part: { id: string; label: string } | null;
}

export function AskClient({ about, today, timeZone, onClose }: { about: AskAbout; /** In the firm's time zone. */ today: string; timeZone: string; onClose: () => void }) {
  const router = useRouter();
  const [opener] = useState(() => document.activeElement);
  const [link, setLink] = useState<AskLink | null>(null);
  // The keyboard goes back to what opened this, unless something here has taken it.
  const back = (e: Event) => {
    e.preventDefault();
    if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  };
  if (link) return <RequestLinkDialog link={link} timeZone={timeZone} onClose={onClose} onCloseAutoFocus={back} />;
  return (
    <AskSheet
      about={about}
      today={today}
      onClose={onClose}
      onCloseAutoFocus={back}
      onAsked={(l) => {
        setLink(l);
        portalPeopleChanged(about.clientId);
        router.refresh();
      }}
    />
  );
}

const FORM = "ask-client";

function AskSheet({
  about,
  today,
  onClose,
  onCloseAutoFocus,
  onAsked,
}: {
  about: AskAbout;
  today: string;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onAsked: (link: AskLink) => void;
}) {
  const loaded = usePortalPeople(about.clientId, about.matterId);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const people = loaded && loaded !== "failed" ? loaded : null;
  // Someone who has joined the firm since signs in to Spector, not there.
  const asked = people?.people.filter((p) => !p.member) ?? [];
  const open = (p: PortalPerson) => p.sees || people!.canInvite;
  // With several, it's chosen: what's asked for shows only to them.
  const who = asked.find((p) => p.id === picked) ?? (asked.length === 1 && open(asked[0]!) ? asked[0]! : null);
  const ready = Boolean(people?.address && asked.length);
  return (
    <Sheet
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={about.part ? `Ask the client for ${about.part.label}` : "Ask the client for one thing"}
      description="They answer in the portal, with a photo, a PDF or a few words. You get a link to pass on: Spector sends nothing."
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>{ready ? "Cancel" : "Close"}</Button>
          </DialogClose>
          {ready ? (
            <Button variant="primary" type="submit" form={FORM} loading={busy}>
              {who ? `Ask ${firstName(who.name)}` : "Ask"}
            </Button>
          ) : null}
        </>
      }
    >
      {loaded === null ? (
        <Skeleton className="h-4 w-3/4" />
      ) : people === null ? (
        <p className="text-sm text-muted">Could not load who has the portal. Close this and try again.</p>
      ) : !people.address ? (
        <NotOpenYet canPublish={people.canPublish} />
      ) : !asked.length ? (
        <p className="text-sm text-muted">
          No one at this client can sign in to the portal yet. {people.canInvite ? "Give someone access" : "An attorney can give someone access"} on{" "}
          <Link href={`/clients/${about.clientId}`} className="rounded-sm text-cta-ink hover:underline hover:underline-offset-2">
            the client&apos;s record
          </Link>
          .
        </p>
      ) : (
        <AskForm about={about} today={today} people={people} asked={asked} who={who} onWho={setPicked} busy={busy} setBusy={setBusy} onAsked={onAsked} />
      )}
    </Sheet>
  );
}

function AskForm({
  about,
  today,
  people,
  asked,
  who,
  onWho,
  busy,
  setBusy,
  onAsked,
}: {
  about: AskAbout;
  today: string;
  people: PortalPeople;
  asked: PortalPerson[];
  who: PortalPerson | null;
  onWho: (id: string) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onAsked: (link: AskLink) => void;
}) {
  const id = useId();
  const named = COMMON_REQUESTS.find((c) => c.what.toLowerCase() === about.part?.label.trim().toLowerCase());
  const [v, setV] = useState({
    wants: "file" as RequestWants,
    what: about.part?.label ?? "",
    example: named?.example ?? "",
    from: "",
    to: "",
    until: addDays(today, REQUEST_DAYS),
  });
  const [error, setError] = useState<string | null>(null);
  const set = (part: Partial<typeof v>) => {
    setV((x) => ({ ...x, ...part }));
    setError(null);
  };
  const file = v.wants === "file";

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!who) return setError("Choose who to ask.");
    if (!v.what.trim()) return setError("Say what you need from them.");
    setBusy(true);
    setError(null);
    const r = await askClient({ matterId: about.matterId, partId: about.part?.id ?? null, accessId: who.id, ...v, ...(file ? {} : { from: "", to: "" }) }).catch(
      (): AskResult => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }),
    );
    setBusy(false);
    if (r.ok) onAsked(r.link);
    else setError(r.message);
  };

  return (
    <form id={FORM} noValidate className="flex flex-col gap-5" onSubmit={(e) => void ask(e)}>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-ink">Who to ask</p>
        <Radios
          aria-label="Who to ask"
          value={who?.id ?? ""}
          onValueChange={(x) => {
            onWho(x);
            setError(null);
          }}
          options={asked.map((p) => ({
            value: p.id,
            label: p.name,
            disabled: !p.sees && !people.canInvite,
            hint: p.sees ? p.email : people.canInvite ? `${p.email} · Your link lets them see this matter` : "An attorney has to make them a link to this matter first",
          }))}
        />
      </div>
      {about.part ? null : (
        <div role="group" aria-label="Asked for most" className="-mb-2 flex flex-wrap gap-1.5">
          {COMMON_REQUESTS.map((c) => {
            const on = file && v.what === c.what;
            return (
              <button
                key={c.what}
                type="button"
                aria-pressed={on}
                onClick={() => set({ wants: "file", what: c.what, example: c.example })}
                className={clsx(pillClasses({ selected: on }), "cursor-pointer")}
              >
                {on ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
                {c.what}
              </button>
            );
          })}
        </div>
      )}
      <Field label="What you need">
        {(ids) => <Input id={ids.id} value={v.what} maxLength={REQUEST_WHAT_MAX} autoComplete="off" onChange={(e) => set({ what: e.currentTarget.value })} />}
      </Field>
      <Segmented
        aria-label="How they answer"
        fill
        value={v.wants}
        onValueChange={(wants) => set({ wants })}
        options={[
          { value: "file", label: "A photo or PDF" },
          { value: "answer", label: "A few words" },
        ]}
      />
      <Field label={file ? "What it should show" : "What they need to know"} optional hint="The client reads this. Say what makes it right the first time.">
        {(ids) => (
          <Textarea id={ids.id} aria-describedby={ids.describedBy} value={v.example} maxLength={REQUEST_EXAMPLE_MAX} rows={3} onChange={(e) => set({ example: e.currentTarget.value })} />
        )}
      </Field>
      {file ? (
        <div role="group" aria-labelledby={`${id}-dates`} aria-describedby={`${id}-checked`} className="flex flex-col gap-1.5">
          <p id={`${id}-dates`} className="text-sm font-medium text-ink">
            Dates it should cover <span className="font-normal text-muted">Optional</span>
          </p>
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="First day" value={v.from} max={v.to || undefined} onChange={(e) => set({ from: e.currentTarget.value })} />
            <span className="text-sm text-muted">to</span>
            <Input type="date" aria-label="Last day" value={v.to} min={v.from || undefined} onChange={(e) => set({ to: e.currentTarget.value })} />
          </div>
          <p id={`${id}-checked`} className="text-xs text-muted">
            Each file is checked for them as it&apos;s added.
          </p>
        </div>
      ) : null}
      <Field label="Open until" hint="After this day they can't answer, unless you keep it open longer.">
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            type="date"
            value={v.until}
            min={addDays(today, 1)}
            max={addDays(today, REQUEST_DAYS_MAX)}
            onChange={(e) => set({ until: e.currentTarget.value })}
          />
        )}
      </Field>
      {error ? (
        <Callout tone="danger" title="Nothing was asked">
          {error}
        </Callout>
      ) : null}
    </form>
  );
}
