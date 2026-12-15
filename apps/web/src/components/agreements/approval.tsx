"use client";

import { ago } from "@spector/core/agreements";
import { ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { agreementAction, approvalStateFor } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementDetail, ApprovalState, Approver } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field, Select, Textarea, Tip } from "../ui";
import type { BodySaveStatus } from "./body-saves";

/*
 * Approval before sending, as PandaDoc's approval workflow: whoever drafts an agreement asks a lawyer who can open
 * it to approve it. While they wait, and after they ask for changes, Send waits; their approval is of the agreement
 * as they saw it, so a change after it asks again. The database holds the gate (agreements_approval_gate); this is
 * how the page says where it stands and lets each person do their part.
 */

const ROLE_WORD: Record<string, string> = { owner: "Owner", admin: "Admin", attorney: "Attorney" };

/**
 * Where a draft's approval stands, read again after each save of its text: a save doesn't refresh the page, and
 * without this it would still say "ready to send" about a version nobody approved (and the approver's Approve
 * would carry the old fingerprint). The page's own newer reading wins once anything refreshes it.
 */
export function useApprovalAfterSaves(
  agreementId: string,
  saved: ApprovalState,
  draft: boolean,
  saveStatus: BodySaveStatus,
): ApprovalState {
  const [fresh, setFresh] = useState<{ base: ApprovalState; state: ApprovalState } | null>(null);
  const last = useRef(saveStatus);
  useEffect(() => {
    const was = last.current;
    last.current = saveStatus;
    if (!draft || saved.status === null || was !== "saving" || saveStatus !== "saved") return;
    let live = true;
    void approvalStateFor(agreementId).then((state) => {
      if (live && state) setFresh({ base: saved, state });
    });
    return () => {
      live = false;
    };
  }, [agreementId, draft, saveStatus, saved]);
  return fresh && fresh.base === saved ? fresh.state : saved;
}

/** Why Send waits, when an approval holds it back; null when it doesn't. */
export function approvalHold(approval: ApprovalState): string | null {
  const who = approval.approver_name ?? "The approver";
  if (approval.status === "pending") {
    if (approval.mine) return "It's waiting on your approval: approve it first.";
    return approval.approver_can_decide
      ? `Waiting for ${who} to approve it.`
      : `${who} can no longer approve it: withdraw the request.`;
  }
  if (approval.status === "changes")
    return `${who} asked for changes. Ask again once it's changed.`;
  if (approval.status === "approved" && !approval.current)
    return `It changed after ${who} approved it. Ask again.`;
  return null;
}

/** Whether there's anything to ask now: a draft nobody is asked about, or whose answer no longer holds it. */
export function canAskApproval(
  a: Pick<AgreementDetail, "status" | "approval" | "deleted_at">,
): boolean {
  if (a.status !== "draft" || a.deleted_at) return false;
  return (
    a.approval.status === null ||
    a.approval.status === "changes" ||
    (a.approval.status === "approved" && !a.approval.current)
  );
}

/** Ask for approval (or ask again), with who approves it and a note. */
export function AskApproval({
  agreementId,
  approvers,
  again = null,
  size = "md",
  variant = "secondary",
}: {
  agreementId: string;
  approvers: Approver[];
  /** Asking again: who was asked last time, picked first when they still can be. */
  again?: string | null;
  size?: "xs" | "sm" | "md";
  variant?: "secondary" | "ghost";
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [approver, setApprover] = useState(() =>
    approvers.some((p) => p.user_id === again) ? again! : (approvers[0]?.user_id ?? ""),
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const label = again ? "Ask again" : "Ask for approval";

  if (approvers.length === 0) {
    return (
      <Tip label="No other lawyer who can open it to ask.">
        <span>
          <Button variant={variant} size={size} disabled>
            <ShieldCheck aria-hidden />
            {label}
          </Button>
        </span>
      </Tip>
    );
  }
  const chosen = approvers.find((p) => p.user_id === approver);
  const ask = () =>
    start(async () => {
      setError(null);
      const res = await agreementAction("request_agreement_approval", {
        agreement_id: agreementId,
        approver_id: approver,
        note: note.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.message);
        // Someone else got there first (asked, or it was approved): show where it stands now.
        if (res.error === "conflict") router.refresh();
        return;
      }
      setOpen(false);
      setNote("");
      notify(`Asked ${chosen?.name ?? "them"} to approve it.`);
    });

  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>
        <ShieldCheck aria-hidden />
        {label}
      </Button>
      {open ? (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) setOpen(false);
          }}
          title={label}
          description="They approve it before it's sent; until then it waits. A change after they approve it asks again."
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} disabled={!chosen} onClick={ask}>
                Ask {chosen ? chosen.name.split(/\s+/)[0] : ""}
              </Button>
            </>
          }
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (chosen) ask();
            }}
          >
            <Field
              label="Who approves it"
              hint="A lawyer at the firm who can open it. They're told in Spector."
            >
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={approver}
                  onValueChange={setApprover}
                  autoFocus
                  options={approvers.map((p) => ({
                    value: p.user_id,
                    label: `${p.name} · ${ROLE_WORD[p.role] ?? p.role}`,
                  }))}
                />
              )}
            </Field>
            <Field label="Note" optional>
              {({ id }) => (
                <Textarea
                  id={id}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="What to look at, if anything"
                />
              )}
            </Field>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </form>
        </Dialog>
      ) : null}
    </>
  );
}

/** Where a draft's approval stands, above the agreement, with what the reader can do about it. */
export function ApprovalBanner({
  agreement: a,
  problem = null,
  timeZone,
}: {
  agreement: AgreementDetail;
  /** The first thing that still stops it going out, approved or not. */
  problem?: string | null;
  timeZone: string;
}) {
  const x = a.approval;
  if (a.status !== "draft" || x.status === null) return null;
  const now = new Date();
  const asked = x.requested_at ? ago(x.requested_at, now, timeZone) : null;
  const decided = x.decided_at ? ago(x.decided_at, now, timeZone) : null;
  const approver = x.approver_name ?? "The approver";

  if (x.status === "pending" && x.mine) return <Decide agreement={a} asked={asked} />;
  if (x.status === "pending" && !x.approver_can_decide) {
    return (
      <Callout
        tone="warn"
        title={`${approver} can no longer approve it`}
        action={x.can_withdraw ? <Withdraw agreementId={a.id} approver={approver} /> : null}
      >
        They&apos;re no longer a lawyer who can open it, so it can&apos;t be sent until the
        request is withdrawn{x.can_withdraw ? "" : " (by whoever asked, or an owner or admin)"}{" "}
        and someone else is asked.
      </Callout>
    );
  }
  if (x.status === "pending") {
    return (
      <Callout
        tone="info"
        title={`Waiting for ${approver} to approve it`}
        action={x.can_withdraw ? <Withdraw agreementId={a.id} approver={approver} /> : null}
      >
        <p>
          Asked by {x.requested_by_name ?? "someone"}
          {asked ? ` ${asked}` : ""}. It can&apos;t be sent until they approve it.
        </p>
        {x.note ? <p className="mt-1 break-words">“{x.note}”</p> : null}
      </Callout>
    );
  }
  if (x.status === "changes") {
    return (
      <Callout
        tone="warn"
        title={`${approver} asked for changes`}
        action={
          <AskApproval agreementId={a.id} approvers={a.approvers} again={x.approver_id} size="sm" />
        }
      >
        {x.decision_note ? <p className="break-words">“{x.decision_note}”</p> : null}
        <p className="mt-1">
          {decided ? `${decided[0]!.toUpperCase()}${decided.slice(1)}. ` : ""}Make the changes, then
          ask again: it can&apos;t be sent until it&apos;s approved.
        </p>
      </Callout>
    );
  }
  if (!x.current) {
    return (
      <Callout
        tone="warn"
        title={`It changed after ${approver} approved it`}
        action={
          <AskApproval agreementId={a.id} approvers={a.approvers} again={x.approver_id} size="sm" />
        }
      >
        Their approval was of the text, values and recipients as they were. Ask again before
        sending.
      </Callout>
    );
  }
  return (
    <Callout tone={problem ? "warn" : "ok"} title={`Approved by ${approver}`}>
      <p>
        {decided ? `${decided[0]!.toUpperCase()}${decided.slice(1)}. ` : ""}
        {problem
          ? `It can't go out yet: ${problem} Changing it asks again.`
          : `${a.canSend ? "Ready to send as it is." : "A lawyer can send it as it is."} Changing it asks again.`}
      </p>
      {x.decision_note ? <p className="mt-1 break-words">“{x.decision_note}”</p> : null}
    </Callout>
  );
}

/** The approver's banner: approve it, or ask for changes, saying what. */
function Decide({ agreement: a, asked }: { agreement: AgreementDetail; asked: string | null }) {
  const x = a.approval;
  const router = useRouter();
  const { notify } = useShell();
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const who = x.requested_by_name ?? "Someone";
  const decide = (approve: boolean) =>
    start(async () => {
      setError(null);
      const res = await agreementAction("decide_agreement_approval", {
        agreement_id: a.id,
        approve,
        note: note.trim() || undefined,
        // What this page shows: refused if it changed since, so nobody approves a version they didn't read.
        fingerprint: x.fingerprint ?? undefined,
      });
      if (!res.ok) {
        setError(res.message);
        if (res.error === "conflict") router.refresh();
        return;
      }
      notify(
        approve
          ? `Approved. ${who.split(/\s+/)[0]} is told it can be sent.`
          : `Sent your changes to ${who.split(/\s+/)[0]}.`,
      );
    });

  return (
    <div
      role="region"
      aria-label="Approval"
      className="flex flex-col gap-2.5 rounded-md border border-cta-line bg-cta-soft px-3 py-2.5"
    >
      <div className="flex flex-wrap items-start gap-3">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-cta" />
        {/* On a phone the buttons go under the words, not beside a sliver of them. */}
        <div className="min-w-52 flex-1 text-sm">
          <p className="font-medium text-ink">{who} asked you to approve this before it&apos;s sent</p>
          <p className="mt-0.5 text-ink-2">
            {asked ? `${asked[0]!.toUpperCase()}${asked.slice(1)}. ` : ""}Read it through; it can&apos;t
            be sent until you approve it.
          </p>
          {x.note ? <p className="mt-1 break-words text-ink-2">“{x.note}”</p> : null}
        </div>
        {changing ? null : (
          <div className="ml-auto flex shrink-0 gap-2 self-center">
            <Button variant="secondary" size="sm" onClick={() => setChanging(true)} disabled={busy}>
              Ask for changes
            </Button>
            <Button variant="primary" size="sm" loading={busy} onClick={() => decide(true)}>
              Approve
            </Button>
          </div>
        )}
      </div>
      {changing ? (
        <form
          className="flex flex-col gap-2 pl-7"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) decide(false);
          }}
        >
          <Field
            label="What should change?"
            hint={`${who.split(/\s+/)[0]} sees this, and asks again once it's done.`}
          >
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                rows={3}
                autoFocus
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setChanging(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={busy}
              disabled={!note.trim()}
            >
              Ask for changes
            </Button>
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="pl-7 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Takes back a request still waiting: whoever asked, or an owner or admin. */
function Withdraw({ agreementId, approver }: { agreementId: string; approver: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={busy}
      onClick={() =>
        start(async () => {
          const res = await agreementAction("withdraw_agreement_approval", {
            agreement_id: agreementId,
          });
          if (!res.ok) {
            notify(res.message);
            router.refresh();
            return;
          }
          const back = (res.data as { status: "approved" | "changes" | null }).status;
          notify(
            back === "changes"
              ? "Withdrawn. The changes asked for before still stand."
              : back === "approved"
                ? "Withdrawn. The approval before stands again."
                : `Withdrawn: ${approver} no longer needs to approve it.`,
          );
        })
      }
    >
      Withdraw
    </Button>
  );
}
