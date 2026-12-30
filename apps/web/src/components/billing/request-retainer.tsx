"use client";

import { formatMoney, parseMoney } from "@spector/core";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { requestRetainer, retainerSetup, sendRetainer } from "@/app/(paper)/(app)/invoices/retainers/actions";
import { retainerEmail } from "@/lib/billing-email";
import { readRecipients, retainerLeftCents, type RetainerDetail, type RetainerSetup } from "@/lib/billing-retainers";
import type { Choice } from "@/server/billing/invoices";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field, Input, Select, Textarea, type ButtonSize, type ButtonVariant } from "../ui";

/*
 * Asking for a retainer (M5, Slice 5c), after QuickBooks' deposit request: the matter, how much, by when and a note, and
 * the email as it will read. With nobody to send it to, or no mail server, it makes the payment link to copy instead.
 */

/** Two weeks: long enough to arrange a transfer. */
const DAYS_TO_PAY = 14;

function daysAfter(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const listed = (people: readonly { email: string }[]) => people.map((p) => p.email).join(", ");
const NOT_TAKEN = "The mail server didn't take it yet. Spector will try again; the request's timeline will say how it went.";
/** Stands where the link goes: the request has none until it is made. */
const LINK_HERE = "(the link to this request's payment page)";

export function RequestRetainer({
  matters,
  matterId,
  size,
  variant = "primary",
}: {
  /** The matters to choose from; not needed where the matter is known. */
  matters?: Choice[];
  matterId?: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [chosen, setChosen] = useState(matterId ?? "");
  const [setup, setSetup] = useState<RetainerSetup | null>(null);
  const [amount, setAmount] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [note, setNote] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** The link of a request that wasn't emailed. */
  const [made, setMade] = useState<{ url: string; cents: number } | null>(null);
  const [pending, start] = useTransition();
  const formId = useId();
  // Only the matter chosen last fills the form in, however the answers come back.
  const asked = useRef("");
  /** Whether Send to holds what the person typed, which the matter's contacts then don't replace. */
  const typed = useRef(false);

  const load = (id: string) => {
    asked.current = id;
    // Another matter's client is somebody else.
    typed.current = false;
    setTo("");
    setSetup(null);
    setError(null);
    void retainerSetup(id).then(
      (r) => {
        if (asked.current !== id) return;
        if (!r.ok) return setError(r.message);
        setSetup(r.setup);
        if (!typed.current) setTo(r.setup.emailOn ? listed(r.setup.contacts) : "");
        setDueOn((d) => d || daysAfter(r.setup.today, DAYS_TO_PAY));
      },
      () => {
        if (asked.current === id) setError("Something went wrong. Try again.");
      },
    );
  };

  const change = (o: boolean) => {
    if (pending) return;
    setOpen(o);
    if (!o) {
      // One that was made is on the page behind.
      if (made) router.refresh();
      return;
    }
    setKey(crypto.randomUUID());
    setChosen(matterId ?? "");
    setSetup(null);
    setAmount("");
    setDueOn("");
    setNote("");
    setTo("");
    setError(null);
    setMade(null);
    asked.current = "";
    if (matterId) load(matterId);
  };

  const cents = parseMoney(amount);
  const people = readRecipients(to, setup?.contacts ?? []);
  const emails = setup?.emailOn === true && people.to.length > 0;
  const preview =
    setup && emails && cents && cents > 0 && dueOn
      ? retainerEmail({ kind: "retainer", firmName: setup.firmName, letterhead: setup.letterhead, matterName: setup.matterName, amountCents: cents, leftCents: cents, dueOn, to: people.to, payUrl: LINK_HERE, note })
      : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending || !setup) return;
    if (cents === null || cents <= 0) return setError("Enter an amount, like 5,000.");
    if (!dueOn || dueOn < setup.today) return setError("Choose a day to pay by, today or later.");
    if (people.bad) return setError(`Check this email address: ${people.bad}`);
    if (people.to.length > 10) return setError("A request goes to ten people at most.");
    setError(null);
    start(async () => {
      const r = await requestRetainer({ matterId: setup.matterId, key, amountCents: cents, dueOn, note, to: people.to });
      if (!r.ok) return setError(r.message);
      if (r.sent === null) return setMade({ url: `${window.location.origin}${r.path}`, cents });
      setOpen(false);
      notify(r.sent ? `Asked for ${formatMoney(cents)}. Sent to ${listed(people.to)}.` : NOT_TAKEN, r.sent ? undefined : { tone: "danger" });
      router.refresh();
    });
  };

  const copy = () => {
    if (!made) return;
    void navigator.clipboard?.writeText(made.url).then(
      () => notify("Payment link copied"),
      () => notify("Couldn't copy the link. Select it and copy it yourself.", { tone: "danger" }),
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={change}
      trigger={
        <Button size={size} variant={variant}>
          Request retainer
        </Button>
      }
      title={made ? "Retainer request ready" : "Request a retainer"}
      description={
        made
          ? `Send the client this link to pay ${formatMoney(made.cents)} into trust.`
          : "Ask a client to pay in advance. The money goes into your trust account and is theirs until you earn it."
      }
      width={600}
      footer={
        made ? (
          <>
            <Button variant="ghost" onClick={() => change(false)}>
              Close
            </Button>
            <Button variant="primary" onClick={copy}>
              Copy payment link
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" disabled={pending} onClick={() => change(false)}>
              Cancel
            </Button>
            <Button type="submit" form={formId} variant="primary" disabled={pending || !setup}>
              {pending ? (emails ? "Sending…" : "Creating…") : emails ? "Send request" : "Create request"}
            </Button>
          </>
        )
      }
    >
      {made ? (
        <Field label="Payment link">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} readOnly value={made.url} onFocus={(e) => e.target.select()} />}</Field>
      ) : (
        <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {matterId ? null : matters?.length ? (
            <Field label="Matter">
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={chosen}
                  onValueChange={(v) => {
                    setChosen(v);
                    load(v);
                  }}
                  placeholder="Choose a matter"
                  options={matters.map((m) => ({ value: m.id, label: m.label }))}
                />
              )}
            </Field>
          ) : (
            <Callout>There are no open matters you can bill on.</Callout>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Amount">
              {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" leading="$" placeholder="5,000.00" value={amount} onChange={(e) => setAmount(e.target.value)} />}
            </Field>
            <Field label="Pay by">
              {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="date" min={setup?.today} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />}
            </Field>
          </div>
          <Field label="Note to the client" optional hint="Shown in the email and on the payment page.">
            {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          {setup && !setup.emailOn ? (
            <Callout tone="warn" title="Email isn't set up yet">
              Spector has no mail server to send from. Create the request, then copy its payment link and send it from your own mail.
            </Callout>
          ) : (
            <SendTo
              value={to}
              onChange={(v) => {
                typed.current = true;
                setTo(v);
              }}
              hint="Separate addresses with commas. Leave it empty to copy the payment link and send it yourself."
            />
          )}
          {preview ? <EmailPreview subject={preview.subject} text={preview.text} /> : null}
          {error ? <Callout tone="danger">{error}</Callout> : null}
        </form>
      )}
    </Dialog>
  );
}

function SendTo({ value, onChange, hint }: { value: string; onChange: (v: string) => void; hint: string }) {
  return (
    <Field label="Send to" hint={hint}>
      {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} inputMode="email" autoComplete="off" placeholder="client@example.com" value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

function EmailPreview({ subject, text }: { subject: string; text: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted">The email</p>
      <div data-testid="email-preview" className="max-h-64 overflow-y-auto rounded-md border border-line bg-surface p-3 text-sm wrap-anywhere text-ink-2" tabIndex={0} role="group" aria-label="The email">
        <p className="mb-3 font-medium text-ink">{subject}</p>
        <p className="whitespace-pre-line">{text}</p>
      </div>
    </div>
  );
}

/** Emails an open request, for the first time or again, to whoever is named here. */
export function SendRetainer({ retainer: r, emailOn, payPath }: { retainer: RetainerDetail; emailOn: boolean; payPath: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const before = r.events.some((e) => e.type === "sent");
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formId = useId();
  const people = readRecipients(to, r.recipients);
  // The address is this site's, known once the page is in a browser.
  const payUrl = typeof window === "undefined" ? payPath : `${window.location.origin}${payPath}`;
  const preview = retainerEmail({ kind: "retainer", firmName: r.firmName, letterhead: r.letterhead, matterName: r.matterName, amountCents: r.amountCents, leftCents: retainerLeftCents(r), dueOn: r.dueOn, to: people.to, payUrl, note: r.note });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (people.bad) return setError(`Check this email address: ${people.bad}`);
    if (people.to.length === 0) return setError("Enter who to send it to.");
    if (people.to.length > 10) return setError("A request goes to ten people at most.");
    setError(null);
    start(async () => {
      const done = await sendRetainer(r.id, people.to);
      if (!done.ok) return setError(done.message);
      setOpen(false);
      notify(done.sent ? `Request sent to ${listed(people.to)}.` : NOT_TAKEN, done.sent ? undefined : { tone: "danger" });
      router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        if (o) setTo(listed(r.recipients));
        setError(null);
        setOpen(o);
      }}
      trigger={<Button>{before ? "Send again" : "Send by email"}</Button>}
      title={before ? "Send this request again" : "Send this request"}
      description={emailOn ? "It goes by email with a link to pay." : undefined}
      width={600}
      footer={
        <>
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
            {emailOn ? "Cancel" : "Close"}
          </Button>
          {emailOn ? (
            <Button type="submit" form={formId} variant="primary" disabled={pending}>
              {pending ? "Sending…" : "Send"}
            </Button>
          ) : null}
        </>
      }
    >
      {emailOn ? (
        <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <SendTo value={to} onChange={setTo} hint="Separate addresses with commas. Receipts go to them too." />
          <EmailPreview subject={preview.subject} text={preview.text} />
          {error ? <Callout tone="danger">{error}</Callout> : null}
        </form>
      ) : (
        <Callout tone="warn" title="Email isn't set up yet">
          Spector has no mail server to send from. Copy the payment link and send it from your own mail.
        </Callout>
      )}
    </Dialog>
  );
}
