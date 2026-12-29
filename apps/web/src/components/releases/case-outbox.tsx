"use client";

import {
  changedPartsText,
  packageText,
  RELEASE_KIND_LABELS,
  RELEASE_KINDS,
  RELEASE_STATUS_LABELS,
  type ReleaseKind,
  type ReleaseStatus,
} from "@spector/core";
import { ChevronLeft, Copy, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { approversFor, releaseAction } from "@/app/(paper)/(app)/matters/[id]/outbox/actions";
import { scrollWithin } from "@/lib/scroll-within";
import type { Approver, MatterDocument, MatterFact, OutboxMatter, Release, ReleaseInput } from "@/server/releases";
import type { ViewOnly } from "@/server/crm/view-only";
import { ViewOnlyBanner } from "../crm/view-only-banner";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Checkbox, Dialog, EmptyState, Field, Input, Select, Skeleton, Textarea, type BadgeTone } from "../ui";

/*
 * A matter's outbox (O: Firm operations, slice 1). Advice, filings and client messages go out only as a lawyer
 * approved them: the document and attachments at the revisions they read, who they go to, the facts they cite.
 * Spector sends nothing: a member copies the approved package into their own email or filing system, and Spector
 * records "Handed off", never "Delivered", until someone says what became of it.
 */

const STATUS_TONE: Record<ReleaseStatus, BadgeTone> = {
  draft: "neutral",
  awaiting_approval: "warn",
  approved: "blue",
  handed_off: "outline",
  confirmed: "ok",
  failed: "danger",
  delivery_unknown: "warn",
};

type Props = {
  matter: OutboxMatter;
  documents: MatterDocument[];
  facts: MatterFact[];
  releases: Release[];
  viewerId: string;
  timeZone: string;
  /** They can only look at the matter: its packages, with nothing to press. */
  viewOnly?: ViewOnly | null;
};

function useStep(matterId: string) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, start] = useTransition();
  /** Runs the steps in order; stops at the first refusal and says it. */
  const run = (steps: ReleaseInput[], done?: string, after?: () => void) =>
    start(async () => {
      for (const step of steps) {
        const r = await releaseAction(matterId, step);
        if (!r.ok) {
          notify(r.message);
          router.refresh();
          return;
        }
        // A new package: the steps after it name it.
        if (step.op === "create" && typeof r.data === "string") {
          for (const s of steps) if ("release_id" in s && s.release_id === "") s.release_id = r.data;
        }
      }
      if (done) notify(done);
      after?.();
      router.refresh();
    });
  return { busy, run, notify };
}

export function CaseOutbox({ matter, documents, facts, releases, viewerId, timeZone, viewOnly = null }: Props) {
  const [creating, setCreating] = useState(false);
  // A notice opens the page at its package. The page arrives after its address, so the browser had nothing to go to.
  useEffect(() => {
    const at = window.location.hash.slice(1);
    if (at.startsWith("release-")) scrollWithin(document.getElementById(at)?.closest("article"));
  }, []);
  const when = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(iso)) : "";
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {viewOnly ? <ViewOnlyBanner object="matter" ask={viewOnly.ask} /> : null}
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[960px] px-4 pt-4 pb-12 md:px-8">
          <Link href={`/matters/${matter.id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ChevronLeft aria-hidden className="size-4" />
            {matter.number ? `${matter.number} · ` : ""}
            {matter.name}
          </Link>
          <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold text-ink">Outbox</h1>
              <p className="mt-0.5 max-w-[64ch] text-sm text-muted">
                Advice, filings and client messages leave only as a lawyer approved them. Change the document, an attachment, a
                recipient or a cited fact, and it needs approval again. Spector doesn&apos;t send: copy the package into your own
                email or filing system, then record whether it arrived.
              </p>
            </div>
            {viewOnly ? null : (
              <Button variant="primary" onClick={() => setCreating(true)} disabled={documents.length === 0}>
                <Plus aria-hidden />
                New package
              </Button>
            )}
          </header>
          <div className="mt-5 flex flex-col gap-3">
            {releases.length === 0 ? (
              <EmptyState art={<Send aria-hidden className="size-6 text-icon" />} title="Nothing in the outbox">
                {viewOnly
                  ? "What this matter sends out for approval shows here."
                  : documents.length === 0
                    ? "Write the letter or filing in Docs first, on this matter, then make a package of it here."
                    : "Make a package of a letter, filing or message to get it approved and handed off."}
              </EmptyState>
            ) : (
              releases.map((r) => (
                <ReleaseCard key={r.id} release={r} matter={matter} documents={documents} facts={facts} viewerId={viewerId} when={when} readOnly={viewOnly !== null} />
              ))
            )}
          </div>
        </div>
        {creating ? (
          <PackageDialog matterId={matter.id} documents={documents} facts={facts} onClose={() => setCreating(false)} />
        ) : null}
      </div>
    </div>
  );
}

function ReleaseCard({
  release: r,
  matter,
  documents,
  facts,
  viewerId,
  when,
  readOnly,
}: {
  release: Release;
  matter: OutboxMatter;
  documents: MatterDocument[];
  facts: MatterFact[];
  viewerId: string;
  when: (iso: string | null) => string;
  readOnly: boolean;
}) {
  const { busy, run, notify } = useStep(matter.id);
  const [dialog, setDialog] = useState<null | "edit" | "ask" | "changes" | "outcome">(null);
  const internal = r.kind === "internal";
  const stale = r.status === "approved" && !r.state.current;
  const editable = r.status === "draft" || r.status === "failed" || r.status === "awaiting_approval" || r.status === "approved";
  const canAsk = !internal && (r.status === "draft" || r.status === "failed" || stale);
  const docUrl = (id: string) => `${window.location.origin}/docs/${id}`;

  const copyPackage = async () => {
    const text = packageText({
      title: r.title,
      kind: r.kind,
      purpose: r.purpose,
      recipients: r.recipients,
      document: { title: r.document.title, url: docUrl(r.document.id) },
      attachments: r.attachments.map((a) => ({ title: a.title, url: docUrl(a.id) })),
      approvedBy: r.decided_by_name,
    });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      notify("Couldn't copy the package. Mark it handed off once you've sent it another way.");
      return;
    }
    run([{ op: "hand_off", release_id: r.id, fingerprint: r.state.fingerprint, how: "copied" }], "Package copied and recorded as handed off.");
  };

  return (
    <article aria-labelledby={`release-${r.id}`} className="scroll-mt-4 rounded-md border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={`release-${r.id}`} className="text-base font-semibold text-ink">
            {r.title}
          </h2>
          <p className="mt-0.5 text-sm text-muted">{r.purpose}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone={internal ? "outline" : "neutral"}>{RELEASE_KIND_LABELS[r.kind]}</Badge>
          {internal ? null : <Badge tone={stale ? "warn" : STATUS_TONE[r.status]}>{stale ? "Needs approval again" : RELEASE_STATUS_LABELS[r.status]}</Badge>}
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">To</dt>
        <dd className="text-ink">{r.recipients.length ? r.recipients.map((x) => `${x.name} (${x.address})`).join(", ") : "Nobody yet"}</dd>
        <dt className="text-muted">Document</dt>
        <dd>
          <Link href={`/docs/${r.document.id}`} className="text-cta-ink underline-offset-4 hover:underline">
            {r.document.title}
          </Link>
          {r.document.deleted ? <span className="text-danger"> (in the trash)</span> : null}
        </dd>
        {r.attachments.length ? (
          <>
            <dt className="text-muted">Attachments</dt>
            <dd className="text-ink">{r.attachments.map((a) => a.title).join(", ")}</dd>
          </>
        ) : null}
        {r.facts.length ? (
          <>
            <dt className="text-muted">Cites</dt>
            <dd className="text-ink">{r.facts.map((f) => `${f.label}: ${f.value}`).join("; ")}</dd>
          </>
        ) : null}
      </dl>

      <div className="mt-3 flex flex-col gap-2">
        {internal ? <p className="text-sm text-muted">Internal draft: it stays in the firm and isn&apos;t approved for sending.</p> : null}
        {r.status === "draft" && r.decision === "changes" ? (
          <Callout tone="warn" title={`${r.decided_by_name ?? "The approver"} asked for changes`}>
            {r.decision_note}
          </Callout>
        ) : null}
        {r.status === "awaiting_approval" ? (
          <p className="text-sm text-ink-2">
            {r.requested_by_name ?? "Someone"} asked {r.approver_id === viewerId ? "you" : (r.approver_name ?? "a lawyer")} to approve it
            {r.expires_at ? `, until ${when(r.expires_at)}` : ""}.{r.request_note ? ` “${r.request_note}”` : ""}
          </p>
        ) : null}
        {r.status === "approved" && r.state.current ? (
          <p className="text-sm text-ink-2">
            Approved by {r.decided_by_name ?? "a lawyer"} {when(r.decided_at)}, until {when(r.expires_at)}.
          </p>
        ) : null}
        {stale ? (
          <Callout tone="warn" title="The approval no longer holds">
            {r.state.changed.length
              ? `Since ${r.decided_by_name ?? "the lawyer"} approved it, ${changedPartsText(r.state.changed)} changed.`
              : r.state.expired
                ? "The approval ran out."
                : `${r.decided_by_name ?? "The approver"} can't approve on this matter any more.`}{" "}
            Ask again before it goes.
          </Callout>
        ) : null}
        {r.handoff && r.status !== "draft" && r.status !== "awaiting_approval" && r.status !== "approved" ? (
          <p className="text-sm text-ink-2">
            Handed off by {r.handoff.by ?? "a member"} {when(r.handoff.at)} ({r.handoff.how === "copied" ? "package copied" : "marked by hand"}).
            {r.status === "handed_off" ? " Not confirmed as delivered." : ""}
            {r.handoff.outcome_note ? ` “${r.handoff.outcome_note}”` : ""}
          </p>
        ) : null}
      </div>

      {readOnly ? null : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {r.state.can_decide ? (
            <>
              <Button variant="primary" size="sm" disabled={busy} onClick={() => run([{ op: "decide", release_id: r.id, approve: true, fingerprint: r.state.fingerprint }], "Approved.")}>
                Approve
              </Button>
              <Button size="sm" disabled={busy} onClick={() => setDialog("changes")}>
                Ask for changes
              </Button>
            </>
          ) : null}
          {r.status === "approved" && r.state.current ? (
            <>
              <Button variant="primary" size="sm" disabled={busy} onClick={copyPackage}>
                <Copy aria-hidden />
                Copy package
              </Button>
              <Button size="sm" disabled={busy} onClick={() => run([{ op: "hand_off", release_id: r.id, fingerprint: r.state.fingerprint, how: "marked" }], "Recorded as handed off.")}>
                Mark handed off
              </Button>
            </>
          ) : null}
          {canAsk ? (
            <Button variant={stale ? "primary" : "secondary"} size="sm" disabled={busy} onClick={() => setDialog("ask")}>
              {r.round > 0 ? "Ask again" : "Ask for approval"}
            </Button>
          ) : null}
          {r.status === "handed_off" || r.status === "delivery_unknown" ? (
            <Button size="sm" disabled={busy} onClick={() => setDialog("outcome")}>
              Record what happened
            </Button>
          ) : null}
          {editable ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDialog("edit")}>
              Edit
            </Button>
          ) : null}
          {r.status === "draft" && !r.handoff ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              aria-label={`Discard ${r.title}`}
              onClick={() => run([{ op: "discard", release_id: r.id }], "Package discarded.")}
            >
              <Trash2 aria-hidden />
            </Button>
          ) : null}
        </div>
      )}

      {dialog === "edit" ? (
        <PackageDialog matterId={matter.id} documents={documents} facts={facts} release={r} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "ask" ? <AskDialog matterId={matter.id} release={r} onClose={() => setDialog(null)} /> : null}
      {dialog === "changes" ? (
        <NoteDialog
          title="Ask for changes"
          label="What should change"
          required
          submit="Ask for changes"
          onClose={() => setDialog(null)}
          onSubmit={(note) => run([{ op: "decide", release_id: r.id, approve: false, fingerprint: r.state.fingerprint, note }], "Sent back for changes.", () => setDialog(null))}
        />
      ) : null}
      {dialog === "outcome" ? <OutcomeDialog matterId={matter.id} release={r} onClose={() => setDialog(null)} /> : null}
    </article>
  );
}

/** New package, or Edit: what it is, what it sends, to whom, with what, citing what. */
function PackageDialog({
  matterId,
  documents,
  facts,
  release,
  onClose,
}: {
  matterId: string;
  documents: MatterDocument[];
  facts: MatterFact[];
  release?: Release;
  onClose: () => void;
}) {
  const { busy, run } = useStep(matterId);
  const [title, setTitle] = useState(release?.title ?? "");
  const [kind, setKind] = useState<ReleaseKind>(release?.kind ?? "advice");
  const [purpose, setPurpose] = useState(release?.purpose ?? "");
  const [documentId, setDocumentId] = useState(release?.document.id ?? documents[0]?.id ?? "");
  const [recipients, setRecipients] = useState(release?.recipients.length ? release.recipients : [{ name: "", address: "" }]);
  const [attached, setAttached] = useState(new Set(release?.attachments.map((a) => a.id) ?? []));
  const [cited, setCited] = useState(new Set(release?.facts.map((f) => f.id) ?? []));
  const toggle = (set: Set<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };
  const listed = recipients.filter((x) => x.name.trim() || x.address.trim());
  const ready = title.trim() && purpose.trim() && documentId && listed.every((x) => x.name.trim() && x.address.trim());
  const holds = release && (release.status === "awaiting_approval" || release.status === "approved");

  const save = () => {
    const id = release?.id ?? "";
    const steps: ReleaseInput[] = release
      ? [{ op: "update", release_id: id, title, purpose, kind, document_id: documentId }]
      : [{ op: "create", matter_id: matterId, kind, title, purpose, document_id: documentId }];
    steps.push(
      { op: "recipients", release_id: id, recipients: listed },
      { op: "attachments", release_id: id, document_ids: [...attached].filter((d) => d !== documentId) },
      { op: "facts", release_id: id, fact_ids: [...cited] },
    );
    run(steps, release ? "Package saved." : "Package made.", onClose);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title={release ? "Edit package" : "New package"}
      width={600}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready || busy} onClick={save}>
            {release ? "Save" : "Make package"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {holds ? (
          <Callout tone="warn">
            {release.status === "approved" ? "It's approved as it is." : "It's waiting for approval."} Changing what it sends, to whom, or
            what it cites means asking again.
          </Callout>
        ) : null}
        <Field label="Title">{(ids) => <Input id={ids.id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />}</Field>
        <Field label="What it is">
          {(ids) => (
            <Select
              id={ids.id}
              value={kind}
              onValueChange={(v) => setKind(v as ReleaseKind)}
              options={RELEASE_KINDS.map((k) => ({
                value: k,
                label: RELEASE_KIND_LABELS[k],
                hint: k === "internal" ? "Stays in the firm" : "Needs a lawyer's approval",
              }))}
            />
          )}
        </Field>
        <Field label="Purpose">
          {(ids) => <Textarea id={ids.id} value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={1000} rows={2} />}
        </Field>
        <Field label="Document">
          {(ids) => (
            <Select id={ids.id} value={documentId} onValueChange={setDocumentId} options={documents.map((d) => ({ value: d.id, label: d.title }))} />
          )}
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink">Recipients</legend>
          {recipients.map((x, i) => (
            <div key={i} className="flex gap-2">
              <Input
                aria-label={`Recipient ${i + 1} name`}
                placeholder="Name"
                value={x.name}
                onChange={(e) => setRecipients(recipients.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))}
              />
              <Input
                aria-label={`Recipient ${i + 1} address`}
                placeholder="Email, court or address"
                value={x.address}
                onChange={(e) => setRecipients(recipients.map((y, j) => (j === i ? { ...y, address: e.target.value } : y)))}
              />
              <Button variant="ghost" aria-label={`Remove recipient ${i + 1}`} onClick={() => setRecipients(recipients.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button variant="link" size="sm" className="self-start" onClick={() => setRecipients([...recipients, { name: "", address: "" }])}>
            Add a recipient
          </Button>
        </fieldset>
        {documents.length > 1 ? (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-ink">Attachments</legend>
            {documents
              .filter((d) => d.id !== documentId)
              .map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm text-ink">
                  <Checkbox checked={attached.has(d.id)} onCheckedChange={(on) => setAttached(toggle(attached, d.id, on === true))} />
                  {d.title}
                </label>
              ))}
          </fieldset>
        ) : null}
        {facts.length ? (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-ink">Facts it relies on</legend>
            {facts.map((f) => (
              <label key={f.id} className="flex items-center gap-2 text-sm text-ink">
                <Checkbox checked={cited.has(f.id)} onCheckedChange={(on) => setCited(toggle(cited, f.id, on === true))} />
                {f.label}: {f.value}
              </label>
            ))}
          </fieldset>
        ) : null}
      </div>
    </Dialog>
  );
}

const LASTS = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
];

function AskDialog({ matterId, release, onClose }: { matterId: string; release: Release; onClose: () => void }) {
  const { busy, run } = useStep(matterId);
  const [approvers, setApprovers] = useState<Approver[] | null>(null);
  const [approver, setApprover] = useState("");
  const [note, setNote] = useState("");
  const [days, setDays] = useState("7");
  useEffect(() => {
    let live = true;
    void approversFor(release.id).then((list) => {
      if (!live) return;
      setApprovers(list);
      if (list.length === 1) setApprover(list[0]!.user_id);
    });
    return () => {
      live = false;
    };
  }, [release.id]);
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="Ask for approval"
      description="The lawyer approves exactly this package: the document and attachments as they are now, who it goes to, and the facts it cites."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!approver || busy}
            onClick={() =>
              run(
                [
                  {
                    op: "request",
                    release_id: release.id,
                    approver_id: approver,
                    note,
                    expires_at: new Date(Date.now() + Number(days) * 86_400_000).toISOString(),
                  },
                ],
                "Asked for approval.",
                onClose,
              )
            }
          >
            Ask
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Who approves it">
          {(ids) =>
            approvers === null ? (
              <Skeleton className="h-8 w-full" />
            ) : approvers.length === 0 ? (
              <p className="text-sm text-muted">No other lawyer can open this matter.</p>
            ) : (
              <Select id={ids.id} value={approver} onValueChange={setApprover} options={approvers.map((a) => ({ value: a.user_id, label: a.name }))} />
            )
          }
        </Field>
        <Field label="Approval lasts">{(ids) => <Select id={ids.id} value={days} onValueChange={setDays} options={LASTS} />}</Field>
        <Field label="Note" optional>
          {(ids) => <Textarea id={ids.id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} />}
        </Field>
      </div>
    </Dialog>
  );
}

function NoteDialog({
  title,
  label,
  required,
  submit,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  required?: boolean;
  submit: string;
  onSubmit: (note: string) => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={required && !note.trim()} onClick={() => onSubmit(note)}>
            {submit}
          </Button>
        </>
      }
    >
      <Field label={label} optional={!required}>
        {(ids) => <Textarea id={ids.id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} />}
      </Field>
    </Dialog>
  );
}

const OUTCOMES = [
  { value: "confirmed", label: "It arrived", hint: "Note the receipt: a read receipt, a filing number" },
  { value: "failed", label: "It failed", hint: "Fix it and ask again" },
  { value: "delivery_unknown", label: "Nobody knows yet" },
];

function OutcomeDialog({ matterId, release, onClose }: { matterId: string; release: Release; onClose: () => void }) {
  const { busy, run } = useStep(matterId);
  const options = release.status === "delivery_unknown" ? OUTCOMES.filter((o) => o.value !== "delivery_unknown") : OUTCOMES;
  const [outcome, setOutcome] = useState(options[0]!.value);
  const [note, setNote] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="What happened to it"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              run([{ op: "outcome", release_id: release.id, outcome: outcome as "confirmed" | "failed" | "delivery_unknown", note }], "Recorded.", onClose)
            }
          >
            Record
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Outcome">{(ids) => <Select id={ids.id} value={outcome} onValueChange={setOutcome} options={options} />}</Field>
        <Field label="Receipt or note" optional>
          {(ids) => <Textarea id={ids.id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} />}
        </Field>
      </div>
    </Dialog>
  );
}

export function CaseOutboxSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pt-4 md:px-8" role="status" aria-busy aria-label="Loading the outbox">
      <Skeleton className="h-7 w-32" />
      <Skeleton className="mt-6 h-24 w-full" />
      <Skeleton className="mt-2 h-24 w-full" />
    </div>
  );
}
