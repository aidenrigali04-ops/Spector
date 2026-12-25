"use client";

import { yearDate } from "@spector/core";
import { clsx } from "clsx";
import { Check, Copy, Link2, Mail, MoreHorizontal, Plus, UserMinus } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { endPortal, givePortal, renewPortalLink } from "@/app/(paper)/(app)/clients/portal-actions";
import type { PortalChange, PortalLink, PortalLinkResult, PortalPeople, PortalPerson } from "@/server/portal/people";
import { Section } from "../crm/record-frame";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, Callout, Dialog, DialogClose, Field, floating, IconButton, Input, menuItem, menuItemDanger, Skeleton } from "../ui";
import { pillClasses } from "../ui/pill";
import { firstName, listed } from "./names";
import { portalPeopleChanged, usePortalPeople } from "./readers";

/*
 * Who at a client can sign in to the firm's portal, on the client's record. A lawyer gives someone a link and passes it
 * on themselves: Spector sends nothing, and shows a link once. Each person says where they are with it, and what they
 * can't see there that the reader can, since a link shows only what whoever made it can open.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

/** Someone on the client's record with an email address, offered when giving the portal. */
export interface PortalCandidate {
  id: string;
  name: string;
  email: string | null;
}

type Open = { what: "give" } | { what: "link"; person: { name: string; email: string }; link: PortalLink } | { what: "off"; person: PortalPerson };

export function ClientPortal({
  clientId,
  clientName,
  contacts,
  timeZone,
  readOnly = false,
}: {
  clientId: string;
  clientName: string;
  contacts: PortalCandidate[];
  timeZone: string;
  /** A deleted client's record: nobody is let in, and nothing changes until it's restored. */
  readOnly?: boolean;
}) {
  const { notify } = useShell();
  const loaded = usePortalPeople(clientId);
  const [open, setOpen] = useState<Open | null>(null);
  const [renewing, setRenewing] = useState<string | null>(null);
  const data = loaded === "failed" ? null : loaded;
  const canChange = Boolean(data?.canInvite && data.address && !readOnly);

  const renew = async (person: PortalPerson) => {
    if (renewing) return;
    setRenewing(person.id);
    const r = await renewPortalLink(person.id).catch((): PortalLinkResult => ({ ok: false, message: OFFLINE }));
    setRenewing(null);
    portalPeopleChanged(clientId);
    if (r.ok) setOpen({ what: "link", person, link: r.link });
    else notify(r.message, { tone: "danger" });
  };

  return (
    <Section
      title="Client portal"
      count={data?.people.length || undefined}
      action={
        canChange ? (
          <Button variant="ghost" size="xs" onClick={() => setOpen({ what: "give" })} className="shrink-0">
            <Plus aria-hidden />
            Give access
          </Button>
        ) : null
      }
    >
      {loaded === null ? (
        <Skeleton className="h-4 w-3/4" />
      ) : data === null ? (
        <p className="text-sm text-muted">Could not load who has the portal.</p>
      ) : (
        <>
          {data.people.length ? (
            <ul className="flex flex-col">
              {data.people.map((p) => (
                <PersonRow
                  key={p.id}
                  person={p}
                  timeZone={timeZone}
                  canChange={canChange}
                  busy={renewing === p.id}
                  onNewLink={() => void renew(p)}
                  onTurnOff={() => setOpen({ what: "off", person: p })}
                />
              ))}
            </ul>
          ) : null}
          {readOnly || (data.people.length && data.address) ? null : <Nobody data={data} />}
        </>
      )}
      {open?.what === "give" && data ? (
        <GiveDialog
          clientId={clientId}
          clientName={clientName}
          contacts={contacts}
          people={data.people}
          onClose={() => setOpen(null)}
          onMade={(person, link) => {
            portalPeopleChanged(clientId);
            setOpen({ what: "link", person, link });
          }}
        />
      ) : null}
      {open?.what === "link" ? <LinkDialog person={open.person} link={open.link} firm={data?.firm ?? ""} timeZone={timeZone} onClose={() => setOpen(null)} /> : null}
      {open?.what === "off" ? (
        <TurnOffDialog
          person={open.person}
          clientName={clientName}
          onClose={() => setOpen(null)}
          onDone={() => {
            portalPeopleChanged(clientId);
            setOpen(null);
          }}
        />
      ) : null}
    </Section>
  );
}

/** No one has it, or nobody can yet: what to do about it, for whoever can. */
function Nobody({ data }: { data: PortalPeople }) {
  if (!data.address)
    return (
      <p className="text-sm text-muted">
        {data.canPublish ? (
          <>
            Your clients can sign in once your firm&apos;s brand is published: it gives the portal its address.{" "}
            <Link href="/settings/brand" className="rounded-sm text-cta-ink hover:underline hover:underline-offset-2">
              Go to Brand
            </Link>
          </>
        ) : (
          "Clients can sign in once an owner or admin publishes the firm's brand."
        )}
      </p>
    );
  return (
    <p className="text-sm text-muted">
      {data.canInvite ? "No one at this client can sign in yet." : "No one at this client can sign in yet. An attorney, an admin or an owner can give someone access."}
    </p>
  );
}

/** Where someone is with it, in a line; `warn` when there's something to do. */
export function portalStanding(p: PortalPerson, date: (at: string) => string): { text: string; warn: boolean } {
  if (p.member) return { text: "Works at the firm now, and signs in to Spector instead", warn: false };
  const link = p.link_expires_at ? `link open until ${date(p.link_expires_at)}` : null;
  const been = p.seen_at ? `Last there ${date(p.seen_at)}` : p.joined ? "Signed in, and hasn't looked yet" : null;
  if (been) return { text: link ? `${been} · new ${link}` : been, warn: false };
  return link ? { text: `Hasn't signed in yet · ${link}`, warn: false } : { text: "Never signed in, and the link has run out", warn: true };
}

function PersonRow({
  person: p,
  timeZone,
  canChange,
  busy,
  onNewLink,
  onTurnOff,
}: {
  person: PortalPerson;
  timeZone: string;
  canChange: boolean;
  busy: boolean;
  onNewLink: () => void;
  onTurnOff: () => void;
}) {
  const now = new Date();
  const { text, warn } = portalStanding(p, (at) => yearDate(new Date(at), now, timeZone));
  // Said only where the reader can see what's missing: the database names no matter they can't open.
  const missing = p.stopped
    ? `Sees nothing here now: whoever made their link ${p.stopped === "left" ? "has left the firm" : "can't open this client any more"}.`
    : p.hidden.length
      ? `Can't see ${listed(p.hidden.map((m) => m.name))} there: whoever made their link can't open ${p.hidden.length === 1 ? "it" : "them"}.`
      : null;
  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <Avatar name={p.name} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{p.name}</p>
        <p className="truncate text-xs text-ink-2" title={p.email}>
          {p.email}
        </p>
        <p className={clsx("text-xs", warn ? "text-warn" : "text-muted")}>{text}</p>
        {missing ? (
          <p className="mt-0.5 text-xs text-warn">
            {missing} {canChange ? "Make a new link to show it, and pass it on." : null}
          </p>
        ) : null}
      </div>
      {canChange ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton label={`Portal options for ${p.name}`} size="sm" disabled={busy}>
              <MoreHorizontal aria-hidden />
            </IconButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={4} className={floating}>
              {p.member ? null : (
                <DropdownMenu.Item className={menuItem} onSelect={onNewLink}>
                  <Link2 aria-hidden />
                  Make a new link
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item className={menuItemDanger} onSelect={onTurnOff}>
                <UserMinus aria-hidden />
                Turn off
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
    </li>
  );
}

function GiveDialog({
  clientId,
  clientName,
  contacts,
  people,
  onClose,
  onMade,
}: {
  clientId: string;
  clientName: string;
  contacts: PortalCandidate[];
  people: PortalPerson[];
  onClose: () => void;
  onMade: (person: { name: string; email: string }, link: PortalLink) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const has = new Set(people.map((p) => p.email));
  const offered = contacts.filter((c): c is PortalCandidate & { email: string } => Boolean(c.email) && !has.has(c.email!.trim().toLowerCase()));
  const typed = email.trim().toLowerCase();
  const already = people.find((p) => p.email === typed);

  const give = async () => {
    setBusy(true);
    setError(null);
    const r = await givePortal(clientId, { name, email }).catch((): PortalLinkResult => ({ ok: false, message: OFFLINE }));
    setBusy(false);
    if (r.ok) onMade({ name: name.trim(), email: typed }, r.link);
    else setError(r.message);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Give someone the client portal"
      description={`They'll see agreements sent to their own email address, and every update you send ${clientName} through the portal. Nothing else.`}
      footer={
        <>
          <DialogClose asChild>
            <Button variant="ghost" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="primary" type="submit" form="give-portal" loading={busy}>
            Make their link
          </Button>
        </>
      }
    >
      <form
        id="give-portal"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void give();
        }}
      >
        {offered.length ? (
          <div role="group" aria-label={`People at ${clientName}`} className="flex flex-wrap gap-1.5">
            {offered.map((c) => {
              const picked = typed === c.email.trim().toLowerCase();
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={picked}
                  title={c.email}
                  onClick={() => {
                    setName(c.name);
                    setEmail(c.email.trim());
                    setError(null);
                  }}
                  className={clsx(pillClasses({ selected: picked }), "cursor-pointer")}
                >
                  {picked ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
                  <span className="truncate">{c.name}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <Field label="Name">{(ids) => <Input id={ids.id} value={name} maxLength={200} autoComplete="off" onChange={(e) => setName(e.currentTarget.value)} />}</Field>
        <Field
          label="Email address"
          hint={
            already
              ? `${already.name} already has access with this address. This makes them a new link.`
              : "The link works only for someone who types this address, so check that it's theirs."
          }
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              type="email"
              value={email}
              maxLength={320}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setEmail(e.currentTarget.value)}
            />
          )}
        </Field>
        {error ? (
          <Callout tone="danger" title="No link was made">
            {error}
          </Callout>
        ) : null}
      </form>
    </Dialog>
  );
}

/** The link, once: to copy, or to open in their own mail app. */
function LinkDialog({
  person,
  link,
  firm,
  timeZone,
  onClose,
}: {
  person: { name: string; email: string };
  link: PortalLink;
  firm: string;
  timeZone: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const url = `${window.location.origin}${link.path}`;
  const until = yearDate(new Date(link.expiresAt), new Date(), timeZone);
  const first = firstName(person.name);
  const message = [
    `Hello${first ? ` ${first}` : ""},`,
    `This link opens ${firm}'s client portal, where you'll find your agreements and our updates. Use this email address, and choose a password. The link works once, until ${until}:`,
    url,
  ].join("\n\n");
  const mail = `mailto:${encodeURIComponent(person.email).replace(/%40/g, "@")}?subject=${encodeURIComponent(`Your client portal at ${firm}`)}&body=${encodeURIComponent(message)}`;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={`Pass this link on to ${person.name}`}
      description={`Spector doesn't send it. Pass it on yourself: whoever uses it sees there what you can open. It works once, until ${until}, and only for ${person.email}. You can't see it again here, but you can make a new one.`}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        copy.current?.focus();
      }}
      // Clicked outside by mistake, the link would be gone.
      onPointerDownOutside={(e) => e.preventDefault()}
      footer={
        <DialogClose asChild>
          <Button>Done</Button>
        </DialogClose>
      }
    >
      <div className="flex flex-col gap-3">
        <Input ref={field} readOnly aria-label="Their link" value={url} onFocus={(e) => e.currentTarget.select()} />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            ref={copy}
            variant="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied("yes");
              } catch {
                setCopied("no");
                field.current?.focus();
              }
            }}
          >
            <Copy aria-hidden />
            Copy link
          </Button>
          <Button asChild>
            <a href={mail}>
              <Mail aria-hidden />
              Open in my mail app
            </a>
          </Button>
          <p role="status" className="text-sm text-muted">
            {copied === "yes" ? "Copied." : copied === "no" ? "Couldn't copy it. It's selected above: copy it from there." : null}
          </p>
        </div>
      </div>
    </Dialog>
  );
}

function TurnOffDialog({ person, clientName, onClose, onDone }: { person: PortalPerson; clientName: string; onClose: () => void; onDone: () => void }) {
  const { notify } = useShell();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await endPortal(person.id).catch((): PortalChange => ({ ok: false, message: OFFLINE }));
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    notify(`${person.name} can't see ${clientName} in the portal any more`);
    onDone();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={`Turn off the portal for ${person.name}?`}
      description={`They stop seeing ${clientName} there at once, and any link you've passed on stops working. Signing links you've already sent them still open.`}
      footer={
        <>
          <DialogClose asChild>
            <Button variant="ghost" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" loading={busy} onClick={() => void go()}>
            Turn off
          </Button>
        </>
      }
    >
      {error ? (
        <Callout tone="danger" title="Still on">
          {error}
        </Callout>
      ) : null}
    </Dialog>
  );
}
