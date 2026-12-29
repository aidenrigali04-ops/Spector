"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { accessAction } from "@/app/(paper)/(app)/settings/access/actions";
import { formatDay } from "@/lib/billing";
import type { AccessInput, AccessRequest, Share, ShareLevel, WorkLeft } from "@/server/access";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Dialog, Field, Input, Segmented, Select, Textarea } from "../ui";

/*
 * Shares and access requests (firm setup, slice 4): the pieces the matter's file, its not-found page, a conflict
 * result and Settings → Access share. Each step is one server action; the database decides who may.
 */

export const ACCESS_COPY = {
  level: { member: "Can work on it", viewer: "Can view" },
  shared: (name: string, level: ShareLevel) => (level === "viewer" ? `Shared with ${name} to view.` : `Shared with ${name}.`),
  changed: (name: string, level: ShareLevel, left = 0) =>
    level === "member" ? `${name} can work on it now.` : `${name} can only view it now.${left ? ` ${left === 1 ? "1 thing is" : `${left} things are`} still theirs to do.` : ""}`,
  given: (n: number, name: string) => `${n === 1 ? "1 task" : `${n} tasks`} given to ${name}.`,
  revoked: "Share ended.",
  approved: { shared: "Approved. They can open the matter now.", viewed: "Approved. They can view the matter now.", worked: "Approved. They can work on the matter now.", team: "Approved and added to the team.", already: "Approved. They could already open it." },
  declined: "Request declined.",
  withdrawn: "Request taken back.",
  asked: "Asked. If you can't open it now, its lead will see your request.",
  askedToWork: "Asked. The matter's lead will see your request.",
  askedConflicts: "Asked. Each matter's lead will see your request.",
  reviewed: "Access review recorded.",
  source: { link: "from a link", conflict: "from a conflict check" },
} as const;

/** Runs one access step, says how it went, and reads the page again. */
export function useAccessStep() {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, start] = useTransition();
  const run = (input: AccessInput, done: string | ((data: unknown) => string), after?: () => void) =>
    start(async () => {
      const r = await accessAction(input);
      if (!r.ok) {
        notify(r.message);
        router.refresh();
        return;
      }
      notify(typeof done === "function" ? done(r.data) : done);
      after?.();
      router.refresh();
    });
  return { busy, run };
}

/** The last day it holds. A share ends with that day's last second, a cover as the next day starts: a second before either is that day. */
export function untilWords(iso: string | null, timeZone: string): string {
  if (!iso) return "Until ended";
  return `Until ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(Date.parse(iso) - 1000))}`;
}

const LEVELS = (["member", "viewer"] as const).map((value) => ({ value, label: ACCESS_COPY.level[value] }));

/** What a share lets them do, changed where it stands. */
export function LevelSelect({ shareId, person, record, level }: { shareId: string; person: string; record?: string; level: ShareLevel }) {
  const { busy, run } = useAccessStep();
  return (
    <Select
      aria-label={`What ${person} can do${record ? ` with ${record}` : ""}`}
      value={level}
      onValueChange={(v) => {
        const next = v as ShareLevel;
        if (next !== level) run({ op: "set_level", grant_id: shareId, level: next }, (data) => ACCESS_COPY.changed(person, next, (data as { left?: number } | null)?.left));
      }}
      options={LEVELS}
      disabled={busy}
      className="h-8 w-40"
    />
  );
}

const counted = (n: number, what: string) => (n === 1 ? `1 ${what}` : `${n} ${what}s`);

/** What somebody who can only view is still down to do, and its tasks given to somebody who works on it. */
export function StillTheirs({ shareId, person, left, people }: { shareId: string; person: string; left: WorkLeft[]; people: { id: string; name: string }[] }) {
  const { busy, run } = useAccessStep();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const tasks = left.filter((w) => w.kind === "task");
  const deadlines = left.filter((w) => w.kind === "deadline");
  if (!left.length) return null;
  const said = [tasks.length ? counted(tasks.length, "open task") : null, deadlines.length ? counted(deadlines.length, "deadline") : null].filter(Boolean).join(" and ");
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
      {said} {left.length === 1 ? "is" : "are"} still theirs.
      <Dialog
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button size="xs" variant="link" aria-label={`Give to somebody else: ${person}'s work`}>
            Give to somebody else
          </Button>
        }
        title={`Still ${person}'s to do`}
        description="They can only view it now, so somebody who works on it has to do these."
        footer={
          tasks.length ? (
            <>
              <Button onClick={() => setOpen(false)}>Not now</Button>
              <Button
                variant="primary"
                disabled={busy || !to}
                onClick={() =>
                  run(
                    { op: "give_tasks", grant_id: shareId, to, task_ids: tasks.map((t) => t.id) },
                    (data) => ACCESS_COPY.given((data as { given: number }).given, people.find((p) => p.id === to)?.name ?? "them"),
                    () => setOpen(false),
                  )
                }
              >
                Give {counted(tasks.length, "task")}
              </Button>
            </>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-4">
          {tasks.length ? (
            <>
              <WorkList label="Open tasks" work={tasks} />
              <Field label="Give the tasks to">
                {(ids) => <Select id={ids.id} value={to} onValueChange={setTo} placeholder="Choose someone" options={people.map((p) => ({ value: p.id, label: p.name }))} />}
              </Field>
            </>
          ) : null}
          {deadlines.length ? (
            <div className="flex flex-col gap-2">
              <WorkList label="Deadlines they're responsible for" work={deadlines} />
              <p className="text-sm text-muted">Open a deadline to make somebody else responsible for it.</p>
            </div>
          ) : null}
        </div>
      </Dialog>
    </span>
  );
}

function WorkList({ label, work }: { label: string; work: WorkLeft[] }) {
  return (
    <ul aria-label={label} className="flex max-h-60 flex-col divide-y divide-line overflow-y-auto rounded-md border border-line bg-card text-sm">
      {work.map((w) => (
        <li key={w.id} className="flex items-baseline justify-between gap-3 px-3 py-2">
          {w.kind === "deadline" && w.dueOn ? (
            <Link href={`/calendar?date=${w.dueOn}&event=${w.id}`} className="min-w-0 text-cta-ink hover:underline">
              {w.title}
            </Link>
          ) : (
            <span className="min-w-0 text-ink">{w.title}</span>
          )}
          <span className="shrink-0 text-muted">{w.dueOn ? `Due ${formatDay(w.dueOn)}` : "No due date"}</span>
        </li>
      ))}
    </ul>
  );
}

/** A share on the list: who, what they can do, until when, who granted it, and End share for those who may. */
export function ShareRow({ share, timeZone, canEnd, record, team = [] }: { share: Share; timeZone: string; canEnd: boolean; record?: string; team?: { id: string; name: string }[] }) {
  const { busy, run } = useAccessStep();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="font-medium text-ink">{record ?? share.grantee}</span>
        <span className="text-muted">
          {" "}
          {canEnd ? "" : `· ${ACCESS_COPY.level[share.level]} `}· {untilWords(share.endsAt, timeZone)} · shared by {share.grantedBy}
        </span>
        {canEnd && share.left ? <StillTheirs shareId={share.id} person={share.grantee} left={share.left} people={team} /> : null}
      </span>
      {canEnd ? (
        <span className="flex items-center gap-1">
          <LevelSelect shareId={share.id} person={share.grantee} level={share.level} />
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => run({ op: "revoke", grant_id: share.id }, ACCESS_COPY.revoked)} aria-label={`End share with ${share.grantee}`}>
            End share
          </Button>
        </span>
      ) : null}
    </li>
  );
}

/** Share a matter or a client with a firm member, to work on or to view, until a day or until someone ends it. */
export function ShareForm({
  target,
  people,
  clients,
  label = "Share",
}: {
  target: { op: "share_matter"; matterId: string } | { op: "share_client" };
  people: { id: string; name: string }[];
  clients?: { id: string; name: string }[];
  label?: string;
}) {
  const { busy, run } = useAccessStep();
  const [person, setPerson] = useState("");
  const [client, setClient] = useState("");
  const [until, setUntil] = useState("");
  const [level, setLevel] = useState<ShareLevel>("member");
  const formId = useId();
  const ready = person !== "" && (target.op === "share_matter" || client !== "");
  return (
    <form
      id={formId}
      aria-label={target.op === "share_client" ? "Share a client" : "Share this matter"}
      className="flex flex-wrap items-start gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        const name = people.find((p) => p.id === person)?.name ?? "them";
        const input: AccessInput =
          target.op === "share_matter"
            ? { op: "share_matter", matter_id: target.matterId, grantee_id: person, until: until || null, level }
            : { op: "share_client", client_id: client, grantee_id: person, until: until || null, level };
        run(input, ACCESS_COPY.shared(name, level), () => {
          setPerson("");
          setClient("");
          setUntil("");
          setLevel("member");
        });
      }}
    >
      {target.op === "share_client" ? (
        <Field label="Client" className="w-56">
          {(ids) => <Select id={ids.id} value={client} onValueChange={setClient} placeholder="Choose a client" options={(clients ?? []).map((c) => ({ value: c.id, label: c.name }))} />}
        </Field>
      ) : null}
      <Field label="Person" className="w-56">
        {(ids) => <Select id={ids.id} value={person} onValueChange={setPerson} placeholder="Choose someone" options={people.map((p) => ({ value: p.id, label: p.name }))} />}
      </Field>
      <Field label="What they can do" className="w-44">
        {(ids) => <Select id={ids.id} value={level} onValueChange={(v) => setLevel(v as ShareLevel)} options={LEVELS} />}
      </Field>
      <Field label="Until" optional hint="Left empty, it lasts until someone ends it." className="w-44">
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />}
      </Field>
      {/* Level with the fields, under their labels. */}
      <Button type="submit" variant="primary" disabled={!ready || busy} className="sm:mt-6.5">
        {label}
      </Button>
    </form>
  );
}

/** The day a share ends, as a date field has it. */
const dayOf = (iso: string | null, timeZone: string) => (iso ? new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)) : "");

/** A waiting request: who asked, from where, and Approve (with what they can do, and an optional end day) or Decline. */
export function RequestRow({ request, timeZone, showMatter }: { request: AccessRequest; timeZone: string; showMatter?: boolean }) {
  const { busy, run } = useAccessStep();
  const [until, setUntil] = useState(() => dayOf(request.sharedUntil, timeZone));
  const [level, setLevel] = useState<ShareLevel>("member");
  const asked = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(request.createdAt));
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5 text-sm" aria-label={`${request.requester} asks ${request.toWork ? "to work on" : "for"} ${request.matterLabel ?? "a matter"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="font-medium text-ink">{request.requester}</span>
          <span className="text-muted">
            {" "}
            {request.toWork ? "can view it, and asked to work on it" : `asked ${ACCESS_COPY.source[request.source]}`}, {asked}
            {showMatter && request.matterLabel ? ` · ${request.matterLabel}` : ""}
          </span>
        </span>
      </div>
      {request.note ? <p className="text-ink-2">“{request.note}”</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {request.toWork || request.walled ? null : (
          <Segmented size="md" aria-label={`What ${request.requester} can do`} value={level} onValueChange={setLevel} options={LEVELS} />
        )}
        {request.walled ? null : (
          <label className="flex h-9 items-center gap-2 text-muted">
            Until
            <span className="w-40">
              <Input
                type="date"
                aria-label={`Until, for ${request.requester}`}
                value={until}
                onChange={(e) => setUntil(e.target.value)}
                title="Optional: the day the access ends"
              />
            </span>
          </label>
        )}
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            run({ op: "decide", request_id: request.id, approve: true, until: until || null, level }, (data) =>
              data === "team"
                ? ACCESS_COPY.approved.team
                : data === "already"
                  ? ACCESS_COPY.approved.already
                  : ACCESS_COPY.approved[request.toWork ? "worked" : level === "viewer" ? "viewed" : "shared"],
            )
          }
        >
          Approve
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ op: "decide", request_id: request.id, approve: false, until: null, level: "member" }, ACCESS_COPY.declined)}>
          Decline
        </Button>
      </div>
    </li>
  );
}

const STATUS: Record<AccessRequest["status"], [string, "neutral" | "ok" | "warn" | "danger"]> = {
  pending: ["Waiting", "warn"],
  approved: ["Approved", "ok"],
  declined: ["Declined", "danger"],
  withdrawn: ["Taken back", "neutral"],
};

/** One of the member's own requests. A matter they still can't open isn't named. */
export function MyRequestRow({ request, timeZone }: { request: AccessRequest; timeZone: string }) {
  const { busy, run } = useAccessStep();
  const [word, tone] = STATUS[request.status];
  const asked = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(request.createdAt));
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="font-medium text-ink">{request.matterLabel ?? "A matter you can't open yet"}</span>
        <span className="text-muted">
          {" "}
          · asked {request.toWork ? "to work on it" : ACCESS_COPY.source[request.source]}, {asked}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <Badge tone={tone}>{word}</Badge>
        {request.status === "pending" ? (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => run({ op: "withdraw", request_id: request.id }, ACCESS_COPY.withdrawn)}>
            Take back
          </Button>
        ) : null}
      </span>
    </li>
  );
}

/** Ask for a matter from its link. The answer is the same whether or not the matter is there. */
export function AskForAccess({ matterId }: { matterId: string }) {
  const { busy, run } = useAccessStep();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  if (sent) return <p role="status" className="text-sm text-ink-2">{ACCESS_COPY.asked}</p>;
  if (!open)
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Ask for access
      </Button>
    );
  return (
    <form
      aria-label="Ask for access"
      className="flex w-full max-w-md flex-col gap-3 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        run({ op: "request", matter_id: matterId, note: note || null }, ACCESS_COPY.asked, () => setSent(true));
      }}
    >
      <Field label="Why you need it" optional>
        {(ids) => <Textarea id={ids.id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          Send request
        </Button>
        <Button type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** From the top of a matter somebody can view: ask its lead to let them work on it. */
export function AskToWork({ matterId, asked }: { matterId: string; asked: boolean }) {
  const { busy, run } = useAccessStep();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  if (asked) return <p className="shrink-0 text-sm text-muted">You asked to work on it.</p>;
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={<Button size="sm">Ask to work on it</Button>}
      title="Ask to work on this matter"
      description="The matter's lead decides. Until then you can still view it."
      footer={
        <>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => run({ op: "request", matter_id: matterId, note: note || null }, ACCESS_COPY.askedToWork, () => setOpen(false))}>
            Send request
          </Button>
        </>
      }
    >
      <Field label="Why you need it" optional>
        {(ids) => <Textarea id={ids.id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />}
      </Field>
    </Dialog>
  );
}

/** From a conflict result whose matches sit on matters the member can't open: ask each matter's lead. */
export function AskFromConflicts({ matterId }: { matterId: string }) {
  const { busy, run } = useAccessStep();
  const [sent, setSent] = useState(false);
  if (sent) return <span role="status">{ACCESS_COPY.askedConflicts}</span>;
  return (
    <Button size="xs" variant="link" disabled={busy} onClick={() => run({ op: "request_conflicts", matter_id: matterId, note: null }, ACCESS_COPY.askedConflicts, () => setSent(true))}>
      Ask for access
    </Button>
  );
}
