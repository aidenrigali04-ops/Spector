"use client";

import type { DecisionOutcome, ProposalSource, ProposalView, WorkflowRunView } from "@spector/core";
import Link from "next/link";
import { useRef, useState } from "react";
import { Badge, Button, Callout, Field, FOCUS_RING, Input, Select, Textarea } from "../ui";

/**
 * The one review panel (F track, slice 2). A run's proposed changes, each with what it would add, what it was drawn
 * from, who it is for and who may approve it. A person approves, edits or skips each one. An approval is saved
 * exactly once: the request id for a click is kept, so a retry after a dropped connection asks for the same save.
 */
export interface PanelMember {
  id: string;
  name: string;
}

const LINK = `rounded-sm text-cta-ink underline underline-offset-[3px] ${FOCUS_RING}`;
const KIND: Record<ProposalView["kind"], string> = { "task.create": "New task", "note.create": "New note" };
const NOUN: Record<ProposalView["kind"], string> = { "task.create": "task", "note.create": "note" };
const MARKED: Record<string, string> = { offer: "Offer", medical: "Medical", strategy: "Strategy" };
const SOURCE: Record<ProposalSource["kind"], string> = {
  client: "Client",
  matter: "Matter",
  note: "Note",
  activity: "Call or meeting",
  task: "Task",
  event: "Calendar event",
  agreement: "Agreement",
  record: "Record",
  record_page: "Record page",
  doc: "Document",
};
const GROUPS: { status: ProposalView["status"]; title: string; empty?: string }[] = [
  { status: "pending", title: "To review", empty: "Nothing left to review." },
  { status: "failed", title: "Couldn't be saved" },
  { status: "applied", title: "Saved" },
  { status: "skipped", title: "Skipped" },
];

const text = (v: unknown) => (typeof v === "string" ? v : "");

function sourceHref(s: ProposalSource, run: WorkflowRunView): string {
  const home = run.matterId ? `/matters/${run.matterId}` : `/clients/${run.clientId}`;
  switch (s.kind) {
    case "client":
      return `/clients/${s.id}`;
    case "matter":
      return `/matters/${s.id}`;
    case "doc":
      return `/docs/${s.id}`;
    case "agreement":
      return `/agreements/${s.id}`;
    case "event":
      return "/calendar";
    default:
      return home;
  }
}

/** A revision as a person reads it: a save count, or the time it last changed. */
function revisionLabel(revision: string, timeZone: string): string {
  if (/^\d+$/.test(revision)) return `version ${revision}`;
  const at = new Date(revision);
  return Number.isNaN(at.getTime())
    ? revision
    : `as of ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(at)}`;
}

function instant(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
}

/** datetime-local's value for an instant, on this browser's clock, and back. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ReviewPanel({ initial, members, timeZone }: { initial: WorkflowRunView; members: PanelMember[]; timeZone: string }) {
  const [run, setRun] = useState(initial);
  const [notice, setNotice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // One request id per (proposal, revision, decision): a retry sends the same one.
  const requests = useRef(new Map<string, string>());

  const reload = async () => {
    const res = await fetch(`/api/workflows/runs/${run.id}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setRun(((await res.json()) as { run: WorkflowRunView }).run);
  };
  const say = (id: string, message: string | null) =>
    setNotice((n) => {
      const next = { ...n };
      if (message) next[id] = message;
      else delete next[id];
      return next;
    });

  const decide = async (p: ProposalView, decision: "approve" | "skip") => {
    const key = `${p.id}:${p.revision}:${decision}`;
    const requestId = requests.current.get(key) ?? crypto.randomUUID();
    requests.current.set(key, requestId);
    setBusy(p.id);
    say(p.id, null);
    const res = await fetch(`/api/workflows/proposals/${p.id}/decisions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revision: p.revision, requestId, decision }),
    }).catch(() => null);
    if (!res || res.status === 503) {
      // The request id is kept: pressing again asks for the same save, never a second one.
      say(p.id, "This couldn't be saved just now. Try again: it will not be saved twice.");
    } else if (res.ok) {
      requests.current.delete(key);
      const result = (await res.json()) as DecisionOutcome;
      if (result.outcome === "source_changed") say(p.id, "Something this was drawn from has changed or can no longer be opened. Check the sources, then edit or skip it.");
    } else {
      requests.current.delete(key);
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      say(p.id, res.status === 404 ? "This is no longer available to you." : (body?.error ?? "That couldn't be done."));
    }
    await reload();
    setBusy(null);
  };

  const save = async (p: ProposalView, payload: Record<string, unknown>): Promise<string | null> => {
    setBusy(p.id);
    const res = await fetch(`/api/workflows/proposals/${p.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revision: p.revision, payload }),
    }).catch(() => null);
    setBusy(null);
    if (!res || res.status === 503) return "This couldn't be saved just now. Try again.";
    if (res.status === 400) return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "That can't be saved.";
    if (!res.ok) say(p.id, res.status === 404 ? "This is no longer available to you." : "This changed since you opened it. Read it again before deciding.");
    else say(p.id, "Edited. It needs a decision again.");
    setEditing(null);
    await reload();
    return null;
  };

  const about = run.matterName ? `${run.clientName} · ${run.matterName}` : run.clientName;
  const left = run.proposals.filter((p) => p.status === "pending" || p.status === "failed").length;

  return (
    <div className="flex w-full max-w-[760px] flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-ink">{run.title}</h2>
        <p className="text-sm text-ink-2">
          For{" "}
          <Link href={run.matterId ? `/matters/${run.matterId}` : `/clients/${run.clientId}`} className={LINK}>
            {about}
          </Link>
          {run.createdBy ? ` · proposed by ${run.createdBy}` : ""} · {instant(run.createdAt, timeZone)}
        </p>
        <p className="text-sm text-muted" aria-live="polite">
          {left === 0
            ? "Every change here has been decided."
            : `${left} of ${run.proposals.length} still to decide. Nothing is saved until ${run.viewOnly ? "somebody who works on it approves" : "you approve"} it.`}
        </p>
      </header>

      {GROUPS.map((g) => {
        const items = run.proposals.filter((p) => p.status === g.status);
        if (items.length === 0 && !g.empty) return null;
        const headingId = `review-${g.status}`;
        return (
          <section key={g.status} aria-labelledby={headingId} className="flex flex-col gap-3">
            <h3 id={headingId} className="text-base font-semibold text-ink">
              {g.title} <span className="font-normal text-muted">({items.length})</span>
            </h3>
            {items.length === 0 ? <p className="text-sm text-muted">{g.empty}</p> : null}
            <ul className="flex flex-col gap-3">
              {items.map((p) => (
                <li key={p.id} data-testid="proposal" data-status={p.status} className="flex flex-col gap-3 rounded-md border border-line bg-card p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={p.status === "applied" ? "ok" : p.status === "failed" ? "danger" : "blue"}>{KIND[p.kind]}</Badge>
                    {p.requiredRole === "attorney" ? <Badge tone="outline">An attorney approves</Badge> : null}
                    {p.revision > 1 ? <Badge tone="warn">Edited</Badge> : null}
                  </div>

                  {editing === p.id ? (
                    <Editor proposal={p} members={members} disabled={busy === p.id} onCancel={() => setEditing(null)} onSave={(payload) => save(p, payload)} />
                  ) : (
                    <>
                      <Proposed proposal={p} timeZone={timeZone} />
                      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                        {p.status !== "applied" ? (
                          <>
                            <dt className="text-muted">Now</dt>
                            <dd className="text-ink-2">Nothing yet: this adds a new {NOUN[p.kind]}.</dd>
                          </>
                        ) : null}
                        {p.firstProposed ? (
                          <>
                            <dt className="text-muted">First proposed</dt>
                            <dd className="whitespace-pre-line text-ink-2">{text(p.firstProposed.title) || text(p.firstProposed.body)}</dd>
                          </>
                        ) : null}
                        <dt className="text-muted">Drawn from</dt>
                        <dd className="text-ink-2">
                          {p.sources.length === 0 ? (
                            "Written by a person; no source."
                          ) : (
                            <ul className="flex flex-col">
                              {p.sources.map((s) => (
                                <li key={`${s.kind}:${s.id}`}>
                                  <Link href={sourceHref(s, run)} className={LINK}>
                                    {SOURCE[s.kind]}
                                  </Link>
                                  , {revisionLabel(s.revision, timeZone)}
                                </li>
                              ))}
                            </ul>
                          )}
                        </dd>
                      </dl>
                    </>
                  )}

                  {p.status === "failed" && p.failure ? (
                    <Callout tone="danger" title="Not saved">
                      {p.failure}
                    </Callout>
                  ) : null}
                  {notice[p.id] ? (
                    <p role="status" className="text-sm text-ink-2">
                      {notice[p.id]}
                    </p>
                  ) : null}

                  {p.status === "applied" && p.receipt ? (
                    <p className="text-sm text-ink-2">
                      Saved as a {p.receipt.resultKind}
                      {p.decidedBy ? ` by ${p.decidedBy}` : ""}
                      {p.decidedAt ? `, ${instant(p.decidedAt, timeZone)}` : ""}.{" "}
                      <Link href={run.matterId ? `/matters/${run.matterId}` : `/clients/${run.clientId}`} className={LINK}>
                        {run.matterId ? "Open the matter" : "Open the client"}
                      </Link>
                    </p>
                  ) : null}
                  {p.status === "skipped" ? (
                    <p className="text-sm text-ink-2">
                      Skipped{p.decidedBy ? ` by ${p.decidedBy}` : ""}
                      {p.decidedAt ? `, ${instant(p.decidedAt, timeZone)}` : ""}. Nothing was saved. Edit it to bring it back.
                    </p>
                  ) : null}

                  {p.status !== "applied" && editing !== p.id && !run.viewOnly ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {p.status !== "skipped" ? (
                        <Button variant="primary" size="sm" disabled={busy !== null || !p.canApprove} onClick={() => decide(p, "approve")} aria-label={`${p.status === "failed" ? "Try again" : "Approve"}: ${summary(p)}`}>
                          {p.status === "failed" ? "Try again" : "Approve"}
                        </Button>
                      ) : null}
                      <Button size="sm" disabled={busy !== null} onClick={() => setEditing(p.id)} aria-label={`Edit: ${summary(p)}`}>
                        Edit
                      </Button>
                      {p.status !== "skipped" ? (
                        <Button variant="ghost" size="sm" disabled={busy !== null || !p.canApprove} onClick={() => decide(p, "skip")} aria-label={`Skip: ${summary(p)}`}>
                          Skip
                        </Button>
                      ) : null}
                      {!p.canApprove ? <span className="text-sm text-muted">An attorney decides this one. You can still edit it.</span> : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const summary = (p: ProposalView) => (text(p.payload.title) || text(p.payload.body)).slice(0, 80);

/** What would be added, as the record will read. */
function Proposed({ proposal: p, timeZone }: { proposal: ProposalView; timeZone: string }) {
  if (p.kind === "task.create") {
    const due = text(p.payload.dueAt);
    return (
      <div className="flex flex-col gap-1">
        <p className="text-base font-medium text-ink">{text(p.payload.title)}</p>
        {text(p.payload.notes) ? <p className="whitespace-pre-line text-sm text-ink-2">{text(p.payload.notes)}</p> : null}
        <p className="text-sm text-ink-2">
          For {p.ownerName ?? "a colleague who is no longer in the firm"} · {due ? `due ${instant(due, timeZone)}` : "no due date"}
        </p>
      </div>
    );
  }
  const marked = text(p.payload.marked);
  return (
    <div className="flex flex-col gap-1">
      <p className="whitespace-pre-line text-base text-ink">{text(p.payload.body)}</p>
      {marked ? <p className="text-sm text-ink-2">Marked {MARKED[marked] ?? marked}: it stays on this matter.</p> : null}
    </div>
  );
}

function Editor({
  proposal: p,
  members,
  disabled,
  onSave,
  onCancel,
}: {
  proposal: ProposalView;
  members: PanelMember[];
  disabled: boolean;
  onSave: (payload: Record<string, unknown>) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(text(p.payload.title));
  const [notes, setNotes] = useState(text(p.payload.notes));
  const [assignee, setAssignee] = useState(text(p.payload.assigneeId));
  const [due, setDue] = useState(text(p.payload.dueAt) ? toLocalInput(text(p.payload.dueAt)) : "");
  const [body, setBody] = useState(text(p.payload.body));
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const dueAt = due ? new Date(due) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) return setError("That due time can't be read.");
    const payload: Record<string, unknown> =
      p.kind === "task.create"
        ? // A new due time drops the old reminder: it was counted from the old one.
          { title, assigneeId: assignee, ...(notes.trim() ? { notes } : {}), ...(dueAt ? { dueAt: dueAt.toISOString() } : {}) }
        : { body, ...(text(p.payload.marked) ? { marked: p.payload.marked } : {}), ...(Array.isArray(p.payload.mentions) ? { mentions: p.payload.mentions } : {}) };
    setError(await onSave(payload));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {p.kind === "task.create" ? (
        <>
          <Field label="Title">{({ id }) => <Input id={id} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <Field label="For">
            {({ id }) => <Select id={id} value={assignee} onValueChange={setAssignee} options={members.map((m) => ({ value: m.id, label: m.name }))} />}
          </Field>
          <Field label="Due" optional>
            {({ id }) => <Input id={id} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}
          </Field>
          <Field label="Notes" optional>
            {({ id }) => <Textarea id={id} value={notes} maxLength={5000} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </>
      ) : (
        <Field label="Note">{({ id }) => <Textarea id={id} value={body} maxLength={20000} rows={5} onChange={(e) => setBody(e.target.value)} />}</Field>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={disabled}>
          Save edit
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
