"use client";

import { formatMoney, parseMoney } from "@spector/core";
import { DEFAULT_EXPIRES_IN_DAYS, isOwnParty, RECIPIENT_COLORS, RECIPIENT_ROLE_LABELS, sendProblems, signsAsClient } from "@spector/core/agreements";
import { CircleCheck, Landmark, PenLine, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import { RETAINER_DAYS, type AgreementRetainer } from "@/lib/agreement-retainers";
import type { AgreementDetail, OutboxMessage, SendResult } from "@/server/agreements/queries";
import { Badge, Button, Callout, Dialog, Field, Input, Select, Switch, Textarea } from "../ui";
import { HandledNote, MessageActions, OUTBOX_KIND } from "./outbox";

/*
 * Send for signature, as PandaDoc's send screen: who gets it and in what order, the message they get, how long it
 * stays open, and anything that stops it going out. Sending freezes the text and opens each signer's link. A lawyer
 * who signs it can sign first: they go to the front, sign straight away, and the client's link opens after, so the
 * client receives a copy the firm has already signed. On a matter they bill on, they can also have the client asked for
 * a retainer once everyone has signed.
 */

const EXPIRY = [7, 14, 30, 60, 90] as const;

/** "Ada Moss", "Ada Moss and Bo Reyes", "Ada Moss, Bo Reyes and Cy Lam". */
export const names = (people: { name: string }[]) =>
  people.length <= 1 ? (people[0]?.name ?? "") : `${people.slice(0, -1).map((p) => p.name).join(", ")} and ${people.at(-1)!.name}`;
const REMIND = [1, 2, 3, 5, 7] as const;

/** The most a retainer is asked for: what Invoicing's own amounts go up to. */
const MOST_CENTS = 9_999_999_999;

export function SendDialog({
  agreement: a,
  retainer: asking = null,
  onClose,
  onSent,
}: {
  agreement: AgreementDetail;
  /** What it asks the client to pay, when the reader sees its matter's billing. */
  retainer?: AgreementRetainer | null;
  onClose: () => void;
  /** Sent; `signPath` when the lawyer signs first, the page they're taken to. */
  onSent: (signPath?: string) => void;
}) {
  const router = useRouter();
  const problems = sendProblems(a);
  const defaultSubject = `Please sign: ${a.title}`;
  const [subject, setSubject] = useState(a.email_subject ?? defaultSubject);
  const [message, setMessage] = useState(a.email_message ?? "");
  const [expires, setExpires] = useState<number>(DEFAULT_EXPIRES_IN_DAYS);
  // As saved on the draft (every 3 days unless changed); off is null.
  const [remind, setRemind] = useState<number | null>(a.remind_every_days);
  const remindDays = remind === null || (REMIND as readonly number[]).includes(remind) ? REMIND : [...REMIND, remind].sort((x, y) => x - y);
  const [error, setError] = useState<string | null>(null);
  const [sending, start] = useTransition();
  const amountInput = useRef<HTMLInputElement>(null);
  const copied = a.recipients.filter((r) => r.role === "cc");
  // The lawyer signs first by default when they're one of the signers: the usual way an engagement goes out.
  const [signFirst, setSignFirst] = useState(a.me !== null);
  const mine = signFirst ? a.recipients.find((r) => r.id === a.me?.recipient_id) : undefined;
  const signers = [...(mine ? [mine] : []), ...a.recipients.filter((r) => r.role !== "cc" && r !== mine)];
  const others = signers.filter((r) => r !== mine);
  const inOrder = a.signing_order || Boolean(mine);
  // A retainer once everyone has signed. The amount starts as the agreement's text has it, and so does what an earlier
  // sending asked for; it's asked for only when they turn it on.
  const clients = a.recipients.filter((r) => r.role === "signer" && signsAsClient(r.role_key) && !r.in_app);
  const canAsk = asking?.canAsk === true && clients.length > 0;
  const inText = a.usedVariables.includes("Fee.Retainer") ? parseMoney(a.variables["Fee.Retainer"] ?? "") : null;
  const [asks, setAsks] = useState(Boolean(asking?.asks));
  const [amount, setAmount] = useState(() => {
    const cents = asking?.asks?.amountCents ?? inText;
    return cents ? formatMoney(cents).slice(1) : "";
  });
  const [days, setDays] = useState<number>(asking?.asks?.dueInDays ?? 14);
  const dayChoices = (RETAINER_DAYS as readonly number[]).includes(days) ? RETAINER_DAYS : [...RETAINER_DAYS, days].sort((x, y) => x - y);
  const cents = parseMoney(amount);
  const amountError = !amount.trim() ? "Say how much." : cents === null || cents < 1 || cents > MOST_CENTS ? "Write an amount, as 2,500.00." : null;
  const [amountLeft, setAmountLeft] = useState(false);

  const send = () =>
    start(async () => {
      setError(null);
      const retainer = canAsk && asks && cents !== null && !amountError ? { amount_cents: cents, due_in_days: days } : null;
      if (canAsk && asks && !retainer) {
        setAmountLeft(true);
        amountInput.current?.focus();
        return;
      }
      const r = await agreementAction("send_agreement", {
        agreement_id: a.id,
        // Left as it was, each recipient's subject says sign or approve, as fits them.
        subject: subject.trim() && subject.trim() !== defaultSubject ? subject.trim() : undefined,
        message: message.trim() || undefined,
        expires_in_days: expires,
        remind_every_days: remind,
        sign_first: Boolean(mine),
        retainer,
      });
      if (!r.ok) {
        setError(r.message);
        // Held back by where it stands (an approval it needs, say): the page shows that once it's read again.
        if (r.error === "conflict") router.refresh();
        return;
      }
      onSent((r.data as SendResult).sign_path);
      router.refresh();
    });

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !sending) onClose();
      }}
      width={560}
      title="Send for signature"
      description="The text is locked once it's sent. Each signer gets their own link."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button variant="primary" disabled={problems.length > 0} loading={sending} onClick={send}>
            {mine ? (a.me?.role === "approver" ? "Send and approve" : "Send and sign") : "Send"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {problems.length > 0 ? (
          <section aria-label="Before it can go" className="rounded-md border border-warn-line bg-warn-soft px-3 py-2.5">
            <p className="text-sm font-medium text-warn">Before it can go</p>
            <ul className="mt-1.5 flex flex-col gap-1">
              {problems.map((p) => (
                <li key={p} className="flex items-start gap-1.5 text-sm text-ink-2">
                  <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn-mark" />
                  {p}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="flex items-center gap-1.5 text-sm text-ok">
            <CircleCheck aria-hidden className="size-4 text-ok-mark" />
            Ready: every party has a signer, every signer has a field, and every value is filled.
          </p>
        )}
        {a.exclusions.map((e) => (
          <Callout key={e.kind} tone="warn" title={`May not be signable electronically: ${e.label.toLowerCase()}`}>
            {e.why}
          </Callout>
        ))}

        {a.me ? (
          <label className="flex items-start justify-between gap-3 rounded-md border border-line px-3 py-2.5">
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <PenLine aria-hidden className="size-4 text-accent" />
                {a.me.role === "approver" ? "Approve it yourself first" : "Sign it yourself first"}
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {signFirst
                  ? others.length > 0
                    ? `You ${a.me.role === "approver" ? "approve" : "sign"} now, here. ${names(others)} ${others.length === 1 ? "signs" : "sign"} after you, on a copy the firm has signed.`
                    : `You ${a.me.role === "approver" ? "approve" : "sign"} now, here.`
                  : "You sign in Spector when your turn comes."}
              </span>
            </span>
            <Switch checked={signFirst} onCheckedChange={setSignFirst} aria-label="Sign it yourself first" disabled={sending} />
          </label>
        ) : null}

        <section aria-label="Recipients">
          <h3 className="text-xs font-medium text-muted">{inOrder ? "Signs in this order" : "Signs in any order"}</h3>
          <ol className="mt-2 flex flex-col gap-1.5">
            {signers.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2 text-sm">
                {inOrder ? (
                  <span className="w-4 text-xs text-muted tabular-nums">{mine && !a.signing_order ? (r === mine ? 1 : 2) : i + 1}</span>
                ) : null}
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: RECIPIENT_COLORS[r.color % RECIPIENT_COLORS.length]!.edge }} />
                <span className="font-medium text-ink">{r.name}</span>
                {r.id === a.me?.recipient_id ? <Badge tone="blue">You</Badge> : r.in_app ? <Badge tone="neutral">In Spector</Badge> : null}
                <span className="truncate text-muted">{r.email}</span>
                <span className="ml-auto shrink-0 text-xs text-ink-2">
                  {RECIPIENT_ROLE_LABELS[r.role]}
                  {r.role_key && !isOwnParty(r.role_key) ? ` as ${r.role_key.replace(/_/g, " ")}` : ""}
                </span>
              </li>
            ))}
          </ol>
          {copied.length > 0 ? <p className="mt-2 text-xs text-muted">Copied: {copied.map((r) => r.name).join(", ")}</p> : null}
        </section>

        <Field label="Subject">
          {({ id }) => <Input id={id} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />}
        </Field>
        <Field label="Message" hint="Optional. It opens their signing page.">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              value={message}
              maxLength={4000}
              rows={3}
              placeholder="A note for the signers"
              onChange={(e) => setMessage(e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-wrap gap-4">
          <Field label="Open for">
            {({ id }) => (
              <div className="w-40">
                <Select
                  id={id}
                  value={String(expires)}
                  onValueChange={(v) => setExpires(Number(v))}
                  options={EXPIRY.map((d) => ({ value: String(d), label: `${d} days` }))}
                />
              </div>
            )}
          </Field>
          <Field label="Remind" hint="Whoever hasn't signed, in the outbox.">
            {({ id, describedBy }) => (
              <div className="w-44">
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={remind === null ? "off" : String(remind)}
                  onValueChange={(v) => setRemind(v === "off" ? null : Number(v))}
                  options={[
                    ...remindDays.map((d) => ({ value: String(d), label: d === 1 ? "Every day" : `Every ${d} days` })),
                    { value: "off", label: "Don't remind" },
                  ]}
                />
              </div>
            )}
          </Field>
        </div>
        {canAsk ? (
          <section aria-label="Retainer" className="rounded-md border border-line px-3 py-2.5">
            <label className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <Landmark aria-hidden className="size-4 text-accent" />
                  Ask for a retainer once it&apos;s signed
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  {asks
                    ? asking.emailOn
                      ? `${names(clients)} ${clients.length === 1 ? "gets" : "get"} an email with the link to pay, and can pay from the signed page.`
                      : `${names(clients)} can pay from the signed page. Email isn't set up, so nothing is sent.`
                    : "The client pays it into your trust account."}
                </span>
              </span>
              <Switch checked={asks} onCheckedChange={setAsks} aria-label="Ask for a retainer once it's signed" disabled={sending} />
            </label>
            {asks ? (
              <div className="mt-3 flex flex-wrap gap-4">
                <Field
                  label="Amount"
                  error={amountLeft && amountError ? amountError : undefined}
                  hint={inText && cents !== inText ? `The agreement says ${formatMoney(inText)}.` : undefined}
                >
                  {({ id, describedBy }) => (
                    <div className="w-40">
                      <Input
                        id={id}
                        ref={amountInput}
                        aria-describedby={describedBy}
                        aria-invalid={amountLeft && amountError ? true : undefined}
                        inputMode="decimal"
                        placeholder="2,500.00"
                        value={amount}
                        maxLength={20}
                        onChange={(e) => setAmount(e.target.value)}
                        onBlur={() => setAmountLeft(amount.trim() !== "")}
                      />
                    </div>
                  )}
                </Field>
                <Field label="Due">
                  {({ id }) => (
                    <div className="w-52">
                      <Select
                        id={id}
                        value={String(days)}
                        onValueChange={(v) => setDays(Number(v))}
                        options={dayChoices.map((d) => ({ value: String(d), label: d === 0 ? "The day it's signed" : `${d} ${d === 1 ? "day" : "days"} after signing` }))}
                      />
                    </div>
                  )}
                </Field>
              </div>
            ) : null}
          </section>
        ) : null}
        {error ? (
          <Callout tone="danger" title="Not sent">
            {error}
          </Callout>
        ) : null}
      </div>
    </Dialog>
  );
}

/**
 * After sending, or whenever links wait: there's no email service, so each signer's link is passed on from here,
 * copied into the firm's own email or opened in their mail app.
 */
export function PassItOnDialog({ messages, timeZone, onClose }: { messages: OutboxMessage[]; timeZone: string; onClose: () => void }) {
  // Everyone has signed: what's left is each person's copy.
  const copies = messages.length > 0 && messages.every((m) => m.kind === "completed");
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      width={600}
      title={copies ? "Pass the signed copy on" : "Pass the links on"}
      description="Spector doesn't send email yet. Copy each link into your own email, or open it in your mail app. Spector notes which went."
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      {messages.length === 0 ? (
        <p className="text-sm text-muted">No links are waiting.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {messages.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
                  <span className="truncate">{m.to_name}</span>
                  {m.kind !== "request" ? <Badge tone={OUTBOX_KIND[m.kind].tone}>{OUTBOX_KIND[m.kind].label}</Badge> : null}
                </p>
                <p className="truncate text-xs text-muted">{m.to_email}</p>
                {copies && !m.link_path ? (
                  // Only copied in, on an agreement completed before copy links (or at the firm's own address): there's
                  // no link to open. The copy to attach is the
                  // one for people outside the firm, without its trail.
                  <p className="text-xs text-ink-2">
                    No link: attach{" "}
                    <Link href={`/agreements/${m.agreement_id}/certificate?for=outside`} target="_blank" className="font-medium underline underline-offset-2">
                      the signed copy
                    </Link>{" "}
                    to your email.
                  </p>
                ) : null}
                <HandledNote message={m} timeZone={timeZone} now={new Date().toISOString()} />
              </div>
              <MessageActions message={m} />
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
