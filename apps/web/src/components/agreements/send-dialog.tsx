"use client";

import { DEFAULT_EXPIRES_IN_DAYS, RECIPIENT_COLORS, RECIPIENT_ROLE_LABELS, sendProblems } from "@spector/core/agreements";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementDetail, OutboxMessage } from "@/server/agreements/queries";
import { Badge, Button, Callout, Dialog, Field, Input, Select, Textarea } from "../ui";
import { HandledNote, MessageActions, OUTBOX_KIND } from "./outbox";

/*
 * Send for signature, as PandaDoc's send screen: who gets it and in what order, the message they get, how long it
 * stays open, and anything that stops it going out. Sending freezes the text and opens each signer's link.
 */

const EXPIRY = [7, 14, 30, 60, 90] as const;
const REMIND = [1, 2, 3, 5, 7] as const;

export function SendDialog({ agreement: a, onClose, onSent }: { agreement: AgreementDetail; onClose: () => void; onSent: () => void }) {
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
  const signers = a.recipients.filter((r) => r.role !== "cc");
  const copied = a.recipients.filter((r) => r.role === "cc");

  const send = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("send_agreement", {
        agreement_id: a.id,
        // Left as it was, each recipient's subject says sign or approve, as fits them.
        subject: subject.trim() && subject.trim() !== defaultSubject ? subject.trim() : undefined,
        message: message.trim() || undefined,
        expires_in_days: expires,
        remind_every_days: remind,
      });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      onSent();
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
            Send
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

        <section aria-label="Recipients">
          <h3 className="text-xs font-medium text-muted">{a.signing_order ? "Signs in this order" : "Signs in any order"}</h3>
          <ol className="mt-2 flex flex-col gap-1.5">
            {signers.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2 text-sm">
                {a.signing_order ? <span className="w-4 text-xs text-muted tabular-nums">{i + 1}</span> : null}
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: RECIPIENT_COLORS[r.color % RECIPIENT_COLORS.length]!.edge }} />
                <span className="font-medium text-ink">{r.name}</span>
                <span className="truncate text-muted">{r.email}</span>
                <span className="ml-auto shrink-0 text-xs text-ink-2">
                  {RECIPIENT_ROLE_LABELS[r.role]}
                  {r.role_key ? ` as ${r.role_key.replace(/_/g, " ")}` : ""}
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
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      width={600}
      title="Pass the links on"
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
                <HandledNote message={m} timeZone={timeZone} />
              </div>
              <MessageActions message={m} />
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
